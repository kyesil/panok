import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, CircleCheck, Eye, EyeOff, ExternalLink, List, LogOut, Plug, Plus, Radar, Trash2 } from "lucide";
import { useEffect, useId, useState } from "react";
import { PRESETS, presetOf, type Preset, type PresetGroup } from "../../lib/ai-presets";
import { api, ApiError, type ServerAi } from "../api";
import { errorText, queryClient, useLocale, useS } from "../data";
import { Confirm, Dialog, DialogHead, Icon, IconButton, KeepOpen, MenuItem, MenuLine, MenuTitle, Popover } from "../parts/base";
import { Options } from "../parts/pickers";
import { toast } from "../parts/toast";
import type { useRun } from "./admin";
import { ADMIN } from "./admin-words";
import { CopyBox } from "./settings";

type Profile = ServerAi["profiles"][number];
type Form = { name: string; preset: string; baseUrl: string; model: string; contextTokens: string; enabled: boolean };
/** Not saved yet. */
type Draft = { key: string; form: Form };
type Found = { preset: string; baseUrl: string | null; models: string[] };
const formOf = (profile: Profile): Form => ({ name: profile.name, preset: profile.preset, baseUrl: profile.baseUrl ?? "", model: profile.model, contextTokens: profile.contextTokens ? String(profile.contextTokens) : "", enabled: profile.enabled });

const nameOf = (preset: Preset, locale: "tr" | "en") => preset.title?.[locale] ?? preset.name;
const BADGE = "max-w-full truncate rounded-selector bg-base-content/[.07] px-2 py-0.5 text-xs font-medium";
const Experimental = () => <span className="rounded-selector bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">{ADMIN[useLocale()].experimental}</span>;

/** The provider's own words are what helps whoever is setting it up. */
const why = (s: ReturnType<typeof useS>, error: unknown) => (error instanceof ApiError && error.message !== error.code && ["ai_failed", "invalid"].includes(error.code) ? `${errorText(s, error)} (${error.message})` : errorText(s, error));

export function Providers({ active, profiles, run }: ServerAi & { run: ReturnType<typeof useRun> }) {
  const locale = useLocale();
  const a = ADMIN[locale];
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [scanning, setScanning] = useState(false);
  const add = (preset: string, more: Partial<Form> = {}) => {
    const { model, ...of } = presetOf(preset)!, name = nameOf({ model, ...of }, locale);
    const taken = [...profiles.map((item) => item.name), ...drafts.map((item) => item.form.name)];
    let free = name;
    for (let n = 2; taken.includes(free); n++) free = `${name} ${n}`;
    setDrafts([...drafts, { key: crypto.randomUUID(), form: { name: free, preset, baseUrl: "", model, contextTokens: "", enabled: true, ...more } }]);
  };
  const group = (key: PresetGroup, title: string, add: (id: string) => void) => <><MenuTitle>{title}</MenuTitle>{PRESETS.filter((preset) => preset.group === key).map((preset) => <MenuItem key={preset.id} hint={preset.experimental && <Experimental />} onClick={() => add(preset.id)}>{nameOf(preset, locale)}</MenuItem>)}</>;
  return (
    <section>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className="text-lg font-semibold">{a.aiProfiles}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm max-md:btn-md" onClick={() => setScanning(true)}><Icon of={Radar} size={16} />{a.scan}</button>
          <Popover align="end" width={280} label={a.addProvider} button={(props) => <button type="button" className="btn btn-primary btn-sm max-md:btn-md" {...props}><Icon of={Plus} size={16} />{a.addProvider}</button>}>
            {(close) => { const choose = (id: string) => { close(); add(id); }; return <>
              {group("cloud", a.groupCloud, choose)}<MenuLine />{group("local", a.groupLocal, choose)}<MenuLine />{group("custom", a.groupCustom, choose)}
            </>; }}
          </Popover>
        </div>
      </header>
      <div role="radiogroup" aria-label={a.aiProfiles} className="space-y-2.5">
        {profiles.map((profile) => <Row key={profile.id} profile={profile} start={formOf(profile)} active={active === profile.id} run={run} />)}
        {drafts.map((draft) => <Row key={draft.key} start={draft.form} active={false} run={run} onGone={() => setDrafts((list) => list.filter((item) => item.key !== draft.key))} />)}
        <label className={`flex items-center gap-3 rounded-box border px-3.5 py-3 ${active ? "border-line" : "border-primary"}`}><input type="radio" name="provider" className="radio radio-sm" checked={active === null} onChange={() => void run("PATCH", "/ai", { active: null })} /><span className="font-medium">{a.aiNone}</span></label>
      </div>
      {scanning && <Scan onClose={() => setScanning(false)} onAdd={(found) => { add(found.preset, { baseUrl: found.baseUrl ?? "", model: found.models[0] ?? "" }); setScanning(false); }} />}
    </section>
  );
}

function Row({ profile, start, active, run, onGone }: { profile?: Profile; start: Form; active: boolean; run: ReturnType<typeof useRun>; /** A draft that was saved or thrown away. */ onGone?: () => void }) {
  const s = useS();
  const locale = useLocale();
  const a = ADMIN[locale];
  const id = useId();
  const preset = presetOf(start.preset);
  const [open, setOpen] = useState(!profile);
  const [form, setForm] = useState(start);
  const [apiKey, setApiKey] = useState("");
  const [seen, setSeen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const set = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); test.reset(); };
  const dirty = !!apiKey || (Object.keys(start) as (keyof Form)[]).some((key) => form[key] !== start[key]);
  const target = { preset: form.preset, baseUrl: form.baseUrl.trim() || null, contextTokens: Number(form.contextTokens) || null, ...(apiKey ? { apiKey } : {}) };
  const ready = !!form.model.trim() && !!(preset?.keyless || apiKey || profile?.keyHint) && !!(preset?.url || form.baseUrl.trim());
  const test = useMutation({ mutationFn: () => api<{ tools: boolean; ms: number }>("POST", "/admin/ai/test", { ...target, id: profile?.id, model: form.model.trim() }) });
  const save = useMutation({ mutationFn: async () => {
    const done = await run(profile ? "PATCH" : "POST", profile ? `/ai/profiles/${profile.id}` : "/ai/profiles", { ...target, name: form.name.trim(), model: form.model.trim(), enabled: form.enabled });
    if (done) { toast({ text: s.saved }); setApiKey(""); onGone?.(); }
  } });
  return (
    <div className={`rounded-box border bg-base-100 ${active ? "border-primary" : "border-line"}`}>
      <KeepOpen dirty={dirty || !profile} />
      <div className="flex items-center gap-3 py-2 pr-2 pl-3.5">
        <input type="radio" name="provider" aria-label={`${a.useThis}: ${start.name}`} title={a.useThis} className="radio radio-sm disabled:opacity-40" disabled={!profile?.enabled} checked={active} onChange={() => void run("PATCH", "/ai", { active: profile!.id })} />
        <button type="button" aria-expanded={open} aria-controls={id} className="flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-left" onClick={() => setOpen(!open)}>
          <span className={`font-semibold ${form.enabled ? "" : "text-muted"}`}>{form.name || preset?.name}</span>
          {preset && nameOf(preset, locale) !== form.name && <span className={BADGE}>{nameOf(preset, locale)}</span>}{preset?.experimental && <Experimental />}{form.model && <span className={BADGE}>{form.model}</span>}
          {!profile ? <span className="text-xs text-warning">{a.notSavedYet}</span> : !profile.enabled && <span className="text-xs text-muted">{a.isOff}</span>}
          <Icon of={ChevronDown} size={18} className={`ml-auto text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
        </button>
        <IconButton of={Trash2} label={`${a.removeProfile}: ${start.name}`} className="text-error" onClick={() => (profile ? setRemoving(true) : onGone?.())} />
      </div>
      {open && <form id={id} className="border-t border-line p-3.5" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
        <div className="grid items-start gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Labelled id={`${id}n`} label={s.name}><input id={`${id}n`} required maxLength={120} className="input w-full" value={form.name} onChange={(event) => set({ name: event.target.value })} /></Labelled>
          {preset?.kind === "codex" ? <SignIn profile={profile} form={form} run={run} onDone={(model) => { setForm({ ...form, model }); onGone?.(); }} /> : <><Labelled id={`${id}u`} label={a.baseUrl}><input id={`${id}u`} required={!preset?.url} maxLength={500} inputMode="url" autoComplete="off" spellCheck={false} className="input w-full" placeholder={preset?.url || preset?.example} value={form.baseUrl} onChange={(event) => set({ baseUrl: event.target.value })} /></Labelled>
          <Labelled id={`${id}k`} label={`${s.apiKey}${preset?.keyless ? ` ${a.optional}` : ""}`} hint={preset?.docs && <a className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={preset.docs} target="_blank" rel="noreferrer">{preset.keyless ? a.docs : a.keyDocs}<Icon of={ExternalLink} size={12} /></a>}>
            <span className="flex gap-1.5"><input id={`${id}k`} type={seen ? "text" : "password"} autoComplete="off" spellCheck={false} maxLength={500} required={!preset?.keyless && !profile?.keyHint} className="input min-w-0 flex-1" placeholder={profile?.keyHint ? `•••••••• ${profile.keyHint}` : ""} value={apiKey} onChange={(event) => { setApiKey(event.target.value); test.reset(); }} />
              <IconButton of={seen ? EyeOff : Eye} label={seen ? a.hideKey : a.showKey} disabled={!apiKey} onClick={() => setSeen(!seen)} /></span></Labelled></>}
          <Labelled id={`${id}m`} label={a.defaultModel}>
            <span className="flex gap-1.5"><input id={`${id}m`} required maxLength={200} autoComplete="off" spellCheck={false} className="input min-w-0 flex-1" value={form.model} onChange={(event) => set({ model: event.target.value })} />
              <Popover align="end" width={320} label={s.loadModels} button={(props) => <IconButton of={List} label={s.loadModels} {...props} />}>{(close) => <Models load={() => api<string[]>("POST", "/admin/ai/models", { ...target, id: profile?.id })} chosen={form.model} onChoose={(model) => { set({ model }); close(); }} />}</Popover></span></Labelled>
          <Labelled id={`${id}c`} label={a.context}><input id={`${id}c`} type="number" min={2000} max={10_000_000} step={1} className="input w-full" placeholder={a.automatic} value={form.contextTokens} onChange={(event) => set({ contextTokens: event.target.value })} /></Labelled>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:pt-6.5">
            <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="checkbox checkbox-sm" checked={form.enabled} onChange={(event) => set({ enabled: event.target.checked })} />{a.isOn}</label>
            <button type="button" className="btn btn-sm max-md:btn-md" disabled={!ready || test.isPending} onClick={() => test.mutate()}><Icon of={Plug} size={16} />{test.isPending ? a.testing : a.test}</button>
          </div>
        </div>
        <div role="status" className="text-sm">
          {test.data && (test.data.tools ? <p className="mt-3 flex items-center gap-1.5 text-success"><Icon of={CircleCheck} size={16} />{a.testOk((test.data.ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }))}</p> : <p className="mt-3 text-warning">{a.testNoTools}</p>)}
          {test.error && <p className="mt-3 text-error [overflow-wrap:anywhere]">{why(s, test.error)}</p>}
        </div>
        <div className="mt-4 flex justify-end"><button className="btn btn-primary btn-sm max-md:btn-md" disabled={save.isPending || !ready || !form.name.trim() || (!dirty && !!profile)}>{s.save}</button></div>
      </form>}
      {removing && <Confirm title={`${a.removeProfile}: ${start.name}`} text={a.removeProfileAsk(start.name)} action={a.removeProfile} onClose={() => setRemoving(false)} onYes={() => run("DELETE", `/ai/profiles/${profile!.id}`)} />}
    </div>
  );
}

/** In place of a key: a code from OpenAI, typed there by whoever has the subscription. */
function SignIn({ profile, form, run, onDone }: { profile?: Profile; form: Form; run: ReturnType<typeof useRun>; onDone: (model: string) => void }) {
  const s = useS();
  const a = ADMIN[useLocale()];
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState<{ code: string; url: string; interval: number; login: string }>();
  const { data, error } = useQuery({
    queryKey: ["ai-signin", login?.code], enabled: !!login, gcTime: 0,
    queryFn: () => api<{ done: false } | { done: true; model: string }>("POST", "/admin/ai/signin/poll", { login: login!.login, id: profile?.id, name: form.name.trim() || "ChatGPT", model: form.model.trim() || "auto" }),
    // The code is typed in another tab, so this one keeps asking from behind.
    refetchInterval: (query) => (!login || query.state.error || query.state.data?.done ? false : login.interval * 1000), refetchIntervalInBackground: true,
  });
  useEffect(() => {
    if (!data?.done) return;
    setLogin(undefined);
    toast({ text: a.signedIn });
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    onDone(data.model);
  }, [data]);
  const act = async (what: () => Promise<unknown>) => { setBusy(true); await what(); setBusy(false); };
  return (
    <div className="min-w-0"><p className="mb-1.5 text-sm font-medium">{a.chatgptAccount}</p>
      {profile?.keyHint ? <>
        <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { const ended = await run<{ confirmed: boolean }>("DELETE", `/ai/profiles/${profile.id}/signin`); if (ended && !ended.confirmed) toast({ text: s.planUnconfirmed, tone: "error" }); })}><Icon of={LogOut} size={16} />{s.signOut}</button>
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-success"><Icon of={CircleCheck} size={14} /><span className="truncate">{profile.keyHint}</span></p>
      </> : login && !error ? <div className="space-y-2"><CopyBox text={login.code} />
        <div className="flex flex-wrap items-center gap-3"><a className="btn btn-primary btn-sm max-md:btn-md" href={login.url} target="_blank" rel="noreferrer">{a.enterCode}<Icon of={ExternalLink} size={14} /></a><span role="status" className="flex items-center gap-2 text-xs text-muted"><span className="loading loading-spinner loading-xs" />{a.waitingCode}</span></div>
      </div> : <>
        <button type="button" className="btn" disabled={busy} onClick={() => act(async () => setLogin(await run("POST", "/ai/signin")))}>{a.signInChatgpt}</button>
        {error && <p role="alert" className="mt-1.5 text-xs text-error [overflow-wrap:anywhere]">{why(s, error)}</p>}
      </>}
    </div>
  );
}

/** Tied by id, because these hold buttons as well: a label around them would pass its click on. */
function Labelled({ id, label, hint, children }: { id: string; label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return <div className="min-w-0"><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>{children}{hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}</div>;
}

function Models({ load, chosen, onChoose }: { load: () => Promise<string[]>; chosen: string; onChoose: (model: string) => void }) {
  const s = useS();
  // Asked anew each time it opens, and never kept: the address or the key may be another one by then.
  const { data, error } = useQuery({ queryKey: ["ai-models", useId()], queryFn: load, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  if (!data && !error) return <p className="flex items-center gap-2 px-2.5 py-3 text-muted"><span className="loading loading-spinner loading-xs" />{s.loadModels}</p>;
  if (!data) return <p role="alert" className="px-2.5 py-3 text-error [overflow-wrap:anywhere]">{why(s, error)}</p>;
  return <Options title={s.model} chosen={[chosen]} options={data.map((model) => ({ id: model, text: model }))} onToggle={onChoose} />;
}

function Scan({ onClose, onAdd }: { onClose: () => void; onAdd: (found: Found) => void }) {
  const s = useS();
  const a = ADMIN[useLocale()];
  const { data: found, error } = useQuery({ queryKey: ["ai-scan"], queryFn: () => api<Found[]>("POST", "/admin/ai/scan"), gcTime: 0, retry: false, refetchOnWindowFocus: false });
  return (
    <Dialog label={a.scan} onClose={onClose}><DialogHead title={a.scan} onClose={onClose} />
      <div className="px-5 pb-5">
        <div role="status">
          {error ? <p className="text-sm text-error">{errorText(s, error)}</p>
            : !found ? <p className="flex items-center gap-2 text-sm"><span className="loading loading-spinner loading-sm" />{a.scanning}</p>
            : !found.length ? <p className="text-sm">{a.scanNone}</p>
            : <ul className="divide-y divide-line">{found.map((item) => <li key={item.baseUrl ?? item.preset} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><span className="block font-medium">{presetOf(item.preset)!.name}</span><span className="block truncate text-sm text-muted">{item.baseUrl ?? presetOf(item.preset)!.url} · {a.nModels(item.models.length)}</span></span><button type="button" className="btn btn-sm max-md:btn-md" onClick={() => onAdd(item)}>{s.add}</button></li>)}</ul>}
        </div></div></Dialog>
  );
}
