/**
 * Fills the first administrator's workspace with sample work, for development only.
 * The sample people sign in with DEMO_PASSWORD, which is generated into .env on the first run.
 */
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { closeDb, db, t } from "../src/server/db";
import { env } from "../src/server/env";
import { enter, type Actor, type Ctx } from "../src/server/services/access";
import { createUser } from "../src/server/services/auth";
import { createBoard, updateBoard } from "../src/server/services/boards";
import { addComment, addSubtask, createCard, moveCard, updateCard, updateSubtask } from "../src/server/services/cards";
import { createContact, createLabel, createOrganization } from "../src/server/services/directory";

if (!["localhost", "127.0.0.1"].includes(new URL(env.pgUrl).hostname)) throw new Error("db:demo only runs against a local database.");

const [admin] = await db.select().from(t.users).where(eq(t.users.email, env.adminEmail));
if (!admin) throw new Error("Run db:setup first.");
const workspaceId = admin.lastWorkspaceId!;
const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(t.cards).where(eq(t.cards.workspaceId, workspaceId));
if (count) { console.log("The workspace already has cards; nothing was added."); await closeDb(); process.exit(0); }

let password = process.env.DEMO_PASSWORD;
if (!password) { password = randomBytes(9).toString("base64url"); appendFileSync(".env", `\n# Sample people made by db:demo\nDEMO_PASSWORD=${password}\n`); }

const ctxOf = async (user: { id: string; name: string }) => enter({ userId: user.id, name: user.name, via: "web" } satisfies Actor, workspaceId);
const me = await ctxOf(admin);
const team: Record<string, Ctx> = { me };
for (const [key, name] of [["ayse", "Ayşe Yılmaz"], ["mert", "Mert Kaya"], ["zeynep", "Zeynep Demir"]] as const) {
  const user = await createUser(db, { email: `${key}@panok.test`, name, password, locale: "tr" });
  await db.insert(t.members).values({ workspaceId, userId: user.id, role: "member" });
  await db.update(t.users).set({ lastWorkspaceId: workspaceId }).where(eq(t.users.id, user.id));
  team[key] = await ctxOf(user);
}

const [first] = await db.select().from(t.boards).where(eq(t.boards.workspaceId, workspaceId));
await updateBoard(me, first.id, { name: "Saha ve ziyaretler" });
const software = await createBoard(me, { name: "Yazılım", color: "sky", locale: "tr" });
const offers = await createBoard(me, { name: "Teklif ve sunum", color: "apricot", locale: "tr" });
const boardIds: Record<string, string> = { saha: first.id, yazilim: software.id, teklif: offers.id };
const columnIds: Record<string, string[]> = {};
for (const [key, id] of Object.entries(boardIds)) columnIds[key] = (await db.select().from(t.columns).where(eq(t.columns.boardId, id)).orderBy(t.columns.position)).map((column) => column.id);

const label: Record<string, string> = {};
for (const [name, color] of [["Ziyaret", "lagoon"], ["Sunum", "apricot"], ["Ölçüm", "sand"], ["Arama", "rose"], ["Acil", "rose"], ["Hata", "slate"]]) label[name] = (await createLabel(me, { name, color })).id;

// Invented institutions. The phone numbers are in the range reserved for fiction.
const orgs: Record<string, { id: string; contact: string }> = {};
for (const [key, name, kind, address, person, title, phone] of [
  ["yesilova", "Yeşilova Belediyesi", "municipality", "Cumhuriyet Mah. Atatürk Cad. No: 1, Yeşilova", "Hakan Aydın", "Fen İşleri Müdürü", "+90 555 000 00 11"],
  ["cinar", "Çınarköy Belediyesi", "municipality", "İstiklal Mah. Belediye Meydanı, Çınarköy", "Selin Koç", "Park ve Bahçeler", "+90 555 000 00 12"],
  ["deniz", "Deniz Enerji A.Ş.", "company", "Organize Sanayi Bölgesi 4. Cad. No: 18", "Burak Şen", "Tesis Yöneticisi", "+90 555 000 00 13"],
] as const) {
  const { id } = await createOrganization(me, { name, kind, address });
  orgs[key] = { id, contact: (await createContact(me, { organizationId: id, name: person, title, phone })).id };
}

const day = (offset: number, hour?: number) => { const date = new Date(); date.setDate(date.getDate() + offset); date.setHours(hour ?? 9, 0, 0, 0); return { dueAt: date, dueHasTime: hour !== undefined }; };
type Sample = { by?: string; title: string; board: string; column: number; who?: string[]; labels?: string[]; org?: string; due?: ReturnType<typeof day>; text?: string; subtasks?: [string, boolean][]; comments?: [string, string][]; follow?: string[]; hours: number };
const samples: Sample[] = [
  { title: "Yeşilova Belediyesi saha ölçümü", board: "saha", column: 2, who: ["me"], labels: ["Ölçüm"], org: "yesilova", due: day(-1), hours: 5, text: "Park alanındaki **12 noktada** ölçüm yapılacak.\n\n- Lazer metre ve yedek pil\n- Eski proje çizimleri: ofisteki mavi dosya", subtasks: [["Ekipmanı araca yükle", true], ["Kuzey tarafı ölç", true], ["Güney tarafı ölç", false], ["Fotoğrafları yükle", false]], comments: [["ayse", "Kuzey tarafı bitti, güney kapısı kilitliydi. Yarın sabah @[Admin](me) ile tekrar gideriz."]] },
  { title: "Çınarköy başkan yardımcısı ile görüşme", board: "saha", column: 0, who: ["me", "ayse"], labels: ["Ziyaret"], org: "cinar", due: day(0, 14), hours: 20, text: "Sulama otomasyonu için ilk görüşme." },
  { title: "Deniz Enerji tesis keşfi", board: "saha", column: 1, who: ["mert"], labels: ["Ziyaret", "Ölçüm"], org: "deniz", due: day(2, 10), hours: 30, comments: [["mert", "Giriş izni için kimlik bilgilerimizi istediler, gönderdim."]] },
  { title: "Hakan Bey'i bilgilendir", board: "saha", column: 0, who: ["me"], labels: ["Arama"], org: "yesilova", due: day(0), hours: 3 },
  { title: "Eski sayaçların fotoğrafını çek", board: "saha", column: 0, hours: 110, org: "cinar" },
  { title: "Çınarköy yer teslim tutanağı", board: "saha", column: 3, who: ["ayse"], org: "cinar", due: day(-3), hours: 26 },
  { title: "Kış bakım turu", board: "saha", column: 4, who: ["mert"], hours: 160 },
  { title: "Sulama otomasyonu sunumu", board: "teklif", column: 2, who: ["zeynep"], labels: ["Sunum"], org: "cinar", due: day(1), hours: 2, subtasks: [["Maliyet tablosu", true], ["Örnek uygulama görselleri", false], ["Başkanlık onayı", false]], comments: [["zeynep", "İlk taslak hazır, maliyet sayfasına bakabilir misin @[Admin](me)?"]] },
  { title: "Deniz Enerji fiyat teklifi", board: "teklif", column: 1, who: ["me"], labels: ["Acil"], org: "deniz", due: day(3), hours: 90, text: "Tesis keşfinden gelecek ölçüler bekleniyor." },
  { title: "Yeşilova teklif dosyasını gönder", board: "teklif", column: 3, who: ["zeynep"], org: "yesilova", due: day(-5), hours: 70 },
  { title: "Referans listesi güncellensin", board: "teklif", column: 0, hours: 200 },
  { title: "Ölçüm verisini haritada göster", board: "yazilim", column: 2, who: ["mert"], due: day(6), hours: 1, subtasks: [["Koordinat dönüşümü", true], ["Harita katmanı", true], ["Lejant", false]] },
  { title: "Rapor PDF'inde Türkçe karakter hatası", board: "yazilim", column: 2, who: ["zeynep"], labels: ["Hata", "Acil"], due: day(-2), hours: 8, comments: [["zeynep", "Yazı tipi gömülmüyormuş, düzeltmesi yolda."]] },
  { title: "Saha fotoğrafları için toplu yükleme", board: "yazilim", column: 1, who: ["mert"], hours: 120 },
  { title: "Kullanıcı yetkileri", board: "yazilim", column: 0, hours: 44, due: day(12) },
  { title: "Bildirim e-postaları", board: "yazilim", column: 3, who: ["mert"], hours: 50 },
];
for (const sample of [...samples].sort((a, b) => b.hours - a.hours)) {
  const { id } = await createCard(me, {
    columnId: columnIds[sample.board][0], title: sample.title, description: sample.text, assigneeIds: sample.who?.map((key) => team[key].userId), labelIds: sample.labels?.map((name) => label[name]),
    organizationId: sample.org && orgs[sample.org].id, contactId: sample.org && orgs[sample.org].contact, ...sample.due,
  });
  for (const [title, done] of sample.subtasks ?? []) { const subtask = await addSubtask(me, id, { title }); if (done) await updateSubtask(team[sample.who?.[0] ?? "me"], id, subtask.id, { done }); }
  const mover = team[sample.who?.find((key) => key !== "me") ?? "ayse"];
  if (sample.column) await moveCard(mover, id, { columnId: columnIds[sample.board][sample.column] });
  if (sample.board === "yazilim" && sample.who?.[0] === "mert") await updateCard(me, id, { watching: true });
  for (const [who, text] of sample.comments ?? []) await addComment(team[who], id, text.replace("[Admin](me)", `[${admin.name}](${admin.id})`));
  // Spread over the past days, so "3 gündür hareketsiz" and the activity list have something to show.
  const back = sql`make_interval(mins => ${sample.hours * 60})`;
  await db.execute(sql`update activities set created_at = created_at - ${back} where card_id = ${id}`);
  await db.execute(sql`update notifications set created_at = created_at - ${back} where card_id = ${id}`);
  await db.execute(sql`update comments set created_at = created_at - ${back} where card_id = ${id}`);
  await db.execute(sql`update cards set last_activity_at = last_activity_at - ${back}, last_moved_at = last_moved_at - ${back}, created_at = created_at - ${back} - interval '1 day' where id = ${id}`);
}
await new Promise((resolve) => setTimeout(resolve, 500));
await closeDb();
console.log(`Added 3 people and ${samples.length} cards. They sign in with DEMO_PASSWORD from .env.`);
