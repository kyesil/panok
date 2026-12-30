import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, SendHorizontal, Trash2 } from "lucide";
import { useEffect, useRef, useState } from "react";
import { Link, Redirect, useLocation, useSearchParams } from "wouter";
import type { getTalk, listTalks } from "../../server/services/talks";
import { api, ApiError, get } from "../api";
import { errorText, queryClient, useLocale, useMe, useOpenCard, usePath, useS, useSend, useSetPrefs, useWs } from "../data";
import { Bone, Confirm, Empty, Grow, Icon, IconButton, Rows, Select } from "../parts/base";
import { ago, fullDate } from "../parts/dates";
import { Markdown } from "../parts/markdown";
import { USAGE } from "./chatgpt";
import { Head } from "./head";

type Talk = Awaited<ReturnType<typeof getTalk>>;
type Talks = { talks: Awaited<ReturnType<typeof listTalks>> };
/** Questions this tab is waiting for. The request belongs to no screen: whoever leaves finds the answer in the list. */
const running = new Set<string>();
/** A question half written waits for whoever comes back. */
const typed = new Map<string, string>();

async function ask(ws: string, id: string, question: string, options: { boardId?: string; provider?: string }) {
  const key = ["talk", ws, id], list = ["talks", ws];
  running.add(id);
  await queryClient.cancelQueries({ queryKey: key });
  queryClient.setQueryData<Talk>(key, (old) => {
    const before = old?.turns.at(-1)?.role === "user" ? old.turns.slice(0, -1) : old?.turns ?? [];
    return { id, title: old?.title ?? question, boardId: old?.boardId ?? options.boardId ?? null, updatedAt: new Date(), waiting: true, failed: null, turns: [...before, { role: "user", content: question }] };
  });
  try {
    const { answer } = await api<{ answer: string }>("POST", `/w/${ws}/ai/ask`, { talk: id, question, ...options });
    queryClient.setQueryData<Talk>(key, (old) => old && { ...old, waiting: false, turns: [...old.turns, { role: "assistant", content: answer }] });
  } catch (error) {
    const known = error instanceof ApiError;
    queryClient.setQueryData<Talk>(key, (old) => old && { ...old, waiting: false, failed: { code: known ? error.code : "offline", message: known && error.message !== error.code ? error.message : null } });
  }
  running.delete(id);
  void queryClient.invalidateQueries({ queryKey: list });
}

/** Who answers: one's own plan, or one of the server's connections. Remembered for this workspace. */
function useAnswerer() {
  const s = useS();
  const { ws, id } = useWs();
  const { user } = useMe();
  const setPrefs = useSetPrefs();
  const all = [
    ...(ws.ai?.plan ? [{ id: "chatgpt", text: `${s.myPlan}${ws.ai.plan.model ? ` · ${ws.ai.plan.model}` : ""}` }] : []),
    ...(ws.ai?.choices.length ? ws.ai.choices.map((item) => ({ id: item.id, text: `${item.name} · ${item.model}` })) : ws.ai && ws.ai.provider !== "chatgpt" ? [{ id: "usual", text: ws.ai.model }] : []),
  ];
  const wanted = user.prefs[`ask:${id}`];
  const provider = (all.find((item) => item.id === wanted) ?? all.find((item) => item.id === "chatgpt") ?? all.find((item) => item.id === ws.ai?.active) ?? all[0])?.id;
  return { all, provider, choose: (value: string) => void setPrefs({ [`ask:${id}`]: value }) };
}

/** Where a question is written, at the foot of the list and of a conversation. */
function Composer({ place, busy, answerer, onAsk, children }: { place: string; busy?: boolean; answerer: ReturnType<typeof useAnswerer>; onAsk: (question: string) => void; children?: React.ReactNode }) {
  const s = useS();
  const [text, setText] = useState(typed.get(place) ?? "");
  const change = (value: string) => { typed.set(place, value); setText(value); };
  const wide = typeof matchMedia !== "undefined" && matchMedia("(min-width: 48rem)").matches;
  return (
    <form className="sticky bottom-0 z-10 border-t border-line bg-base-200 px-2.5 py-3 max-md:bottom-[calc(3.75rem+env(safe-area-inset-bottom))] md:px-6" onSubmit={(event) => { event.preventDefault(); const question = text.trim(); if (question && !busy) { change(""); onAsk(question); } }}>
      <div className="mx-auto max-w-3xl">
        {(children || answerer.all.length > 1) && <div className="mb-2 flex flex-wrap items-center gap-2">{children}{answerer.all.length > 1 && <Select className="max-w-72 min-w-0" aria-label={s.provider} value={answerer.provider} disabled={busy} onChange={(event) => answerer.choose(event.target.value)}>{answerer.all.map((item) => <option key={item.id} value={item.id}>{item.text}</option>)}</Select>}</div>}
        <div className="relative"><Grow autoFocus={wide} maxLength={4000} value={text} placeholder={s.askPlaceholder} aria-label={s.askPlaceholder} className="textarea min-h-11 rounded-box py-2.5 pr-12 max-md:text-base" onChange={(event) => change(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && wide) { event.preventDefault(); event.currentTarget.form!.requestSubmit(); } }} />
          <button className="btn btn-primary btn-square btn-sm absolute right-1.5 bottom-1.5" aria-label={s.send} disabled={!text.trim() || busy}><Icon of={SendHorizontal} size={16} /></button></div>
        {answerer.provider === "chatgpt" && <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted">{s.planInUse}<a className="underline underline-offset-4" href={USAGE} target="_blank" rel="noreferrer">{s.planUsage}</a></p>}
      </div>
    </form>
  );
}

/** What was asked lately, with the next question below it. A conversation opens over the list and leads back to it. */
export function AskView({ talk }: { talk?: string }) {
  const s = useS();
  const path = usePath();
  const { ws, canManage } = useWs();
  if (!ws.ai) return <><Head title={s.askPanok} action={null} /><Empty title={s.aiNeedsSetup} hint={canManage ? undefined : s.onlyAdmin}>{canManage && <Link href={path("/settings/ai")} className="btn btn-primary">{s.aiSetup}</Link>}</Empty></>;
  return talk ? <Conversation key={talk} id={talk} /> : <Recent />;
}

function Recent() {
  const s = useS();
  const locale = useLocale();
  const path = usePath();
  const { ws, id, board } = useWs();
  const send = useSend();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [params] = useSearchParams();
  const answerer = useAnswerer();
  const [scope, setScope] = useState(board(params.get("board") ?? "")?.id ?? "");
  const [removing, setRemoving] = useState<Talks["talks"][number] | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ["talks", id], queryFn: () => get<Talks>(`/w/${id}/ai/talks`), refetchInterval: (query) => (query.state.data?.talks.some((item) => item.waiting) ? 3000 : false) });
  const begin = (question: string) => { const talk = crypto.randomUUID(); void ask(id, talk, question, { boardId: scope || undefined, provider: answerer.provider }); navigate(path(`/ask/${talk}`)); };
  return (
    <div className="flex min-h-full flex-col">
      <Head title={s.askPanok} action={null} />
      <div className="mx-auto w-full max-w-3xl flex-1 px-2.5 pb-4 md:px-6">
        {data?.talks.length === 0 && <p className="mb-3 max-w-prose text-sm text-muted">{s.askIntro}</p>}
        <ul className="-mx-2.5 mb-3 flex gap-1.5 overflow-x-auto overscroll-x-contain px-2.5 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">{s.askExamples.map((example) => <li key={example} className="shrink-0"><button type="button" className="flex h-8 items-center rounded-field bg-base-100 px-2.5 text-sm outline-1 outline-line hover:bg-base-content/[.05] max-md:h-10" onClick={() => begin(example)}>{example}</button></li>)}</ul>
        {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows count={5} />
          : data.talks.length > 0 && <><h2 className="mb-2 text-sm font-semibold">{s.askedBefore}</h2>
            <ul className="divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{data.talks.map((item) => {
              const where = item.boardId ? board(item.boardId) : null;
              return <li key={item.id} className="group flex items-center gap-1 pr-1.5 hover:bg-base-content/[.03]">
                <Link href={path(`/ask/${item.id}`)} className="flex min-w-0 flex-1 items-center gap-2 py-2.5 pl-3.5 focus-visible:-outline-offset-2">
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-medium break-words">{item.title}</span>
                    <span className={`block truncate text-xs ${item.failed ? "text-error" : "text-muted"}`}>{item.waiting ? `${s.thinking}…` : item.failed ? s.noAnswer : item.glimpse}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">{where && <><span data-hue={where.color} className="tint-dot size-2 shrink-0 rounded-[3px]" /><span className="truncate">{where.name} ·</span></>}<time dateTime={String(item.updatedAt)} title={fullDate(locale, String(item.updatedAt))}>{ago(locale, String(item.updatedAt))}</time></span></span>
                  {item.waiting ? <span className="loading loading-dots loading-xs text-muted" /> : <Icon of={ChevronRight} size={16} className="text-muted" />}</Link>
                <IconButton of={Trash2} size={16} label={`${s.delete}: ${item.title}`} onClick={() => setRemoving(item)} className="md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100" />
              </li>;
            })}</ul></>}
      </div>
      <Composer place={`${id}:`} answerer={answerer} onAsk={begin}>
        <Select className="max-w-60" aria-label={s.boards} value={scope} onChange={(event) => setScope(event.target.value)}><option value="">{s.askWhole}</option>{ws.boards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      </Composer>
      {removing && <Confirm title={s.deleteTalk} text={s.deleteTalkAsk(removing.title)} action={s.delete} onClose={() => setRemoving(null)} onYes={async () => { if (await send("DELETE", `/ai/talks/${removing.id}`)) { client.removeQueries({ queryKey: ["talk", id, removing.id] }); await client.invalidateQueries({ queryKey: ["talks", id] }); } }} />}
    </div>
  );
}

function Conversation({ id: talk }: { id: string }) {
  const s = useS();
  const path = usePath();
  const { id, board } = useWs();
  const card = useOpenCard();
  const answerer = useAnswerer();
  const { data, error } = useQuery({
    queryKey: ["talk", id, talk], queryFn: () => get<Talk>(`/w/${id}/ai/talks/${talk}`), enabled: () => !running.has(talk),
    // Asked in another tab or on the phone, or before this page was loaded again.
    refetchInterval: (query) => (query.state.data?.waiting && !running.has(talk) ? 2500 : false), retry: false,
  });
  const end = useRef<HTMLDivElement>(null);
  const count = data?.turns.length ?? 0;
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: "end" }); }, [count, data?.waiting]);
  if (error && !data) return error instanceof ApiError && error.status === 404 ? <Redirect to={path("/ask")} replace /> : <><Head title={s.askPanok} action={null} /><Empty title={errorText(s, error)} /></>;
  const again = (question: string) => void ask(id, talk, question, { provider: answerer.provider });
  const where = data?.boardId ? board(data.boardId) : null;
  return (
    <div className="flex min-h-full flex-col">
      <Head title={data?.title ?? s.askPanok} action={null} before={<Link href={path("/ask")} aria-label={s.askedBefore} title={s.askedBefore} className="btn btn-ghost btn-square btn-sm max-md:btn-md -ml-2 text-muted"><Icon of={ArrowLeft} /></Link>}>
        {where && <p className="flex items-center gap-1.5 text-xs text-muted"><span data-hue={where.color} className="tint-dot size-2 rounded-[3px]" />{where.name}</p>}
      </Head>
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-2.5 py-2 md:px-6" aria-live="polite" onClickCapture={(event) => {
        // A job in an answer opens over the conversation.
        const link = (event.target as HTMLElement).closest("a"), found = link?.href.match(/\/c\/([0-9a-f-]{36})$/);
        if (found && !event.ctrlKey && !event.metaKey && link!.pathname.startsWith(`/ui/w/${id}/`)) { event.preventDefault(); event.stopPropagation(); card.open(found[1]!); }
      }}>
        {!data && <><Bone className="ml-auto h-10 w-1/2" /><Bone className="h-24" /></>}
        {data?.turns.map((turn, index) => turn.role === "user" ? <p key={index} className="ml-auto w-fit max-w-[85%] rounded-box bg-base-100 px-3.5 py-2 text-sm break-words whitespace-pre-wrap shadow-card">{turn.content}</p>
          : <div key={index} className="flex gap-3"><img src="/mark.png" alt="Panok" className="size-7 shrink-0" /><Markdown text={turn.content} className="min-w-0 max-w-[68ch] text-sm" /></div>)}
        {data?.waiting && <p className="flex items-center gap-3 text-sm text-muted"><img src="/mark.png" alt="" className="size-7" />{s.thinking}<span className="loading loading-dots loading-xs" /></p>}
        {data?.failed && <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-error"><span>{errorText(s, new ApiError(data.failed.code, 0, data.failed.code))}{data.failed.message && ` (${data.failed.message})`}{data.failed.code === "plan_limit" && <> <a className="font-medium underline underline-offset-4" href={USAGE} target="_blank" rel="noreferrer">{s.planUsage}</a></>}</span>
          <button type="button" className="btn btn-sm max-md:btn-md" onClick={() => again(data.turns.at(-1)!.content)}>{s.retry}</button></div>}
        <div ref={end} className="h-1 scroll-mb-32" />
      </div>
      <Composer place={`${id}:${talk}`} busy={!data || data.waiting} answerer={answerer} onAsk={again} />
    </div>
  );
}
