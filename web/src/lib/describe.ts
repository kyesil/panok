/** One sentence for one event, shared by the web UI, e-mails and push. Pure: safe on client and server. */
import { stepsOf } from "./steps";

export type Locale = "tr" | "en";
export const localeOf = (value: unknown, fallback: Locale = "tr"): Locale => (value === "tr" || value === "en" ? value : fallback);

/** The language someone chose, or else the one their device last reported. */
export const localeFor = (prefs: Record<string, unknown> | undefined) => localeOf(prefs?.locale, localeOf(prefs?.deviceLocale));

type Data = Record<string, any>;

export function formatDate(locale: Locale, value: string | Date, withTime: boolean, timeZone?: string) {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
    day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }),
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone,
  }).format(date);
}

/** What happened, without the actor: "Yapılıyor sütununa taşıdı". */
export function describeActivity(locale: Locale, type: string, d: Data, timeZone?: string): string {
  const tr = locale === "tr";
  const people = (d.names as string[] | undefined)?.join(", ") ?? "";
  switch (type) {
    case "card.created": return tr ? "kartı oluşturdu" : "created the card";
    case "card.moved": return tr ? `kartı taşıdı: ${d.fromName} → ${d.toName}` : `moved ${d.fromName} → ${d.toName}`;
    case "card.completed": return tr ? `işi bitirdi (${d.toName})` : `finished the job (${d.toName})`;
    case "card.reopened": return tr ? `işi yeniden açtı (${d.toName})` : `reopened the job (${d.toName})`;
    case "card.renamed": return tr ? `adını “${d.to}” yaptı` : `renamed it “${d.to}”`;
    case "card.described": return tr ? "açıklamayı güncelledi" : "updated the description";
    case "card.due": return d.dueAt
      ? (tr ? `tarihi ${formatDate(locale, d.dueAt, d.hasTime, timeZone)} yaptı` : `set the date to ${formatDate(locale, d.dueAt, d.hasTime, timeZone)}`)
      : (tr ? "tarihi kaldırdı" : "removed the date");
    case "card.organization": return d.name
      ? (tr ? `kurumu ${d.name} yaptı` : `set the institution to ${d.name}`)
      : (tr ? "kurumu kaldırdı" : "removed the institution");
    case "card.archived": return tr ? "kartı arşivledi" : "archived the card";
    case "card.restored": return tr ? "kartı arşivden çıkardı" : "restored the card";
    case "card.assigned": return d.subtaskId ? (tr ? `alt görevi atadı: ${d.title} (${people})` : `assigned a subtask: ${d.title} (${people})`) : tr ? `atadı: ${people}` : `assigned ${people}`;
    case "card.unassigned": return tr ? `atamayı kaldırdı: ${people}` : `unassigned ${people}`;
    case "subtask.added": return tr ? `alt görev ekledi: ${d.title}` : `added a subtask: ${d.title}`;
    case "subtask.done": return tr ? `alt görevi bitirdi: ${d.title}` : `finished a subtask: ${d.title}`;
    case "subtask.undone": return tr ? `alt görevi yeniden açtı: ${d.title}` : `reopened a subtask: ${d.title}`;
    case "comment.added": return String(d.excerpt ?? "");
    case "comment.removed": return tr ? "yorumunu sildi" : "deleted a comment";
    case "file.added": return tr ? `dosya ekledi: ${d.name}` : `attached ${d.name}`;
    case "file.removed": return tr ? `dosyayı kaldırdı: ${d.name}` : `removed ${d.name}`;
    default: return type;
  }
}

/** No longer than anyone reads: the first few, and how many more. */
const few = (phrases: string[], tr: boolean) => { const all = [...new Set(phrases)]; return all.length > 5 ? [...all.slice(0, 4), tr ? `${all.length - 4} değişiklik daha` : `${all.length - 4} more changes`] : all; };
const spoken = (locale: Locale, type: string, d: Data, timeZone?: string) => { const text = describeActivity(locale, type, d, timeZone); return type === "comment.added" ? `“${text}”` : text; };

/** A whole line of history, without the actor: "kartı taşıdı: Plan → Yapılıyor, “Malzeme geldi”". What was written stands in quotes. */
export const describeLine = (locale: Locale, type: string, d: Data, timeZone?: string) =>
  few(stepsOf(type, d).map((step) => spoken(locale, step.type, step.data, timeZone)), locale === "tr").join(", ");

/** The same with the card named in the sentence. What stands before and after its name, so the name can be set apart: "Ayşe **Ölçüm** kartını oluşturdu". Without the actor. */
export function describeOnCard(locale: Locale, type: string, d: Data, timeZone?: string): [before: string, after: string] {
  const [first, ...rest] = stepsOf(type, d);
  const [before, after] = onCard(locale, first!.type, first!.data, timeZone);
  if (!rest.length) return [before, after];
  const more = few(rest.map((step) => spoken(locale, step.type, step.data, timeZone)), locale === "tr").join(", ");
  return [before, after ? `${after}, ${more}` : `and ${more}`];
}
function onCard(locale: Locale, type: string, d: Data, timeZone?: string): [before: string, after: string] {
  const tr = locale === "tr";
  const people = (d.names as string[] | undefined)?.join(", ") ?? "";
  const when = d.dueAt ? formatDate(locale, d.dueAt, d.hasTime, timeZone) : "";
  switch (type) {
    case "card.created": return tr ? ["", "kartını oluşturdu"] : ["created", ""];
    case "card.moved": return tr ? ["", `kartını taşıdı: ${d.fromName} → ${d.toName}`] : ["moved", `${d.fromName} → ${d.toName}`];
    case "card.completed": return tr ? ["", `işini bitirdi (${d.toName})`] : ["finished", `(${d.toName})`];
    case "card.reopened": return tr ? ["", `işini yeniden açtı (${d.toName})`] : ["reopened", `(${d.toName})`];
    case "card.renamed": return tr ? ["", "kartının adını değiştirdi"] : ["renamed", ""];
    case "card.described": return tr ? ["", "kartının açıklamasını güncelledi"] : ["updated the description of", ""];
    case "card.due": return when ? (tr ? ["", `kartının tarihini ${when} yaptı`] : ["set the date of", `to ${when}`]) : (tr ? ["", "kartının tarihini kaldırdı"] : ["removed the date of", ""]);
    case "card.organization": return d.name ? (tr ? ["", `kartının kurumunu ${d.name} yaptı`] : ["set the institution of", `to ${d.name}`]) : (tr ? ["", "kartının kurumunu kaldırdı"] : ["removed the institution of", ""]);
    case "card.archived": return tr ? ["", "kartını arşivledi"] : ["archived", ""];
    case "card.restored": return tr ? ["", "kartını arşivden çıkardı"] : ["restored", ""];
    case "card.assigned": if (d.subtaskId) return tr ? ["", `kartında alt görevi atadı: ${d.title} (${people})`] : ["assigned a subtask of", `– ${d.title} (${people})`];
      return tr ? ["", `kartına atadı: ${people}`] : [`assigned ${people} to`, ""];
    case "card.unassigned": return tr ? ["", `kartından atamayı kaldırdı: ${people}`] : [`unassigned ${people} from`, ""];
    case "subtask.added": return tr ? ["", `kartına alt görev ekledi: ${d.title}`] : ["added a subtask to", `– ${d.title}`];
    case "subtask.done": return tr ? ["", `kartında alt görevi bitirdi: ${d.title}`] : ["finished a subtask of", `– ${d.title}`];
    case "subtask.undone": return tr ? ["", `kartında alt görevi yeniden açtı: ${d.title}`] : ["reopened a subtask of", `– ${d.title}`];
    case "comment.added": return tr ? ["", `kartına yazdı: “${d.excerpt ?? ""}”`] : ["commented on", `– “${d.excerpt ?? ""}”`];
    case "comment.removed": return tr ? ["", "kartındaki yorumunu sildi"] : ["deleted a comment on", ""];
    case "file.added": return tr ? ["", `kartına dosya ekledi: ${d.name}`] : [`attached ${d.name} to`, ""];
    case "file.removed": return tr ? ["", `kartından dosyayı kaldırdı: ${d.name}`] : [`removed ${d.name} from`, ""];
    default: return [describeActivity(locale, type, d, timeZone), ""];
  }
}

/** A notification, actor included: "Ayşe size bir iş atadı". What was written is not in it; it comes along as `excerpt`. */
export function describeNotification(locale: Locale, type: string, d: Data, timeZone?: string): string {
  const said = locale === "tr" ? "yorum yazdı" : "commented";
  const rest = stepsOf(type, d).slice(1).map((step) => (step.type === "comment.added" ? said : describeActivity(locale, step.type, step.data, timeZone)));
  const told = type === "commented" || type === "mentioned";
  return [newsOf(locale, type, d, timeZone), ...few(rest.filter((text) => !told || text !== said), locale === "tr")].join(", ");
}
function newsOf(locale: Locale, type: string, d: Data, timeZone?: string): string {
  const tr = locale === "tr";
  const who = (d.actor as string | null) ?? "Panok";
  switch (type) {
    case "assigned": return tr ? `${who} size bir iş atadı` : `${who} assigned you a job`;
    case "mentioned": return tr ? `${who} sizden bahsetti` : `${who} mentioned you`;
    case "commented": return tr ? `${who} yorum yazdı` : `${who} commented`;
    case "moved": return tr ? `${who} kartı ${d.toName} sütununa taşıdı` : `${who} moved the card to ${d.toName}`;
    case "completed": return tr ? `${who} işi bitirdi` : `${who} finished the job`;
    case "updated": return `${who} ${describeActivity(locale, String(d.activity), d, timeZone)}`;
    case "reminder": return tr
      ? `Hatırlatma: ${formatDate(locale, d.dueAt, d.hasTime, timeZone)}`
      : `Reminder: ${formatDate(locale, d.dueAt, d.hasTime, timeZone)}`;
    case "summary": return tr ? `${d.title} hazır` : `${d.title} is ready`;
    default: return who;
  }
}

/** "Chrome · Windows" or "Samsung SM-G991B · Android 15", from what a browser or our app says about itself. Null when that names nothing. */
export function deviceName(userAgent?: string | null): string | null {
  const ua = userAgent ?? "";
  const app = ua.match(/^Panok\/\S+ \(([^;)]+); ([^;)]+)\)/);
  if (app) return `${app[1]!.trim()} · ${app[2]!.trim()}`;
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : null;
  // Most browsers also claim to be Chrome and Safari, so those two are asked last.
  const browser = ([["Edge", /Edg(e|A|iOS)?\//], ["Opera", /OPR\//], ["Samsung Internet", /SamsungBrowser\//], ["Yandex", /YaBrowser\//], ["Firefox", /(Firefox|FxiOS)\//], ["Chrome", /(Chrome|CriOS)\//], ["Safari", /Safari\//]] as const).find(([, sign]) => sign.test(ua))?.[0];
  return [browser, system].filter(Boolean).join(" · ") || null;
}
