import { Resend } from "resend";
import type { Locale } from "../lib/describe";
import { env } from "./env";

type Mail = { to: string; locale: Locale; subject: string; heading: string; lines: string[]; /** Lists below the lines. */ parts?: { title: string; items: { text: string; note?: string; url?: string }[]; more?: string }[]; action?: { label: string; url: string } };

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function render({ locale, heading, lines, parts, action }: Mail) {
  return `<!doctype html><html lang="${locale}"><body style="margin:0;background:#f3f6f4;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#17231c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:28px">
<img src="${env.appUrl}/icon-192.png" width="36" height="36" alt="Panok" style="border-radius:9px;display:block">
<h1 style="font-size:19px;line-height:26px;margin:20px 0 12px">${escape(heading)}</h1>
${lines.map((line) => `<p style="font-size:15px;line-height:23px;margin:0 0 8px">${escape(line)}</p>`).join("")}
${(parts ?? []).map((part) => `<h2 style="font-size:15px;line-height:22px;margin:22px 0 6px">${escape(part.title)}</h2>${part.items.map((item) => `<p style="font-size:15px;line-height:21px;margin:0 0 7px">${item.url ? `<a href="${escape(item.url)}" style="color:#0b5d3f;text-decoration:none;font-weight:600">${escape(item.text)}</a>` : escape(item.text)}${item.note ? `<br><span style="font-size:13px;color:#5b6a61">${escape(item.note)}</span>` : ""}</p>`).join("")}${part.more ? `<p style="font-size:13px;margin:0;color:#5b6a61">${escape(part.more)}</p>` : ""}`).join("")}
${action ? `<p style="margin:22px 0 0"><a href="${escape(action.url)}" style="display:inline-block;background:#0b5d3f;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:11px 18px;border-radius:7px">${escape(action.label)}</a></p>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

/** With `once`, the provider itself drops a repeat, should we stop between its answer and our note of it. */
export async function sendMail(mail: Mail, once?: string) {
  const text = [mail.heading, ...mail.lines, ...(mail.parts ?? []).map((part) => [part.title, ...part.items.map((item) => `- ${[item.text, item.note].filter(Boolean).join(" – ")}`), part.more].filter(Boolean).join("\n")), mail.action?.url].filter(Boolean).join("\n\n");
  if (!env.resendKey) {
    console.info(`[mail] RESEND_API_KEY is not set, not sent. To: ${mail.to} | ${mail.subject}\n${text}`);
    return;
  }
  const sending = new Resend(env.resendKey).emails.send({
    from: env.mailFrom, to: mail.to, subject: mail.subject.slice(0, 180), html: render(mail), text,
  }, once ? { idempotencyKey: once } : undefined);
  const { error } = await Promise.race([sending, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Resend: no answer in 15 s")), 15_000).unref())]);
  if (error) throw new Error(`Resend: ${error.message}`);
}
