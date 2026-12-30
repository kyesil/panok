import { createSign } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, t } from "./db";
import { env } from "./env";
import { fault } from "./faults";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
export type PushMessage = { title: string; body: string; data: Record<string, string> };

function account(): ServiceAccount | null {
  const raw = env.fcmServiceAccount;
  if (!raw) return null;
  return JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
}

let cached: { token: string; expires: number } | undefined;
async function accessToken({ client_email, private_key }: ServiceAccount) {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({
    iss: client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  })}`;
  const assertion = `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(private_key, "base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new Error(`FCM token: ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return cached.token;
}

/** Quietly does nothing until Firebase is configured or the person has no phone registered. [write] gets the language each phone shows. */
export async function pushToUser(userId: string, write: (deviceLocale: string) => PushMessage) {
  const service = account();
  if (!service) return;
  const devices = await db.select().from(t.devices).where(eq(t.devices.userId, userId));
  if (!devices.length) return;
  const token = await accessToken(service);
  const results = await Promise.all(devices.map(async (device) => {
    const message = write(device.locale);
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${service.project_id}/messages:send`, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: {
        token: device.token, notification: { title: message.title, body: message.body.slice(0, 240) }, data: message.data,
        android: { priority: "high", notification: { channel_id: "panok", tag: message.data.cardId ?? message.data.notificationId } },
        apns: { payload: { aps: { sound: "default", "thread-id": message.data.cardId ?? message.data.notificationId } } },
      } }),
    });
    if (response.ok) return true;
    const error = await response.text();
    // The app was removed or its token was replaced.
    if (response.status === 404 || error.includes("UNREGISTERED")) {
      await db.delete(t.devices).where(eq(t.devices.token, device.token));
      return true;
    }
    fault("push", new Error(`FCM ${response.status}: ${error.slice(0, 200)}`));
    return false;
  }));
  if (!results.some(Boolean)) throw new Error("FCM rejected every device");
}
