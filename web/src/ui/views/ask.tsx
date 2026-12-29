import { RotateCcw, SendHorizontal } from "lucide";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { api, ApiError } from "../api";
import { errorText, usePath, useS, useWs } from "../data";
import { Dialog, DialogHead, Empty, Grow, Icon, IconButton, Select } from "../parts/base";
import { Markdown } from "../parts/markdown";

type Turn = { role: "user" | "assistant"; content: string };
/** Kept while the tab is open, so closing the window to look at a card does not lose the answer. One conversation per scope: what was said about one board stays with it. */
const kept = new Map<string, Turn[]>();

export function AskDialog({ boardId, onClose }: { boardId?: string; onClose: () => void }) {
  const s = useS();
  const path = usePath();
  const { ws, id, canManage } = useWs();
  const [scope, setScope] = useState(boardId ?? "");
  const key = `${id}:${scope}`;
  const [turns, setTurns] = useState<Turn[]>(() => kept.get(key) ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns, busy]);
  const ask = async (question: string) => {
    const next: Turn[] = [...turns, { role: "user", content: question }];
    setTurns(next); setText(""); setError(""); setBusy(true);
    try {
      const { answer } = await api<{ answer: string }>("POST", `/w/${id}/ai/ask`, { boardId: scope || undefined, turns: next.slice(-19) });
      const all: Turn[] = [...next, { role: "assistant", content: answer }];
      kept.set(key, all); setTurns(all);
    } catch (failure) { setTurns(turns); setText(question); setError(failure instanceof ApiError && failure.code === "ai_failed" && failure.message !== "ai_failed" ? `${errorText(s, failure)} (${failure.message})` : errorText(s, failure)); }
    setBusy(false);
  };
  return (
    <Dialog label={s.askPanok} onClose={onClose} size="max-w-2xl" sheet>
      <div className="flex max-h-[calc(100dvh-4rem)] min-h-[28rem] flex-col max-md:h-dvh max-md:max-h-none max-md:pb-[env(safe-area-inset-bottom)]">
        <DialogHead title={s.askPanok} onClose={onClose} />
        {!ws.ai ? <Empty title={s.aiNeedsSetup} hint={canManage ? undefined : s.onlyAdmin}>{canManage && <Link href={path("/settings/ai")} className="btn btn-primary" onClick={onClose}>{s.aiSetup}</Link>}</Empty> : <>
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-3" aria-live="polite">
            {!turns.length && <div className="pt-4"><p className="max-w-prose text-sm text-muted">{s.askIntro}</p><ul className="mt-4 space-y-1">{s.askExamples.map((example) => <li key={example}><button type="button" className="rounded-field px-2.5 py-2 text-left text-sm font-medium text-primary hover:bg-base-200 max-md:py-3" onClick={() => void ask(example)}>{example}</button></li>)}</ul></div>}
            {turns.map((turn, index) => turn.role === "user" ? <p key={index} className="ml-auto w-fit max-w-[85%] rounded-box bg-base-200 px-3.5 py-2 text-sm whitespace-pre-wrap">{turn.content}</p>
              : <div key={index} className="flex gap-3" onClick={(event) => { if ((event.target as HTMLElement).closest("a[href*='/ui/']")) onClose(); }}><img src="/mark.png" alt="Panok" className="size-7 shrink-0" /><Markdown text={turn.content} className="min-w-0 max-w-[68ch] text-sm" /></div>)}
            {busy && <p className="flex items-center gap-3 text-sm text-muted"><img src="/mark.png" alt="" className="size-7" />{s.thinking}<span className="loading loading-dots loading-xs" /></p>}
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            <div ref={end} />
          </div>
          <form className="border-t border-line p-4" onSubmit={(event) => { event.preventDefault(); if (text.trim() && !busy) void ask(text.trim()); }}>
            <div className="mb-2 flex items-center gap-2"><Select className="max-w-60" aria-label={s.boards} value={scope} disabled={busy} onChange={(event) => { setScope(event.target.value); setTurns(kept.get(`${id}:${event.target.value}`) ?? []); setError(""); }}><option value="">{s.askWhole}</option>{ws.boards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}</Select>{turns.length > 0 && <IconButton of={RotateCcw} label={s.newChat} onClick={() => { kept.delete(key); setTurns([]); setError(""); }} />}</div>
            <div className="relative"><Grow autoFocus maxLength={4000} value={text} placeholder={s.askPlaceholder} aria-label={s.askPlaceholder} className="textarea min-h-11 rounded-box py-2.5 pr-12 max-md:text-base" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form!.requestSubmit(); } }} />
              <button className="btn btn-primary btn-square btn-sm absolute right-1.5 bottom-1.5" aria-label={s.send} disabled={!text.trim() || busy}><Icon of={SendHorizontal} size={16} /></button></div>
          </form>
        </>}
      </div>
    </Dialog>
  );
}
