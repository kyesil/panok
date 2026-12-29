import { randomUUID } from "node:crypto";
import api from "../src/server/api";
import { db } from "../src/server/db";
import { createSession, createUser } from "../src/server/services/auth";

export type Person = Awaited<ReturnType<typeof person>>;


export async function call(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await api.fetch(new Request(`http://localhost:4321/api${path}`, {
    method, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as BodyInit) : JSON.stringify(body),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json", ...headers },
  }));
  const text = await response.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, data, headers: response.headers };
}

export async function person(name: string) {
  const email = `${name.toLowerCase()}-${randomUUID().slice(0, 8)}@panok.test`;
  const user = await db.transaction((tx) => createUser(tx, { email, name, password: "correct horse", locale: "tr" }));
  const { token } = await createSession(user.id, "mobile");
  const go = (method: string, path: string, body?: unknown) => call(token, method, path, body);
  const ws = user.lastWorkspaceId!;
  return { id: user.id, email, token, ws, go, at: (method: string, path: string, body?: unknown, workspace = ws) => go(method, `/w/${workspace}${path}`, body) };
}

export async function join(owner: Person, guest: Person, role = "member") {
  const { data } = await owner.at("POST", "/invites", { email: guest.email, role });
  return guest.go("POST", `/invites/${data.url.split("/").pop()}`, {});
}

export async function board(owner: Person) {
  const { data } = await owner.at("GET", "");
  return data.boards[0] as { id: string; columns: { id: string; name: string; kind: string }[] };
}
