import { useQuery } from "@tanstack/react-query";
import { CircleCheck, ExternalLink, LogOut } from "lucide";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { api, get } from "../api";
import { errorText, queryClient, usePath, useS } from "../data";
import { Dialog, Empty, Field, Icon, Rows, Select } from "../parts/base";
import { toast } from "../parts/toast";
import { Part } from "./settings";

type Plan = { open: boolean; returns: boolean; signedIn: boolean; email: string | null; model: string | null };
export const USAGE = "https://chatgpt.com/settings/usage";

/** Someone's own ChatGPT plan, for their own questions. */
export function ChatGptPlan() {
  const s = useS();
  const path = usePath();
  const [, navigate] = useLocation();
  const { data: plan, error, refetch } = useQuery({ queryKey: ["chatgpt"], queryFn: () => get<Plan>("/me/chatgpt") });
  const models = useQuery({ queryKey: ["chatgpt", "models"], queryFn: () => get<{ id: string; name: string }[]>("/me/chatgpt/models"), enabled: !!plan?.signedIn, staleTime: 600_000, retry: false });
  const [waiting, setWaiting] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["chatgpt"] }), queryClient.invalidateQueries({ queryKey: ["ws"] })]);
  const attempt = async (what: () => Promise<unknown>) => { setBusy(true); try { await what(); } catch (failure) { toast({ text: errorText(s, failure), tone: "error" }); } setBusy(false); await refresh(); };
  const finish = (where: string) => attempt(async () => { const { first } = await api<{ first: boolean }>("POST", "/me/chatgpt/finish", { address: where }); setWaiting(false); setAddress(""); if (first) setWelcome(true); else toast({ text: s.planConnected }); });
  // Back from OpenAI: what came along is used once and taken out of the address.
  const returned = useRef(false);
  useEffect(() => {
    if (returned.current || !new URLSearchParams(location.search).has("state")) return;
    returned.current = true;
    const where = location.search;
    navigate(path("/profile/chatgpt"), { replace: true });
    void finish(where);
  }, []);
  const start = () => attempt(async () => {
    // Opened before asking, or the browser would take it for an unwanted window.
    const tab = plan!.returns ? null : window.open("", "_blank");
    try {
      const { url } = await api<{ url: string }>("POST", "/me/chatgpt/start");
      if (plan!.returns) { location.assign(url); return; }
      if (tab) { tab.opener = null; tab.location.replace(url); } else location.assign(url);
      setWaiting(true);
    } catch (failure) { tab?.close(); throw failure; }
  });
  if (!plan) return error ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : <Rows count={2} />;
  if (!plan.open) return <Part title={s.myPlan}><p className="max-w-prose text-sm text-muted">{s.planClosed}</p></Part>;
  return (
    <Part title={s.myPlan} hint={s.planHint}>
      {plan.signedIn ? <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="flex items-center gap-2 text-sm font-medium text-success"><Icon of={CircleCheck} size={18} />{s.planSignedIn(plan.email ?? "ChatGPT")}</p>
          <button type="button" className="btn btn-sm max-md:btn-md" disabled={busy} onClick={() => attempt(async () => { const { confirmed } = await api<{ confirmed: boolean }>("DELETE", "/me/chatgpt"); if (!confirmed) toast({ text: s.planUnconfirmed, tone: "error" }); })}><Icon of={LogOut} size={16} />{s.signOut}</button></div>
        <Field label={s.model} hint={models.error ? errorText(s, models.error) : undefined}><Select className="w-full" disabled={!models.data} value={plan.model ?? ""} onChange={(event) => { const model = event.target.value; void attempt(() => api("PATCH", "/me/chatgpt", { model })); }}>
          {!models.data?.some((item) => item.id === plan.model) && <option value={plan.model ?? ""}>{plan.model ?? "–"}</option>}{models.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
        <a className="link inline-flex items-center gap-1 text-sm" href={USAGE} target="_blank" rel="noreferrer">{s.planUsage}<Icon of={ExternalLink} size={14} /></a>
      </div> : <div className="space-y-5">
        <button type="button" className="btn btn-neutral" disabled={busy} onClick={start}>{s.planConnect}</button>
        {waiting && <form className="space-y-3 rounded-box bg-base-200 p-4" onSubmit={(event) => { event.preventDefault(); void finish(address); }}>
          <p className="text-sm">{s.planPaste}</p>
          <Field label={s.planAddress}><input autoFocus required maxLength={8000} autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:1455/auth/callback?code=…" className="input w-full" value={address} onChange={(event) => setAddress(event.target.value)} /></Field>
          <div className="flex justify-end"><button className="btn btn-primary" disabled={busy || !address.trim()}>{s.planFinish}</button></div>
        </form>}
      </div>}
      {welcome && <Dialog label={s.planWelcome} onClose={() => setWelcome(false)}><div className="p-5"><h2 className="text-lg font-semibold">{s.planWelcome}</h2><p className="mt-2 text-muted">{s.planWelcomeText}</p><div className="mt-5 flex items-center justify-end gap-3"><a className="btn btn-ghost" href={USAGE} target="_blank" rel="noreferrer">{s.planUsage}</a><button type="button" autoFocus className="btn btn-primary" onClick={() => setWelcome(false)}>{s.gotIt}</button></div></div></Dialog>}
    </Part>
  );
}
