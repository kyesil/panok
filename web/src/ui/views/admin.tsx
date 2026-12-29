import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Activity, Ban, ChartColumn, Copy, Ellipsis, Flag, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, ShieldOff, Sparkles, Trash2, TriangleAlert, UserCheck, Users, type IconNode } from "lucide";
import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { DEFAULT_AI_RULES } from "../../lib/ai-rules";
import { api, get, type AdminEvent, type Fault, type Person, type Report, type ServerAi, type Stats } from "../api";
import { errorText, queryClient, useLocale, useMe, usePath, useS, useWs } from "../data";
import { Avatar, Confirm, Dialog, DialogHead, Empty, Field, Grow, Icon, IconButton, MenuItem, MenuLine, Popover, Rows, Segmented, Select } from "../parts/base";
import { ago, fileSize, fold, fullDate, tag } from "../parts/dates";
import { toast } from "../parts/toast";
import { ADMIN } from "./admin-words";
import { Head } from "./head";
import { firstModel, KeyAndModel, Part, PROVIDERS, Sections, type Provider } from "./settings";

const SECTIONS = ["people", "reports", "stats", "events", "faults", "ai"] as const;
type Section = (typeof SECTIONS)[number];
const ICONS: Record<Section, IconNode> = { people: Users, reports: Flag, stats: ChartColumn, events: Activity, faults: TriangleAlert, ai: Sparkles };

const useA = () => ADMIN[useLocale()];
const useAdmin = <T,>(path: string) => useQuery({ queryKey: ["admin", path], queryFn: () => get<T>(`/admin${path}`) });

/** Sends a change and reads the panel anew. Resolves to undefined after saying why it failed. */
function useRun() {
  const s = useS();
  return async <T = unknown,>(method: string, path: string, body?: unknown): Promise<T | undefined> => {
    try { const result = await api<T>(method, `/admin${path}`, body); void queryClient.invalidateQueries({ queryKey: ["admin"] }); void queryClient.invalidateQueries({ queryKey: ["me"] }); return result; }
    catch (error) { toast({ text: errorText(s, error), tone: "error" }); return undefined; }
  };
}

export default function AdminView({ section }: { section?: string }) {
  const s = useS();
  const a = useA();
  const path = usePath();
  const { openReports } = useMe();
  const [adding, setAdding] = useState(false);
  const current: Section = SECTIONS.find((item) => item === section) ?? "people";
  return (
    <>
      <Head title={s.admin} action={current === "people" ? <button type="button" className="btn btn-primary btn-sm max-md:btn-md gap-1.5" onClick={() => setAdding(true)}><Icon of={Plus} />{a.addPerson}</button> : null} />
      <div className="grid gap-6 px-4 pb-12 md:grid-cols-[12rem_minmax(0,48rem)] md:gap-10 md:px-6">
        <Sections label={s.admin} current={current} items={SECTIONS.map((key) => ({ key, href: path(`/admin/${key}`), icon: ICONS[key], name: a[key], count: key === "reports" ? openReports : undefined }))} />
        <div className="min-w-0 space-y-10">{current === "people" ? <People /> : current === "reports" ? <Reports /> : current === "stats" ? <Numbers /> : current === "events" ? <Events /> : current === "faults" ? <Faults /> : <Ai />}</div>
      </div>
      {adding && <AddPerson onClose={() => setAdding(false)} />}
    </>
  );
}

/** Waiting, failed or empty; otherwise what was read. */
function Read<T>({ query, empty, children }: { query: { data?: T; error: unknown; refetch: () => unknown }; empty?: string | false; children: (data: T) => ReactNode }) {
  const s = useS();
  if (query.error && !query.data) return <Empty title={errorText(s, query.error)}><button type="button" className="btn" onClick={() => void query.refetch()}>{s.retry}</button></Empty>;
  if (!query.data) return <Rows />;
  return empty ? <Empty title={empty} /> : <>{children(query.data)}</>;
}

/* ---- people ---------------------------------------------------------------- */
/** Twelve letters and digits that cannot be mistaken for one another, in groups that can be read out. */
function randomPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const pick = () => { for (;;) { const [byte] = crypto.getRandomValues(new Uint8Array(1)); if (byte! < 248) return letters[byte! % letters.length]; } };
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, pick).join("")).join("-");
}

function PasswordField({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint: string }) {
  const a = useA();
  return <Field label={a.password} hint={hint}><span className="flex gap-2"><input required minLength={8} maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} className="input min-w-0 flex-1 font-mono" value={value} onChange={(event) => onChange(event.target.value)} /><button type="button" className="btn" onClick={() => onChange(randomPassword())}><Icon of={RefreshCw} size={16} />{a.random}</button></span></Field>;
}

/** The only moment the password can be read: afterwards the server has no more than its digest. */
function HandOver({ title, email, password, onClose }: { title: string; email: string; password: string; onClose: () => void }) {
  const s = useS();
  const a = useA();
  const { server } = useMe();
  const copy = async (text: string) => { await navigator.clipboard.writeText(text); toast({ text: s.copied }); };
  return (
    <><DialogHead title={title} onClose={onClose} />
      <div className="space-y-4 px-5 pb-5">
        <p className="text-sm text-muted">{a.handOver}</p>
        <dl className="divide-y divide-line rounded-box outline-1 outline-line">{([[s.address, server.url], [s.email, email], [a.password, password]] as const).map(([name, value]) => <div key={name} className="flex items-center gap-3 py-1.5 pr-1.5 pl-3.5"><dt className="w-20 shrink-0 text-sm text-muted">{name}</dt><dd className={`min-w-0 flex-1 font-medium [overflow-wrap:anywhere] ${name === a.password ? "font-mono" : ""}`}>{value}</dd><IconButton of={Copy} label={`${s.copy}: ${name}`} onClick={() => void copy(value)} /></div>)}</dl>
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.close}</button><button type="button" autoFocus className="btn btn-primary" onClick={() => void copy(a.handText(server.url, email, password))}><Icon of={Copy} size={16} />{a.copyAll}</button></div>
      </div></>
  );
}

function AddPerson({ onClose }: { onClose: () => void }) {
  const s = useS();
  const a = useA();
  const run = useRun();
  const locale = useLocale();
  const { workspaces } = useMe();
  const { id, sync } = useWs();
  const open = workspaces.filter((item) => item.role !== "member");
  const [form, setForm] = useState({ name: "", email: "", password: randomPassword(), workspaceId: open.some((item) => item.id === id) ? id : "", role: "member", isAdmin: false });
  const [made, setMade] = useState<{ name: string; email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof form>) => setForm((old) => ({ ...old, ...change }));
  const owner = open.find((item) => item.id === form.workspaceId)?.role === "owner";
  return (
    <Dialog label={a.addPerson} onClose={onClose}>
      {made ? <HandOver title={a.added(made.name)} email={made.email} password={form.password} onClose={onClose} /> : <><DialogHead title={a.addPerson} onClose={onClose} />
        <form className="space-y-4 px-5 pb-5" autoComplete="off" onSubmit={async (event) => { event.preventDefault(); setBusy(true); const result = await run<{ name: string; email: string }>("POST", "/people", { ...form, locale, role: owner ? form.role : "member", workspaceId: form.workspaceId || null }); setBusy(false); if (result) { setMade(result); void sync(); } }}>
          <Field label={s.name}><input autoFocus required maxLength={120} autoComplete="off" className="input w-full" value={form.name} onChange={(event) => set({ name: event.target.value })} /></Field>
          <Field label={s.email}><input type="email" required maxLength={200} autoComplete="off" className="input w-full" value={form.email} onChange={(event) => set({ email: event.target.value })} /></Field>
          <PasswordField value={form.password} onChange={(password) => set({ password })} hint={a.passwordHint} />
          <div className="flex gap-3"><div className="min-w-0 flex-1"><Field label={a.joins}><Select className="w-full" value={form.workspaceId} onChange={(event) => set({ workspaceId: event.target.value })}><option value="">{a.ownOnly}</option>{open.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field></div>
            {owner && <Field label={s.role}><Select value={form.role} onChange={(event) => set({ role: event.target.value })}>{(["member", "admin", "owner"] as const).map((key) => <option key={key} value={key}>{s.roles[key]}</option>)}</Select></Field>}</div>
          <label className="flex items-start gap-2.5"><input type="checkbox" className="checkbox checkbox-sm mt-0.5" checked={form.isAdmin} onChange={(event) => set({ isAdmin: event.target.checked })} /><span>{a.isAdmin}<span className="block text-sm text-muted">{a.isAdminHint}</span></span></label>
          <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-primary" disabled={busy}>{a.addPerson}</button></div>
        </form></>}
    </Dialog>
  );
}

function NewPassword({ person, onClose }: { person: Person; onClose: () => void }) {
  const s = useS();
  const a = useA();
  const run = useRun();
  const [password, setPassword] = useState(randomPassword);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog label={a.newPassword} onClose={onClose}>
      {done ? <HandOver title={a.passwordSet(person.name)} email={person.email} password={password} onClose={onClose} /> : <><DialogHead title={`${a.newPassword}: ${person.name}`} onClose={onClose} />
        <form className="space-y-4 px-5 pb-5" autoComplete="off" onSubmit={async (event) => { event.preventDefault(); setBusy(true); if (await run("POST", `/people/${person.id}/password`, { password })) setDone(true); setBusy(false); }}>
          <PasswordField value={password} onChange={setPassword} hint={a.newPasswordHint} />
          <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-primary" disabled={busy}>{a.set}</button></div>
        </form></>}
    </Dialog>
  );
}

function EditPerson({ person, onClose }: { person: Person; onClose: () => void }) {
  const s = useS();
  const a = useA();
  const run = useRun();
  const [name, setName] = useState(person.name);
  const [email, setEmail] = useState(person.email);
  return (
    <Dialog label={a.editPerson} onClose={onClose}><DialogHead title={a.editPerson} onClose={onClose} />
      <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await run("PATCH", `/people/${person.id}`, { name, email })) { toast({ text: s.saved }); onClose(); } }}>
        <Field label={s.name}><input autoFocus required maxLength={120} autoComplete="off" className="input w-full" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label={s.email}><input type="email" required maxLength={200} autoComplete="off" className="input w-full" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-primary">{s.save}</button></div>
      </form></Dialog>
  );
}

const Tag = ({ children, quiet }: { children: ReactNode; quiet?: boolean }) => <span className={`shrink-0 rounded-selector px-1.5 py-0.5 text-xs font-medium ${quiet ? "bg-base-content/[.08] text-muted" : "bg-success/12 text-success"}`}>{children}</span>;

function People() {
  const s = useS();
  const a = useA();
  const locale = useLocale();
  const { user } = useMe();
  const run = useRun();
  const people = useAdmin<Person[]>("/people");
  const [text, setText] = useState("");
  const [ask, setAsk] = useState<{ what: "edit" | "password" | "close" | "remove"; person: Person } | null>(null);
  const found = (people.data ?? []).filter((person) => fold(`${person.name} ${person.email}`).includes(fold(text.trim())));
  return (
    <div>
      {(people.data?.length ?? 0) > 7 && <input type="search" aria-label={a.findPerson} placeholder={a.findPerson} className="input mb-3 w-full" value={text} onChange={(event) => setText(event.target.value)} />}
      <Read query={people} empty={!found.length && a.nobodyFound}>{() => <ul className="divide-y divide-line">{found.map((person) => (
        <li key={person.id} className="flex items-center gap-3 py-3"><Avatar id={person.id} name={person.name} size={36} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2"><span className="truncate font-medium">{person.name}{person.id === user.id && <span className="font-normal text-muted"> ({s.you})</span>}</span>{person.isAdmin && <Tag>{a.admin}</Tag>}{person.disabledAt && <Tag quiet>{a.closed}</Tag>}</span>
            <span className="block truncate text-sm text-muted">{person.email}</span>
            <span className="block text-sm text-muted">{person.workspaces.map((item) => `${item.name} (${s.roles[item.role].toLocaleLowerCase(tag(locale))})`).join(", ")}{person.workspaces.length > 0 && " · "}{person.lastSeenAt ? <span title={fullDate(locale, person.lastSeenAt)}>{a.seen(ago(locale, person.lastSeenAt))}</span> : a.never}</span>
          </span>
          {person.id !== user.id && <Popover align="end" width={236} label={`${a.manage}: ${person.name}`} button={(props) => <IconButton of={Ellipsis} label={`${a.manage}: ${person.name}`} {...props} />}>{(close) => {
            const then = (work: () => unknown) => () => { close(); void work(); };
            return <>
              <MenuItem icon={<Icon of={KeyRound} />} onClick={then(() => setAsk({ what: "password", person }))}>{a.newPassword}</MenuItem>
              <MenuItem icon={<Icon of={Pencil} />} onClick={then(() => setAsk({ what: "edit", person }))}>{a.editPerson}</MenuItem>
              <MenuItem icon={<Icon of={person.isAdmin ? ShieldOff : ShieldCheck} />} onClick={then(() => run("PATCH", `/people/${person.id}`, { isAdmin: !person.isAdmin }))}>{person.isAdmin ? a.takeAdmin : a.makeAdmin}</MenuItem>
              <MenuItem icon={<Icon of={person.disabledAt ? UserCheck : Ban} />} onClick={then(() => person.disabledAt ? run("PATCH", `/people/${person.id}`, { disabled: false }) : setAsk({ what: "close", person }))}>{person.disabledAt ? a.open : a.close}</MenuItem>
              <MenuLine /><MenuItem tone="error" icon={<Icon of={Trash2} />} onClick={then(() => setAsk({ what: "remove", person }))}>{a.remove}</MenuItem></>;
          }}</Popover>}
        </li>))}</ul>}</Read>
      {ask?.what === "edit" && <EditPerson person={ask.person} onClose={() => setAsk(null)} />}
      {ask?.what === "password" && <NewPassword person={ask.person} onClose={() => setAsk(null)} />}
      {ask?.what === "close" && <Confirm title={`${a.close}: ${ask.person.name}`} text={a.closeAsk(ask.person.name)} action={a.close} onClose={() => setAsk(null)} onYes={() => run("PATCH", `/people/${ask.person.id}`, { disabled: true })} />}
      {ask?.what === "remove" && <Confirm title={`${a.remove}: ${ask.person.name}`} text={a.removeAsk(ask.person.name)} phrase={ask.person.email} action={a.remove} onClose={() => setAsk(null)} onYes={() => run("DELETE", `/people/${ask.person.id}`)} />}
    </div>
  );
}

/* ---- reports ---------------------------------------------------------------- */
function Reports() {
  const s = useS();
  const a = useA();
  const locale = useLocale();
  const { user, workspaces } = useMe();
  const { sync } = useWs();
  const run = useRun();
  const [which, setWhich] = useState<"open" | "closed">("open");
  const list = useAdmin<Report[]>(`/reports?resolved=${which === "closed"}`);
  const [ask, setAsk] = useState<{ what: "content" | "close"; report: Report } | null>(null);
  return (
    <div className="space-y-4">
      <Segmented label={a.reports} value={which} onChange={setWhich} options={[{ value: "open", label: a.openReports }, { value: "closed", label: a.closedReports }]} />
      <Read query={list} empty={!list.data?.length && (which === "open" ? a.noReports : a.noClosed)}>{(items) => <ul className="space-y-3">{items.map((item) => {
        const by = item.reporter ?? a.someone, about = item.subject ?? (item.kind === "comment" && !item.subjectId ? "Panok" : a.someone);
        return (
          <li key={item.id} className="rounded-box bg-base-100 p-4 shadow-card">
            <h2 className="font-semibold">{item.kind === "block" ? a.blockedBy(by, about) : `${a.kinds[item.kind]}: ${item.reason ? s.reasons[item.reason] : ""}`}</h2>
            <p className="mt-0.5 text-sm text-muted">{item.kind !== "block" && <>{a.about(about)} · {a.by(by)} · </>}{item.workspace && <>{item.workspace} · </>}<time dateTime={item.createdAt} title={fullDate(locale, item.createdAt)}>{ago(locale, item.createdAt)}</time>{item.resolver && <> · {a.resolvedBy(item.resolver)}</>}</p>
            {item.excerpt && <blockquote className="mt-3 rounded-field bg-base-200 px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{item.kind === "comment" ? `“${item.excerpt}”` : item.excerpt}</blockquote>}
            {item.note && <p className="mt-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"><span className="text-muted">{by}: </span>{item.note}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm max-md:btn-md" onClick={() => void run("PATCH", `/reports/${item.id}`, { resolved: which === "open" })}>{which === "open" ? a.resolve : a.reopen}</button>
              {item.present && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md text-error" onClick={() => setAsk({ what: "content", report: item })}>{item.kind === "file" ? a.removeFile : a.removeComment}</button>}
              {item.subjectId && item.subject && item.subjectId !== user.id && !item.subjectDisabledAt && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => setAsk({ what: "close", report: item })}>{a.close}</button>}
              {item.cardId && workspaces.some((space) => space.id === item.workspaceId) && <Link href={`/w/${item.workspaceId}/c/${item.cardId}`} className="btn btn-ghost btn-sm max-md:btn-md">{a.openCard}</Link>}
              {(item.kind === "comment" || item.kind === "file") && !item.present && <span className="text-sm text-muted">{a.gone}</span>}
            </div>
          </li>);
      })}</ul>}</Read>
      {ask?.what === "content" && <Confirm title={ask.report.kind === "file" ? a.removeFile : a.removeComment} text={a.removeContentAsk} action={s.remove} onClose={() => setAsk(null)} onYes={async () => { await run("DELETE", `/reports/${ask.report.id}/content`); void sync(); }} />}
      {ask?.what === "close" && <Confirm title={`${a.close}: ${ask.report.subject}`} text={a.closeAsk(ask.report.subject!)} action={a.close} onClose={() => setAsk(null)} onYes={() => run("PATCH", `/people/${ask.report.subjectId}`, { disabled: true })} />}
    </div>
  );
}

/* ---- statistics --------------------------------------------------------------- */
const Table = ({ heads, rows }: { heads: string[]; rows: ReactNode[][] }) => (
  <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-line text-left text-muted">{heads.map((head, index) => <th key={head} scope="col" className={`py-2 pr-4 font-medium last:pr-0 ${index ? "text-right" : ""}`}>{head}</th>)}</tr></thead>
    <tbody className="divide-y divide-line">{rows.map((row, index) => <tr key={index}>{row.map((cell, at) => at ? <td key={at} className="tabular py-2 pr-4 text-right whitespace-nowrap last:pr-0">{cell}</td> : <th key={at} scope="row" className="py-2 pr-4 text-left font-medium">{cell}</th>)}</tr>)}</tbody></table></div>
);

function Days({ days }: { days: Stats["days"] }) {
  const a = useA();
  const locale = useLocale();
  const [at, setAt] = useState<number | null>(null);
  const number = (value: number) => value.toLocaleString(tag(locale));
  const name = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(tag(locale), { day: "numeric", month: "short" });
  // A round number above the tallest day, so the one line across means something.
  const most = Math.max(...days.map((day) => day.events), 1), step = 10 ** Math.floor(Math.log10(most)), top = Math.max(4, [1, 2, 5, 10].map((n) => n * step).find((n) => n >= most)!);
  const shown = at === null ? null : days[at]!;
  return (
    <div>
      <div className="relative pt-7" onPointerLeave={() => setAt(null)}>
        {shown && <p role="status" className="pointer-events-none absolute top-0 z-1 rounded-field bg-neutral px-2 py-1 text-xs whitespace-nowrap text-neutral-content" style={at! < 15 ? { left: `${(at! / 30) * 100}%` } : { right: `${((29 - at!) / 30) * 100}%` }}>{a.dayTip(name(shown.day), shown.events, shown.people)}</p>}
        <div className="relative h-40 border-b border-line">
          {[1, .5].map((part) => <span key={part} className="absolute inset-x-0 border-t border-line/70" style={{ bottom: `${part * 100}%` }}><span className="tabular absolute left-0 bg-base-200 pr-1 text-xs text-muted">{number(top * part)}</span></span>)}
          <div className="absolute inset-0 left-9 flex" role="list" aria-label={a.daily}>{days.map((day, index) => (
            <button key={day.day} type="button" role="listitem" aria-label={a.dayTip(name(day.day), day.events, day.people)} className="flex h-full min-w-0 flex-1 cursor-default items-end px-px focus-visible:-outline-offset-2" onPointerEnter={() => setAt(index)} onFocus={() => setAt(index)} onBlur={() => setAt(null)}>
              <span className={`mx-auto block w-full max-w-5 rounded-t-[4px] bg-[oklch(.55_.11_155)] transition-opacity dark:bg-[oklch(.68_.12_155)] ${at !== null && at !== index ? "opacity-45" : ""}`} style={{ height: day.events ? `max(2px, ${(day.events / top) * 100}%)` : 0 }} />
            </button>))}</div>
        </div>
        <div className="mt-1.5 flex justify-between pl-9 text-xs text-muted">{[0, 10, 20, 29].map((index) => days[index] && <span key={index}>{name(days[index]!.day)}</span>)}</div>
      </div>
      <details className="mt-3 text-sm"><summary className="w-fit py-1 text-muted underline-offset-4 hover:underline max-md:py-3">{a.asTable}</summary><div className="mt-2 max-h-80 overflow-y-auto"><Table heads={[a.day, a.actions, a.activePeople]} rows={[...days].reverse().map((day) => [name(day.day), number(day.events), number(day.people)])} /></div></details>
    </div>
  );
}

function Numbers() {
  const a = useA();
  const locale = useLocale();
  const stats = useAdmin<Stats>("/stats");
  const number = (value: number) => value.toLocaleString(tag(locale));
  return <Read query={stats}>{({ totals, days, delivery, workspaces }) => <>
    <Part title={a.daily} hint={a.dailyHint}><Days days={days} /></Part>
    <Part title={a.total}><dl className="grid gap-x-10 sm:grid-cols-2">{([[a.nPeople, totals.people], [a.nActive, totals.active], [a.nPhones, totals.phones], [a.nDisabled, totals.disabled], [a.nSpaces, totals.workspaces], [a.nCards, totals.cards], [a.nOpen, totals.openCards], [a.nComments, totals.comments], [a.nFiles, totals.files], [a.nFileSize, fileSize(locale, totals.fileBytes)], [a.nDb, fileSize(locale, totals.databaseBytes)]] as [string, number | string][]).map(([name, value]) => <div key={name} className="flex items-baseline justify-between gap-4 border-b border-line py-2"><dt className="text-muted">{name}</dt><dd className="tabular font-semibold">{typeof value === "number" ? number(value) : value}</dd></div>)}</dl></Part>
    <Part title={a.delivery} hint={a.deliveryHint}><Table heads={[a.channel, a.sent, a.failed]} rows={[[a.mail, number(delivery.emailSent), number(delivery.emailFailed)], [a.push, number(delivery.pushSent), number(delivery.pushFailed)]]} /></Part>
    <Part title={a.spaces}><Table heads={[a.spaces, a.members, a.nCards, a.lastMove]} rows={workspaces.map((space) => [space.name, number(space.members), number(space.cards), space.lastAt ? ago(locale, space.lastAt) : "–"])} /></Part>
  </>}</Read>;
}

/* ---- events and errors --------------------------------------------------------- */
function Events() {
  const s = useS();
  const a = useA();
  const locale = useLocale();
  const [kind, setKind] = useState<"account" | "work">("account");
  const list = useInfiniteQuery({
    queryKey: ["admin", "events", kind], initialPageParam: 0,
    queryFn: ({ pageParam }) => get<AdminEvent[]>(`/admin/events?kind=${kind}${pageParam ? `&before=${pageParam}` : ""}`),
    getNextPageParam: (page) => (page.length === 50 ? page.at(-1)!.id : undefined),
  });
  const items = list.data?.pages.flat() ?? [];
  const text = (item: AdminEvent) => {
    const actor = item.actor ?? (kind === "work" && !item.actorId ? "Panok" : a.someone);
    return kind === "work" ? `${actor} ${a.work[item.type] ?? item.type}` : a.account[item.type]?.(actor, item.subject ?? a.someone) ?? item.type;
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Segmented label={a.events} value={kind} onChange={setKind} options={[{ value: "account", label: a.accountEvents }, { value: "work", label: a.workEvents }]} />{kind === "work" && <p className="text-sm text-muted">{a.workHint}</p>}</div>
      <Read query={list} empty={!items.length && a.noEvents}>{() => <ul className="divide-y divide-line">{items.map((item) => <li key={item.id} className="flex items-baseline justify-between gap-4 py-2 text-sm"><span className="min-w-0"><span className="block">{text(item)}</span>{item.workspace && <span className="block truncate text-muted">{item.workspace}{item.via === "api" && " · API"}</span>}</span><time dateTime={item.createdAt} title={fullDate(locale, item.createdAt)} className="shrink-0 text-xs text-muted">{ago(locale, item.createdAt)}</time></li>)}</ul>}</Read>
      {list.hasNextPage && <div className="text-center"><button type="button" className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{s.showMore}</button></div>}
    </div>
  );
}

function Faults() {
  const a = useA();
  const locale = useLocale();
  const run = useRun();
  const list = useAdmin<Fault[]>("/faults");
  const [asking, setAsking] = useState(false);
  return (
    <div>
      <Read query={list} empty={!list.data?.length && a.noFaults}>{(items) => <>
        <ul className="divide-y divide-line">{items.map((item) => (
          <li key={item.id} className="py-3"><p className="font-medium [overflow-wrap:anywhere]">{item.message}</p>
            <p className="mt-0.5 text-sm text-muted [overflow-wrap:anywhere]">{a.sources[item.source] ?? item.source}{item.place && <> · {item.place}</>} · {a.times(item.count)} · <span title={fullDate(locale, item.lastAt)}>{a.last(ago(locale, item.lastAt))}</span>{item.count > 1 && <> · <span title={fullDate(locale, item.firstAt)}>{a.first(ago(locale, item.firstAt))}</span></>}</p>
            <div className="mt-1.5 flex flex-wrap items-start gap-x-4 text-sm">{item.stack && <details className="min-w-0 max-w-full open:w-full"><summary className="w-fit py-1 underline-offset-4 hover:underline max-md:py-3">{a.details}</summary><pre className="mt-1 mb-2 overflow-x-auto rounded-field bg-base-300/50 p-3 text-xs">{item.stack}</pre></details>}<button type="button" className="py-1 text-muted underline-offset-4 hover:underline max-md:py-3" onClick={() => void run("DELETE", `/faults/${item.id}`)}>{a.clear}</button></div>
          </li>))}</ul>
        {items.length > 1 && <button type="button" className="btn mt-4" onClick={() => setAsking(true)}>{a.clearAll}</button>}</>}</Read>
      {asking && <Confirm title={a.clearAll} text={a.clearAllAsk} action={a.clearAll} onClose={() => setAsking(false)} onYes={() => run("DELETE", "/faults")} />}
    </div>
  );
}

/* ---- the assistant --------------------------------------------------------------- */
function Ai() {
  const settings = useAdmin<ServerAi>("/ai");
  return <Read query={settings}>{(data) => <><Providers {...data} /><Rules key={data.rules ?? ""} rules={data.rules} /></>}</Read>;
}

function Providers({ active, keys }: ServerAi) {
  const a = useA();
  const run = useRun();
  const [editing, setEditing] = useState<Provider | null>(null);
  const [removing, setRemoving] = useState<Provider | null>(null);
  const row = "flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2.5";
  const radio = (value: Provider | null, disabled = false) => <input type="radio" name="provider" className="radio radio-sm disabled:opacity-60" disabled={disabled} checked={active === value} onChange={() => void run("PATCH", "/ai", { active: value })} />;
  return (
    <Part title={a.aiProvider} hint={a.aiProviderHint}>
      <ul className="divide-y divide-line">
        {(Object.keys(PROVIDERS) as Provider[]).map((provider) => {
          const saved = keys.find((item) => item.provider === provider);
          return (
            <li key={provider} className={row}>
              <label className="flex min-w-48 flex-1 items-center gap-3">{radio(provider, !saved)}<span className="min-w-0"><span className="block font-medium">{PROVIDERS[provider]}</span><span className="block text-sm text-muted [overflow-wrap:anywhere]">{saved ? `${saved.model} · ${a.keyEnds(saved.keyHint)}` : a.noKey}</span></span></label>
              <span className="flex items-center gap-1 max-md:pl-8"><button type="button" className="btn btn-sm max-md:btn-md" aria-label={`${saved ? a.editKey : a.enterKey}: ${PROVIDERS[provider]}`} onClick={() => setEditing(provider)}>{saved ? <Icon of={Pencil} size={16} /> : <Icon of={KeyRound} size={16} />}{saved ? a.editKey : a.enterKey}</button>{saved && <IconButton of={Trash2} label={`${a.removeKey}: ${PROVIDERS[provider]}`} onClick={() => setRemoving(provider)} />}</span>
            </li>
          );
        })}
        <li className={row}><label className="flex flex-1 items-center gap-3">{radio(null)}<span><span className="block font-medium">{a.aiNone}</span><span className="block text-sm text-muted">{a.aiNoneHint}</span></span></label></li>
      </ul>
      {editing && <ProviderKey provider={editing} saved={keys.find((item) => item.provider === editing)} onClose={() => setEditing(null)} />}
      {removing && <Confirm title={`${a.removeKey}: ${PROVIDERS[removing]}`} text={a.removeKeyAsk(PROVIDERS[removing])} action={a.removeKey} onClose={() => setRemoving(null)} onYes={() => run("DELETE", `/ai/keys/${removing}`)} />}
    </Part>
  );
}

function ProviderKey({ provider, saved, onClose }: { provider: Provider; saved?: ServerAi["keys"][number]; onClose: () => void }) {
  const s = useS();
  const a = useA();
  const run = useRun();
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(saved?.model ?? firstModel(provider));
  const [busy, setBusy] = useState(false);
  const key = apiKey ? { apiKey } : {};
  return (
    <Dialog label={PROVIDERS[provider]} onClose={onClose}><DialogHead title={PROVIDERS[provider]} onClose={onClose} />
      <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); setBusy(true); const done = await run("PUT", "/ai/keys", { provider, model, ...key }); setBusy(false); if (done) { toast({ text: s.saved }); onClose(); } }}>
        <KeyAndModel saved={!!saved} savedHint={saved ? a.keySaved(saved.keyHint) : ""} apiKey={apiKey} onKey={setApiKey} model={model} onModel={setModel} load={apiKey ? (apiKey.length < 8 ? null : () => api<string[]>("POST", "/admin/ai/models", { provider, apiKey })) : saved ? () => api<string[]>("POST", "/admin/ai/models", { provider }) : null} />
        <p className="text-xs text-muted">{a.keyHint}</p>
        <div className="flex justify-end"><button className="btn btn-primary" disabled={busy || !model.trim() || (!saved && !apiKey)}>{s.save}</button></div>
      </form></Dialog>
  );
}

function Rules({ rules }: { rules: string | null }) {
  const s = useS();
  const a = useA();
  const run = useRun();
  const standard = DEFAULT_AI_RULES[useLocale()];
  const [text, setText] = useState(rules ?? standard);
  const [asking, setAsking] = useState(false);
  const now = rules ?? standard;
  return (
    <Part title={a.aiRules} hint={a.aiRulesHint}>
      <form onSubmit={async (event) => { event.preventDefault(); if (await run("PATCH", "/ai", { rules: text.trim() === standard ? null : text.trim() })) toast({ text: s.saved }); }}>
        <Grow aria-label={a.aiRules} maxLength={8000} className="textarea min-h-40 px-3 py-2.5 text-sm leading-relaxed" value={text} onChange={(event) => setText(event.target.value)} />
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2"><button className="btn btn-primary" disabled={text.trim() === now}>{s.save}</button>{rules !== null && <button type="button" className="btn btn-ghost" onClick={() => setAsking(true)}>{a.rulesReset}</button>}<span className="text-sm text-muted">{rules === null ? a.rulesDefault : a.rulesOwn}</span></div>
      </form>
      {asking && <Confirm title={a.rulesReset} text={a.rulesResetAsk} action={a.rulesReset} onClose={() => setAsking(false)} onYes={() => run("PATCH", "/ai", { rules: null })} />}
    </Part>
  );
}
