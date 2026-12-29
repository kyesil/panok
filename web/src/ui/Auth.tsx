import { useState, type ReactNode } from "react";
import type { Locale } from "../lib/describe";
import { api, ApiError } from "./api";
import { Field, Logo } from "./parts/base";
import { errorText, LocaleProvider, useS } from "./data";

type Props =
  | { view: "login"; signup: boolean } | { view: "forgot" } | { view: "reset"; token: string }
  | { view: "invite"; token: string; invite: { email: string; workspace: string; inviter: string | null; hasAccount: boolean } | null; signedInAs: string | null };

export default function Auth({ locale, ...props }: Props & { locale: Locale }) {
  return <LocaleProvider locale={locale}><div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10"><a href="/" className="mb-9 w-fit rounded-field"><Logo className="text-3xl" /></a>
    {props.view === "login" ? <Login signup={props.signup} /> : props.view === "forgot" ? <Forgot /> : props.view === "reset" ? <Reset token={props.token} /> : <Join {...props} locale={locale} />}</div></LocaleProvider>;
}

/** Only paths on this site: a link from outside must not be able to send someone elsewhere after signing in. */
const destination = () => { const next = new URLSearchParams(location.search).get("next") ?? ""; return /^\/(?![/\\])/.test(next) ? next : "/ui/"; };

function Form({ title, hint, action, onSubmit, children, after }: { title: string; hint?: ReactNode; action: string; onSubmit: () => Promise<void>; children: ReactNode; after?: ReactNode }) {
  const s = useS();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-[-.015em]">{title}</h1>
      {hint && <p className="mt-2 text-muted">{hint}</p>}
      <form className="mt-6 space-y-4" onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(""); try { await onSubmit(); } catch (failure) { setError(errorText(s, failure instanceof ApiError ? failure : new ApiError("server_error", 0, ""))); setBusy(false); } }}>
        {children}
        {error && <p role="alert" className="text-sm font-medium text-error">{error}</p>}
        <button className="btn btn-primary btn-lg w-full text-base" disabled={busy}>{busy && <span className="loading loading-spinner loading-sm" />}{action}</button>
      </form>
      {after && <div className="mt-6 text-sm text-muted">{after}</div>}
    </>
  );
}
const box = "input input-lg w-full text-base";
const link = "font-medium text-base-content underline underline-offset-4 hover:text-primary";

function Login({ signup }: { signup: boolean }) {
  const s = useS();
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  return (
    <Form key={String(creating)} title={creating ? s.signUpTitle : s.signInTitle} action={creating ? s.signUp : s.signIn} onSubmit={async () => { await api("POST", creating ? "/auth/signup" : "/auth/login", creating ? { email, password, name } : { email, password }); location.assign(destination()); }}
      after={signup ? <>{!creating && `${s.noAccount} `}<button type="button" className={link} onClick={() => setCreating(!creating)}>{creating ? s.backToSignIn : s.signUp}</button></> : s.inviteOnly}>
      {creating && <Field label={s.yourName}><input required maxLength={120} autoComplete="name" className={box} value={name} onChange={(event) => setName(event.target.value)} /></Field>}
      <Field label={s.email}><input type="email" required autoComplete="username" inputMode="email" className={box} value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <div><Field label={s.password}><input type="password" required minLength={creating ? 8 : undefined} autoComplete={creating ? "new-password" : "current-password"} className={box} value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        {!creating && <p className="mt-2 text-right text-sm"><a href="/forgot" className={link}>{s.forgot}</a></p>}</div>
    </Form>
  );
}

function Forgot() {
  const s = useS();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) return <div role="status"><h1 className="text-2xl font-semibold">{s.forgotTitle}</h1><p className="mt-2 text-muted">{s.forgotSent}</p><a href="/login" className={`${link} mt-6 inline-block`}>{s.backToSignIn}</a></div>;
  return <Form title={s.forgotTitle} hint={s.forgotHint} action={s.sendLink} onSubmit={async () => { await api("POST", "/auth/forgot", { email }); setSent(true); }} after={<a href="/login" className={link}>{s.backToSignIn}</a>}>
    <Field label={s.email}><input type="email" required autoComplete="username" className={box} value={email} onChange={(event) => setEmail(event.target.value)} /></Field></Form>;
}

function Reset({ token }: { token: string }) {
  const s = useS();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  if (done) return <div role="status"><h1 className="text-2xl font-semibold">{s.resetDone}</h1><a href="/login" className="btn btn-primary btn-lg mt-6 w-full text-base">{s.signIn}</a></div>;
  return <Form title={s.resetTitle} action={s.save} onSubmit={async () => { await api("POST", "/auth/reset", { token, password }); setDone(true); }} after={<a href="/forgot" className={link}>{s.forgot}</a>}>
    <Field label={s.newPassword} hint={s.passwordHint}><input type="password" required minLength={8} autoComplete="new-password" className={box} value={password} onChange={(event) => setPassword(event.target.value)} /></Field></Form>;
}

function Join({ token, invite, signedInAs, locale }: Extract<Props, { view: "invite" }> & { locale: Locale }) {
  const s = useS();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  if (!invite) return <div><h1 className="text-xl font-semibold">{s.errors.invite_invalid}</h1><a href="/login" className={`${link} mt-6 inline-block`}>{s.signIn}</a></div>;
  const join = async (account?: object) => { const { workspaceId } = await api<{ workspaceId: string }>("POST", `/invites/${token}`, { account }); location.assign(`/ui/w/${workspaceId}`); };
  const by = invite.inviter ? `${s.inviteBy(invite.inviter)} ` : "";
  if (invite.hasAccount) return signedInAs === invite.email
    ? <Form title={s.inviteTitle(invite.workspace)} hint={by} action={s.join} onSubmit={() => join()}>{null}</Form>
    : <div><h1 className="text-2xl font-semibold">{s.inviteTitle(invite.workspace)}</h1><p className="mt-2 text-muted">{by}{s.inviteExisting(invite.email)}</p><a href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="btn btn-primary btn-lg mt-6 w-full text-base">{s.signIn}</a></div>;
  return (
    <Form title={s.inviteTitle(invite.workspace)} hint={<>{by}{s.inviteAs(invite.email)}</>} action={s.join} onSubmit={() => join({ name, password, locale })}>
      <input type="email" hidden readOnly autoComplete="username" value={invite.email} />
      <Field label={s.yourName}><input required maxLength={120} autoComplete="name" className={box} value={name} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label={s.password} hint={s.passwordHint}><input type="password" required minLength={8} autoComplete="new-password" className={box} value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
    </Form>
  );
}
