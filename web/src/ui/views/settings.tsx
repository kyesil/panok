import { Ban, Copy, Ellipsis, Flag, Heart, Info, KeyRound, LayoutGrid, Plus, Sparkles, Trash2, UserMinus, Users, X, type IconNode } from "lucide";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { version } from "../../../package.json";
import { WORKSPACE_PRESETS } from "../../lib/ai-presets";
import { api, get, type ApiKey, type Invite } from "../api";
import { errorText, useLocale, useMe, usePath, useS, useSend, useSetPrefs, useWs } from "../data";
import { Avatar, Confirm, Dialog, DialogHead, Field, Icon, IconButton, MenuItem, MenuLine, Popover, Segmented, Select, Swatches } from "../parts/base";
import { ago, fullDate } from "../parts/dates";
import { ReportDialog, useBlock, type Reported } from "../parts/safety";
import { toast } from "../parts/toast";
import { Head } from "./head";

const SECTIONS = ["general", "members", "ai", "keys", "about"] as const;
type Section = (typeof SECTIONS)[number];

export function SettingsView({ section }: { section?: string }) {
  const s = useS();
  const path = usePath();
  const current: Section = SECTIONS.find((item) => item === section) ?? "general";
  const names: Record<Section, [string, IconNode]> = { general: [s.workspace, LayoutGrid], members: [s.members, Users], ai: [s.ai, Sparkles], keys: [s.keys, KeyRound], about: [s.about, Info] };
  return (
    <>
      <Head title={s.settings} />
      <div className="grid gap-6 px-2.5 pb-12 md:grid-cols-[12rem_minmax(0,40rem)] md:gap-10 md:px-6">
        <Sections label={s.settings} current={current} items={SECTIONS.map((key) => ({ key, href: path(`/settings/${key}`), icon: names[key][1], name: names[key][0] }))} />
        <div className="min-w-0 space-y-10">{current === "general" ? <General /> : current === "members" ? <Members /> : current === "ai" ? <Ai /> : current === "keys" ? <Keys /> : <About />}</div>
      </div>
    </>
  );
}

/** The parts of a screen: a column at its side, on a phone a row that starts at the one that is open. */
export function Sections({ label, current, items }: { label: string; current: string; items: { key: string; href: string; icon: IconNode; name: string; count?: number }[] }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => { const nav = row.current, here = nav?.querySelector<HTMLElement>("[aria-current]"); if (nav && here) nav.scrollLeft = here.offsetLeft - nav.offsetLeft - (nav.clientWidth - here.clientWidth) / 2; }, [current]);
  return (
    <nav ref={row} aria-label={label} className="flex gap-1 overflow-x-auto [scrollbar-width:none] max-md:-mx-4 max-md:px-4 md:flex-col">
      {items.map((item) => <Link key={item.key} href={item.href} aria-current={item.key === current ? "page" : undefined} className={`flex h-9 shrink-0 items-center gap-2.5 rounded-field px-2.5 text-sm font-medium max-md:h-11 ${item.key === current ? "bg-base-content/[.08]" : "text-muted hover:bg-base-content/[.05] hover:text-base-content"}`}><Icon of={item.icon} /><span className="flex-1">{item.name}</span>{!!item.count && <span className="tabular rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-content">{item.count}</span>}</Link>)}
    </nav>
  );
}

export function Part({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return <section><header className="mb-3 flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{title}</h2>{hint && <p className="mt-1 max-w-prose text-sm text-muted">{hint}</p>}</div>{action}</header>{children}</section>;
}
export const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5"><span><span className="block font-medium">{label}</span>{hint && <span className="block max-w-sm text-sm text-muted">{hint}</span>}</span>{children}</div>;

export function CopyBox({ text }: { text: string }) {
  const s = useS();
  return <div className="flex items-center gap-1 rounded-field bg-base-100 py-1 pr-1 pl-3 outline-1 outline-line"><code className="min-w-0 flex-1 overflow-x-auto py-1 text-sm whitespace-nowrap [scrollbar-width:none]">{text}</code><IconButton of={Copy} label={s.copy} onClick={async () => { await navigator.clipboard.writeText(text); toast({ text: s.copied }); }} /></div>;
}

const SOURCE = "https://github.com/kyesil/panok";

/** What this is, who makes it and where to write. The phone app has the same list at the end of its settings. */
function About() {
  const s = useS();
  const links = [
    [s.website, "panok.yesil.dev", "https://panok.yesil.dev"], [s.developer, "yesil.dev", "https://yesil.dev"], [s.sourceCode, "github.com/kyesil/panok", SOURCE], [s.license, "GPL-3.0", `${SOURCE}/blob/main/LICENSE`],
    ["Google Play", s.writeReview, "https://play.google.com/store/apps/details?id=dev.yesil.panok"], ["GitHub", s.openIssue, `${SOURCE}/issues/new`],
  ] as const;
  return (
    <Part title={s.about} hint={`Panok · ${s.versionIs(version)}`}>
      <div className="divide-y divide-line">
        {links.map(([label, text, href]) => <Line key={label} label={label}><a href={href} target="_blank" rel="noreferrer" className="flex min-h-9 items-center underline underline-offset-4 hover:text-primary">{text}</a></Line>)}
        <Line label={s.support} hint={s.supportHint}><a href="https://yesil.dev/donate?from=panok" target="_blank" rel="noreferrer" className="btn"><Icon of={Heart} className="text-error" />{s.support}</a></Line>
        <Line label={s.madeWith}><span className="text-muted">Claude Opus 5.6</span></Line>
      </div>
    </Part>
  );
}

/** Name, looks, password: what someone sets for themselves. */
export function MyDetails() {
  const s = useS();
  const { user, blocked } = useMe();
  const block = useBlock();
  const client = useQueryClient();
  const setPrefs = useSetPrefs();
  const [name, setName] = useState(user.name);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <Part title={s.myDetails}>
        <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); try { await api("PATCH", "/me", { name }); await client.invalidateQueries({ queryKey: ["me"] }); toast({ text: s.saved }); } catch (failure) { toast({ text: errorText(s, failure), tone: "error" }); } }}>
          <Field label={s.name}><input required maxLength={120} autoComplete="name" className="input w-full" value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label={s.email}><input readOnly className="input w-full text-muted" value={user.email} /></Field>
          <button className="btn" disabled={!name.trim() || name === user.name}>{s.save}</button>
        </form>
      </Part>
      <Part title={s.appearance}>
        <div className="divide-y divide-line">
          <Line label={s.theme}><Segmented label={s.theme} value={(user.prefs.theme as "light" | "dark") ?? "system"} onChange={(theme: string) => void setPrefs({ theme: theme === "system" ? null : theme })} options={[{ value: "system", label: s.system }, { value: "light", label: s.light }, { value: "dark", label: s.dark }]} /></Line>
          <Line label={s.language}><Segmented label={s.language} value={(user.prefs.locale as "tr" | "en") ?? "system"} onChange={(locale: string) => void setPrefs({ locale: locale === "system" ? null : locale })} options={[{ value: "system", label: s.system }, { value: "tr", label: "Türkçe" }, { value: "en", label: "English" }]} /></Line>
        </div>
      </Part>
      {blocked.length > 0 && <Part title={s.blockedPeople}><ul className="divide-y divide-line">{blocked.map((person) => <li key={person.id} className="flex items-center gap-3 py-2"><Avatar {...person} size={30} /><span className="min-w-0 flex-1 truncate font-medium">{person.name}</span><button type="button" className="btn btn-sm max-md:btn-md" onClick={() => void block(person.id, false)}>{s.unblock}</button></li>)}</ul></Part>}
      <Part title={s.password}>
        <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); setError(""); try { await api("POST", "/me/password", { current, next }); setCurrent(""); setNext(""); toast({ text: s.passwordChanged }); } catch (failure) { setError(errorText(s, failure)); } }}>
          <input type="email" hidden autoComplete="username" readOnly value={user.email} />
          <Field label={s.currentPassword}><input type="password" required autoComplete="current-password" className="input w-full" value={current} onChange={(event) => setCurrent(event.target.value)} /></Field>
          <Field label={s.newPassword} hint={s.passwordHint}><input type="password" required minLength={8} autoComplete="new-password" className="input w-full" value={next} onChange={(event) => setNext(event.target.value)} /></Field>
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <button className="btn" disabled={!current || next.length < 8}>{s.changePassword}</button>
        </form>
      </Part>
      <Part title={s.deleteAccount} action={<a href="/privacy" className="flex min-h-9 items-center text-sm font-medium underline-offset-4 hover:underline">{s.privacy}</a>}>
        <button className="btn text-error" onClick={() => setLeaving(true)}>{s.deleteAccount}</button>
      </Part>
      {leaving && <DeleteAccount onClose={() => setLeaving(false)} />}
    </>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const s = useS();
  const { user } = useMe();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog label={s.deleteAccount} onClose={onClose}>
      <form className="space-y-4 p-5" onSubmit={async (event) => {
        event.preventDefault(); setError(""); setBusy(true);
        try { await api("DELETE", "/me", { password }); location.assign("/"); } catch (failure) { setError(errorText(s, failure)); setBusy(false); }
      }}>
        <div><h2 className="text-lg font-semibold">{s.deleteAccount}</h2><p className="mt-2 text-muted">{s.deleteAccountAsk}</p></div>
        <input type="email" hidden autoComplete="username" readOnly value={user.email} />
        <Field label={s.currentPassword}><input type="password" required autoFocus autoComplete="current-password" className="input w-full" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-error" disabled={busy || !password}>{s.deleteAccount}</button></div>
      </form>
    </Dialog>
  );
}

function General() {
  const s = useS();
  const { ws, canManage, id } = useWs();
  const { user, workspaces } = useMe();
  const send = useSend();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [name, setName] = useState(ws.name);
  const [ask, setAsk] = useState<"leave" | "delete" | { board: string; name: string } | { label: string; name: string } | null>(null);
  const [label, setLabel] = useState<{ id?: string; name: string; color: string } | null>(null);
  const gone = async () => { await client.invalidateQueries({ queryKey: ["me"] }); navigate("/"); };
  return (
    <>
      <Part title={s.workspaceName}>
        <form className="flex gap-2" onSubmit={async (event) => { event.preventDefault(); if (await send("PATCH", "", { name })) { toast({ text: s.saved }); void client.invalidateQueries({ queryKey: ["me"] }); } }}>
          <input required maxLength={120} readOnly={!canManage} aria-label={s.workspaceName} className="input flex-1" value={name} onChange={(event) => setName(event.target.value)} />{canManage && <button className="btn" disabled={!name.trim() || name === ws.name}>{s.save}</button>}
        </form>
      </Part>
      <Part title={s.labels} action={<button type="button" className="btn btn-sm max-md:btn-md" onClick={() => setLabel({ name: "", color: "sky" })}><Icon of={Plus} size={16} />{s.newLabel}</button>}>
        <ul className="flex flex-wrap gap-1.5">{ws.labels.map((item) => <li key={item.id}><button type="button" data-hue={item.color} className="tint rounded-field px-2.5 py-1 text-sm font-medium hover:brightness-97 max-md:py-2.5" onClick={() => setLabel(item)}>{item.name}</button></li>)}{!ws.labels.length && <li className="text-sm text-muted">{s.none}</li>}</ul>
      </Part>
      {ws.archivedBoards.length > 0 && <Part title={s.archivedBoards}><ul className="divide-y divide-line">{ws.archivedBoards.map((board) => <li key={board.id} data-hue={board.color} className="flex items-center gap-3 py-2"><span className="tint-dot size-3 rounded-[4px]" /><span className="min-w-0 flex-1 truncate font-medium">{board.name}</span>{canManage && <><button type="button" className="btn btn-sm max-md:btn-md" onClick={() => void send("PATCH", `/boards/${board.id}`, { archived: false })}>{s.restoreBoard}</button><IconButton of={Trash2} label={s.deleteBoard} onClick={() => setAsk({ board: board.id, name: board.name })} /></>}</li>)}</ul></Part>}
      {workspaces.length > 1 && <Part title={s.leave}><div className="flex flex-wrap gap-2"><button type="button" className="btn" onClick={() => setAsk("leave")}>{s.leave}</button>{ws.role === "owner" && <button type="button" className="btn btn-ghost text-error" onClick={() => setAsk("delete")}>{s.deleteWorkspace}</button>}</div></Part>}
      {label && <Dialog label={s.label} onClose={() => setLabel(null)} size="max-w-sm"><DialogHead title={label.id ? s.label : s.newLabel} onClose={() => setLabel(null)} />
        <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await send(label.id ? "PATCH" : "POST", label.id ? `/labels/${label.id}` : "/labels", { name: label.name, color: label.color })) setLabel(null); }}>
          <Field label={s.name}><input autoFocus required maxLength={60} className="input w-full" value={label.name} onChange={(event) => setLabel({ ...label, name: event.target.value })} /></Field><Swatches label={s.color} value={label.color} onChange={(color) => setLabel({ ...label, color })} />
          <div className="flex justify-between">{label.id ? <button type="button" className="btn btn-ghost -ml-3 text-error" onClick={() => { setAsk({ label: label.id!, name: label.name }); setLabel(null); }}>{s.delete}</button> : <span />}<button className="btn btn-primary">{s.save}</button></div></form></Dialog>}
      {ask === "leave" && <Confirm title={s.leave} text={s.leaveAsk} action={s.leave} onClose={() => setAsk(null)} onYes={async () => { try { await api("DELETE", `/w/${id}/members/${user.id}`); await gone(); } catch (error) { toast({ text: errorText(s, error), tone: "error" }); } }} />}
      {ask === "delete" && <Confirm title={s.deleteWorkspace} text={s.deleteWorkspaceAsk(ws.name)} phrase={ws.name} action={s.delete} onClose={() => setAsk(null)} onYes={async () => { try { await api("DELETE", `/w/${id}`); await gone(); } catch (error) { toast({ text: errorText(s, error), tone: "error" }); } }} />}
      {ask && typeof ask === "object" && "board" in ask && <Confirm title={s.deleteBoard} text={s.deleteBoardAsk(ask.name)} phrase={ask.name} action={s.delete} onClose={() => setAsk(null)} onYes={() => send("DELETE", `/boards/${ask.board}`)} />}
      {ask && typeof ask === "object" && "label" in ask && <Confirm title={`${s.delete}: ${ask.name}`} text={s.labels} action={s.delete} onClose={() => setAsk(null)} onYes={() => send("DELETE", `/labels/${ask.label}`)} />}
    </>
  );
}

function Members() {
  const s = useS();
  const locale = useLocale();
  const { ws, canManage, id } = useWs();
  const { user, blocked } = useMe();
  const send = useSend();
  const block = useBlock();
  const client = useQueryClient();
  const owner = ws.role === "owner";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [made, setMade] = useState<{ email: string; url: string; mailed: boolean } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [reporting, setReporting] = useState<Reported | null>(null);
  const [blocking, setBlocking] = useState<{ id: string; name: string } | null>(null);
  const isBlocked = (person: string) => blocked.some((item) => item.id === person);
  const { data: invites } = useQuery({ queryKey: ["invites", id], queryFn: () => get<Invite[]>(`/w/${id}/invites`), enabled: canManage });
  const refresh = () => client.invalidateQueries({ queryKey: ["invites", id] });
  return (
    <>
      {canManage ? <Part title={s.inviteTeam} hint={s.inviteHint}>
        <form className="flex flex-wrap gap-2" onSubmit={async (event) => { event.preventDefault(); const result = await send<{ url: string; mailed: boolean }>("POST", "/invites", { email, role }); if (result) { setMade({ email, ...result }); setEmail(""); void refresh(); } }}>
          <input type="email" required maxLength={200} aria-label={s.email} placeholder={s.email} className="input min-w-52 flex-1" value={email} onChange={(event) => setEmail(event.target.value)} />
          {owner && <Select aria-label={s.role} value={role} onChange={(event) => setRole(event.target.value)}>{(["member", "admin", "owner"] as const).map((key) => <option key={key} value={key}>{s.roles[key]}</option>)}</Select>}
          <button className="btn btn-primary">{s.invite}</button>
        </form>
        {made && <div className="mt-4 space-y-2 text-sm" role="status"><p>{made.mailed ? <>{s.inviteSent(made.email)} <span className="text-muted">{s.inviteLinkAlso}</span></> : s.inviteLink}</p><CopyBox text={made.url} /></div>}
        {!!invites?.length && <div className="mt-5"><h3 className="mb-1 text-sm font-medium">{s.pending}</h3><ul className="divide-y divide-line">{invites.map((item) => <li key={item.id} className="flex items-center gap-3 py-1.5 text-sm"><span className="min-w-0 flex-1 truncate">{item.email} <span className="text-muted">· {s.roles[item.role]} · {s.expires(ago(locale, item.expiresAt))}</span></span><IconButton of={X} label={`${s.revoke}: ${item.email}`} onClick={async () => { await send("DELETE", `/invites/${item.id}`); void refresh(); }} /></li>)}</ul></div>}
      </Part> : <p className="text-sm text-muted">{s.onlyAdmin}</p>}
      <Part title={s.members}>
        <ul className="divide-y divide-line">{ws.members.map((member) => (
          <li key={member.id} className="flex items-center gap-3 py-2.5"><Avatar {...member} size={34} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{member.name}{member.id === user.id && <span className="font-normal text-muted"> ({s.you})</span>}{isBlocked(member.id) && <span className="font-normal text-muted"> ({s.blockedTag})</span>}</span><span className="block truncate text-sm text-muted">{member.email}</span></span>
            {owner ? <Select aria-label={`${s.role}: ${member.name}`} value={member.role} onChange={(event) => void send("PATCH", `/members/${member.id}`, { role: event.target.value })}>{(["owner", "admin", "member"] as const).map((key) => <option key={key} value={key}>{s.roles[key]}</option>)}</Select> : <span className="text-sm text-muted">{s.roles[member.role]}</span>}
            {member.id !== user.id && <Popover align="end" width={220} label={`${s.more}: ${member.name}`} button={(props) => <IconButton of={Ellipsis} label={`${s.more}: ${member.name}`} {...props} />}>{(close) => <>
              <MenuItem icon={<Icon of={Flag} />} onClick={() => { close(); setReporting({ kind: "person", targetId: member.id, person: { id: member.id, name: member.name } }); }}>{s.report}</MenuItem>
              <MenuItem icon={<Icon of={Ban} />} onClick={() => { close(); if (isBlocked(member.id)) void block(member.id, false); else setBlocking(member); }}>{isBlocked(member.id) ? s.unblock : s.block}</MenuItem>
              {(owner || (canManage && member.role === "member")) && <><MenuLine /><MenuItem tone="error" icon={<Icon of={UserMinus} />} onClick={() => { close(); setRemoving(member); }}>{s.removeMember}</MenuItem></>}</>}</Popover>}
          </li>))}</ul>
      </Part>
      {reporting && <ReportDialog {...reporting} onClose={() => setReporting(null)} />}
      {blocking && <Confirm title={`${s.block}: ${blocking.name}`} text={s.blockAsk(blocking.name)} action={s.block} onClose={() => setBlocking(null)} onYes={() => block(blocking.id, true)} />}
      {removing && <Confirm title={s.removeMember} text={s.removeMemberAsk(removing.name)} action={s.removeMember} onClose={() => setRemoving(null)} onYes={() => send("DELETE", `/members/${removing.id}`)} />}
    </>
  );
}

const firstModel = (provider: string) => WORKSPACE_PRESETS.find((preset) => preset.id === provider)?.model ?? "";

/** The key and the model of a provider. A key that is already saved is never shown, only used until a new one is typed. */
function KeyAndModel({ saved, savedHint, apiKey, onKey, model, onModel, load }: { saved: boolean; savedHint: string; apiKey: string; onKey: (value: string) => void; model: string; onModel: (value: string) => void; /** Asks the provider; null while there is no key to ask with. */ load: (() => Promise<string[]>) | null }) {
  const s = useS();
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Field label={s.apiKey} hint={saved ? savedHint : undefined}><input type="password" autoComplete="off" required={!saved} minLength={8} maxLength={500} className="input w-full" value={apiKey} onChange={(event) => onKey(event.target.value)} /></Field>
      <Field label={s.model}><span className="flex gap-2"><input required maxLength={200} list="models" className="input min-w-0 flex-1" value={model} onChange={(event) => onModel(event.target.value)} /><datalist id="models">{models.map((item) => <option key={item} value={item} />)}</datalist>
        <button type="button" className="btn" disabled={busy || !load} onClick={async () => { setBusy(true); try { const list = await load!(); setModels(list); if (list.length && !list.includes(model)) onModel(list[0]!); } catch (error) { toast({ text: errorText(s, error), tone: "error" }); } setBusy(false); }}>{s.loadModels}</button></span></Field>
    </>
  );
}

function Ai() {
  const s = useS();
  const { ws, canManage, id } = useWs();
  const send = useSend();
  const client = useQueryClient();
  // The connection of the whole server serves this workspace until it has its own.
  const own = ws.ai && !ws.ai.shared && ws.ai.provider !== "chatgpt" ? ws.ai : null;
  const [provider, setProvider] = useState(own?.provider ?? "anthropic");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(own?.model ?? firstModel("anthropic"));
  const [busy, setBusy] = useState(false);
  const saved = own?.provider === provider;
  const refresh = () => client.invalidateQueries({ queryKey: ["ws", id] });
  if (!canManage) return <Part title={s.ai} hint={s.aiIntro}><p className="text-sm">{ws.ai ? s.aiReady(ws.ai.model) : s.onlyAdmin}</p></Part>;
  return (
    <Part title={s.ai} hint={s.aiIntro} action={ws.ai && <span className="shrink-0 rounded-selector bg-success/12 px-2 py-1 text-sm font-medium text-success">{s.aiReady(ws.ai.model)}</span>}>
      {ws.ai?.shared && <p className="mb-4 max-w-prose text-sm">{s.aiShared(ws.ai.model)}</p>}
      <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); setBusy(true); if (await send("PUT", "/ai", { provider, model, ...(apiKey ? { apiKey } : {}) })) { setApiKey(""); await refresh(); toast({ text: s.saved }); } setBusy(false); }}>
        <Field label={s.provider}><Select className="w-full" value={provider} onChange={(event) => { const next = event.target.value; setProvider(next); setModel(next === own?.provider ? own.model : firstModel(next)); }}>{WORKSPACE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</Select></Field>
        <KeyAndModel key={provider} saved={saved} savedHint={s.keyKept} apiKey={apiKey} onKey={setApiKey} model={model} onModel={setModel} load={apiKey.length < 8 ? null : () => api<string[]>("POST", `/w/${id}/ai/models`, { provider, apiKey })} />
        <div className="flex justify-between"><button className="btn btn-primary" disabled={busy || !model || (!saved && !apiKey)}>{s.save}</button>{own && <button type="button" className="btn btn-ghost text-error" onClick={async () => { await send("DELETE", "/ai"); void refresh(); }}>{s.aiOff}</button>}</div>
      </form>
    </Part>
  );
}

function Keys() {
  const s = useS();
  const locale = useLocale();
  const { id } = useWs();
  const { server, workspaces } = useMe();
  const client = useQueryClient();
  const { data } = useQuery({ queryKey: ["keys"], queryFn: () => get<ApiKey[]>("/me/keys") });
  const [draft, setDraft] = useState<{ name: string; scope: "read" | "write"; contacts: boolean; days: number } | null>(null);
  const [token, setToken] = useState("");
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const mcp = `${server.url}/api/mcp`;
  const refresh = () => client.invalidateQueries({ queryKey: ["keys"] });
  return (
    <>
      <Part title={s.keys} hint={s.keysIntro} action={<button type="button" className="btn btn-primary btn-sm max-md:btn-md" onClick={() => { setToken(""); setDraft({ name: "", scope: "read", contacts: false, days: 365 }); }}><Icon of={Plus} size={16} />{s.newKey}</button>}>
        <h3 className="mb-1.5 text-sm font-medium">{s.mcpAddress}</h3><CopyBox text={mcp} />
        <h3 className="mt-5 mb-1.5 text-sm font-medium">{s.forClaudeCode}</h3><CopyBox text={`claude mcp add --transport http panok ${mcp} --header "Authorization: Bearer ${token || "pnk_…"}"`} />
        <p className="mt-3 max-w-prose text-sm text-muted">{s.forOthers}</p>
      </Part>
      {!!data?.length && <ul className="divide-y divide-line">{data.map((key) => (
        <li key={key.id} className="flex items-center gap-3 py-2.5"><Icon of={KeyRound} className="text-muted" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{key.name} <code className="text-xs font-normal text-muted">{key.prefix}…</code></span>
          <span className="block text-sm text-muted">{workspaces.find((item) => item.id === key.workspaceId)?.name} · {key.scope === "read" ? s.scopeRead : s.scopeWrite} · {key.lastUsedAt ? s.lastUsed(ago(locale, key.lastUsedAt)) : s.neverUsed}{key.expiresAt && <> · <span title={fullDate(locale, key.expiresAt)}>{s.expires(new Date(key.expiresAt).toLocaleDateString(locale))}</span></>}</span></span>
          <button type="button" className="btn btn-ghost btn-sm max-md:btn-md text-error" onClick={() => setRevoking(key)}>{s.revoke}</button></li>))}</ul>}
      {draft && <Dialog label={s.newKey} onClose={() => setDraft(null)}><DialogHead title={s.newKey} onClose={() => setDraft(null)} />
        {token ? <div className="space-y-4 px-5 pb-5"><p className="text-sm">{s.keyOnce}</p><CopyBox text={token} /><div className="flex justify-end"><button type="button" className="btn btn-primary" onClick={() => setDraft(null)}>{s.done}</button></div></div>
          : <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); try { const made = await api<{ token: string }>("POST", "/me/keys", { ...draft, days: draft.days || null, workspaceId: id }); setToken(made.token); void refresh(); } catch (error) { toast({ text: errorText(s, error), tone: "error" }); } }}>
            <Field label={s.keyName}><input autoFocus required maxLength={120} className="input w-full" placeholder="Claude" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
            <fieldset className="space-y-1">{(["read", "write"] as const).map((scope) => <label key={scope} className="flex min-h-9 items-center gap-2.5"><input type="radio" name="scope" className="radio radio-sm" checked={draft.scope === scope} onChange={() => setDraft({ ...draft, scope })} />{scope === "read" ? s.scopeRead : s.scopeWrite}</label>)}</fieldset>
            <label className="flex min-h-9 items-center gap-2.5"><input type="checkbox" className="checkbox checkbox-sm" checked={draft.contacts} onChange={(event) => setDraft({ ...draft, contacts: event.target.checked })} />{s.keyContacts}</label>
            <Field label={s.keyDays}><Select className="w-full" value={draft.days} onChange={(event) => setDraft({ ...draft, days: Number(event.target.value) })}>{[30, 90, 365].map((days) => <option key={days} value={days}>{s.days(days)}</option>)}<option value={0}>{s.noExpiry}</option></Select></Field>
            <div className="flex justify-end"><button className="btn btn-primary">{s.create}</button></div></form>}</Dialog>}
      {revoking && <Confirm title={`${s.revoke}: ${revoking.name}`} text={s.revokeAsk} action={s.revoke} onClose={() => setRevoking(null)} onYes={async () => { await api("DELETE", `/me/keys/${revoking.id}`).catch((error) => toast({ text: errorText(s, error), tone: "error" })); void refresh(); }} />}
    </>
  );
}
