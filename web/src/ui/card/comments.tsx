import { SendHorizontal, Sparkles } from "lucide";
import { useEffect, useMemo, useRef, useState } from "react";
import { describeActivity } from "../../lib/describe";
import type { CardDetail } from "../api";
import { useLocale, useMe, useS, useSend, useWs } from "../data";
import { Avatar, Confirm, Grow, Icon, MenuItem, useUnsaved } from "../parts/base";
import { ago, fold, fullDate } from "../parts/dates";
import { ReportDialog, type Reported } from "../parts/safety";
import { Markdown } from "../parts/markdown";

const TOKEN = /@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)/g;
type Named = { id: string; name: string };

/** Shows "@Ayşe Yılmaz" while writing and stores who was meant, so two people with one name are never mixed up. */
function Composer({ start = "", onSend, onCancel, autoFocus }: { start?: string; onSend: (body: string) => Promise<unknown>; onCancel?: () => void; autoFocus?: boolean }) {
  const s = useS();
  const { ws } = useWs();
  const { user } = useMe();
  const [chosen, setChosen] = useState<Named[]>(() => [...start.matchAll(TOKEN)].map(([, name, id]) => ({ id, name })));
  const [text, setText] = useState(() => start.replace(TOKEN, "@$1"));
  const [asking, setAsking] = useState<{ from: number; word: string } | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  useUnsaved(!!text.trim() && text !== start.replace(TOKEN, "@$1"));
  const box = useRef<HTMLTextAreaElement>(null);
  // Two colleagues with one name are told apart by their address, here and in the text itself.
  const people = useMemo<Named[]>(() => [...ws.members.filter((member) => member.id !== user.id).map(({ id, name, email }) => ({ id, name: ws.members.some((other) => other.id !== id && other.name === name) ? `${name} (${email.split("@")[0]})` : name })), { id: "panok", name: "Panok" }], [ws.members, user.id]);
  const matches = asking ? people.filter((person) => fold(person.name).split(" ").some((part) => part.startsWith(fold(asking.word))) || fold(person.name).startsWith(fold(asking.word))).slice(0, 6) : [];

  const look = (value: string, caret: number) => {
    const match = value.slice(0, caret).match(/(?:^|\s)@([\p{L}\p{N}]*(?: [\p{L}\p{N}]*)?)$/u);
    setAsking(match ? { from: caret - match[1].length, word: match[1] } : null);
    setIndex(0);
  };
  const pick = (person: Named) => {
    if (!asking) return;
    const after = text.slice(asking.from + asking.word.length);
    const next = `${text.slice(0, asking.from)}${person.name} ${after.trimStart()}`;
    const caret = asking.from + person.name.length + 1;
    setText(next); setAsking(null);
    setChosen((old) => [...old.filter((item) => item.name !== person.name), person]);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(caret, caret); });
  };
  const send = async () => {
    if (!text.trim() || busy) return;
    // Longest names first: "@Ali Can" must not be read as "@Ali".
    const body = [...chosen].sort((a, b) => b.name.length - a.name.length).reduce((value, person) => value.replaceAll(new RegExp(`@${person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}\\]])`, "gu"), `@[${person.name}](${person.id})`), text.trim());
    setBusy(true);
    if (await onSend(body)) { setText(""); setChosen([]); }
    setBusy(false);
  };
  return (
    <div className="relative">
      <Grow inputRef={box} value={text} autoFocus={autoFocus} placeholder={s.writeComment} aria-label={s.writeComment} maxLength={9000}
        className="textarea min-h-11 rounded-box py-2.5 pr-12 text-sm max-md:text-base" aria-expanded={matches.length > 0} aria-controls="mentions" role="combobox" aria-autocomplete="list"
        onChange={(event) => { setText(event.target.value); look(event.target.value, event.target.selectionStart); }} onBlur={() => setTimeout(() => setAsking(null), 150)}
        onKeyDown={(event) => {
          if (matches.length) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setIndex((index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length); return; }
            if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); pick(matches[index]); return; }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAsking(null); return; }
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void send(); }
          if (event.key === "Escape" && onCancel) { event.preventDefault(); event.stopPropagation(); onCancel(); }
        }} />
      <button type="button" className="btn btn-primary btn-square btn-sm absolute right-1.5 bottom-1.5" aria-label={s.send} title={`${s.send} (Ctrl Enter)`} disabled={!text.trim() || busy} onClick={() => void send()}>{busy ? <span className="loading loading-spinner loading-xs" /> : <Icon of={SendHorizontal} size={16} />}</button>
      {matches.length > 0 && <div id="mentions" role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 rounded-box bg-base-100 p-1.5 shadow-float outline-1 outline-line">
        {matches.map((person, at) => <MenuItem key={person.id} role="option" aria-selected={at === index} active={at === index} onPointerDown={(event) => { event.preventDefault(); pick(person); }} icon={person.id === "panok" ? <img src="/mark.png" alt="" className="size-6" /> : <Avatar {...person} />}>{person.name}</MenuItem>)}
      </div>}
    </div>
  );
}

export function Discussion({ card, waiting, onAsked }: { card: CardDetail; waiting: boolean; onAsked: () => void }) {
  const s = useS();
  const locale = useLocale();
  const { user } = useMe();
  const { canManage } = useWs();
  const send = useSend();
  const [tab, setTab] = useState<"comments" | "history">("comments");
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Reported | null>(null);
  const time = (value: string) => <time dateTime={value} title={fullDate(locale, value)} className="text-xs text-muted">{ago(locale, value)}</time>;
  return (
    <section id="discussion" aria-label={s.comments} className="scroll-mt-16">
      <div role="tablist" className="mb-3 flex gap-4 border-b border-line">
        {(["comments", "history"] as const).map((key) => <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)} className={`-mb-px border-b-2 pb-2 text-sm font-medium max-md:py-2.5 ${tab === key ? "border-primary" : "border-transparent text-muted hover:text-base-content"}`}>{s[key]}{key === "comments" && card.comments.length > 0 && <span className="tabular ml-1.5 text-muted">{card.comments.length}</span>}</button>)}
      </div>
      {tab === "comments" ? <>
        <Composer onSend={async (body) => { const made = await send<{ asksAssistant: boolean }>("POST", `/cards/${card.id}/comments`, { body }); if (made?.asksAssistant) onAsked(); return made; }} />
        <ul className="mt-4 space-y-4">
          {waiting && <li className="flex items-center gap-2.5 text-sm text-muted"><img src="/mark.png" alt="" className="size-7" />{s.assistantThinking}<span className="loading loading-dots loading-xs" /></li>}
          {card.comments.map((comment) => (
            <li key={comment.id} className="flex gap-2.5">
              {comment.isAi ? <img src="/mark.png" alt="" className="size-7 shrink-0" /> : <Avatar id={comment.authorId ?? "x"} name={comment.author ?? "?"} size={28} />}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2"><span className="text-sm font-semibold">{comment.isAi ? "Panok" : comment.author ?? "?"}</span>{comment.isAi && <Icon of={Sparkles} size={12} className="self-center text-muted" />}{time(comment.createdAt)}{comment.editedAt && <span className="text-xs text-muted">({s.edited})</span>}</p>
                {editing === comment.id
                  ? <div className="mt-1.5"><Composer autoFocus start={comment.body} onCancel={() => setEditing(null)} onSend={async (body) => { const ok = await send("PATCH", `/cards/${card.id}/comments/${comment.id}`, { body }); if (ok) setEditing(null); return ok; }} /></div>
                  : <Markdown text={comment.body} className="mt-0.5 text-sm" />}
                {editing !== comment.id && <p className="mt-1 flex gap-3 text-xs text-muted">
                  {comment.authorId === user.id && <button type="button" className="underline-offset-2 hover:underline max-md:py-2" onClick={() => setEditing(comment.id)}>{s.edit}</button>}
                  {(comment.authorId === user.id || canManage) && <button type="button" className="underline-offset-2 hover:underline max-md:py-2" onClick={() => setRemoving(comment.id)}>{s.delete}</button>}
                  {comment.authorId !== user.id && <button type="button" className="underline-offset-2 hover:underline max-md:py-2" onClick={() => setReporting({ kind: "comment", targetId: comment.id, person: comment.isAi || !comment.authorId ? null : { id: comment.authorId, name: comment.author ?? "?" } })}>{s.report}</button>}
                </p>}
              </div>
            </li>
          ))}
        </ul>
        {reporting && <ReportDialog {...reporting} onClose={() => setReporting(null)} />}
        {removing && <Confirm title={s.delete} text={locale === "tr" ? "Yorum herkes için silinir." : "The comment is deleted for everyone."} action={s.delete} onClose={() => setRemoving(null)} onYes={() => send("DELETE", `/cards/${card.id}/comments/${removing}`)} />}
      </> : <ul className="space-y-3">
        {card.activity.map((item) => <li key={item.id} className="flex gap-2.5 text-sm">
          {item.actorId ? <Avatar id={item.actorId} name={item.actor ?? "?"} size={24} /> : <img src="/mark.png" alt="" className="size-6" />}
          <p className="min-w-0 flex-1 break-words"><span className="font-medium">{item.actor ?? "Panok"}</span>{item.via === "api" && <span className="text-muted"> (API)</span>} {item.type === "comment.added" ? <span className="text-muted">“{describeActivity(locale, item.type, item.data)}”</span> : describeActivity(locale, item.type, item.data)} {time(item.createdAt)}</p>
        </li>)}
      </ul>}
    </section>
  );
}
