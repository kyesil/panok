import { ArrowRight } from "lucide";
import { useState, useSyncExternalStore } from "react";
import type { Card } from "../api";
import { useCardActions, useS, useSend, useWs } from "../data";
import { Dialog, DialogHead, Field, Grow, Icon, KeepOpen, Select } from "../parts/base";
import { StageDisc } from "../parts/card";

type Asked = { card: Card; /** Chosen in the menu: what is left is the comment and the go-ahead. */ columnId?: string };
let asked: Asked | null = null;
const listeners = new Set<() => void>();
const set = (value: Asked | null) => { asked = value; listeners.forEach((listener) => listener()); };

/** Asks where a card goes and what there is to say about it. One dialog for the whole app: a list that refreshes meanwhile does not take the words away. */
export const askStatus = (card: Card, columnId?: string) => set({ card, columnId });

export function StatusHost() {
  const now = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => asked, () => asked);
  return now && <StatusDialog key={now.card.id} {...now} onClose={() => set(null)} />;
}

function StatusDialog({ card, columnId, onClose }: Asked & { onClose: () => void }) {
  const s = useS();
  const { ws, board, column } = useWs();
  const { setColumn } = useCardActions();
  const send = useSend();
  const [boardId, setBoardId] = useState(card.boardId);
  const [chosen, setChosen] = useState(columnId ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // The id stays the same, so trying again never says it twice.
  const [noteId] = useState(() => crypto.randomUUID());
  const save = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    // The words go first: when they cannot be kept, the card stays where it is and the text stays here.
    if (note.trim() && !(await send("POST", `/cards/${card.id}/comments`, { id: noteId, body: note.trim() }))) return setBusy(false);
    onClose();
    void setColumn(card, chosen);
  };
  return (
    <Dialog label={s.changeStatus} onClose={onClose}>
      <DialogHead title={s.changeStatus} onClose={onClose} />
      <KeepOpen dirty={!!note.trim() && !busy} />
      <form className="space-y-4 px-5 pb-5" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <p className="line-clamp-2 text-sm text-muted">{card.title}</p>
        {columnId ? <p className="flex min-w-0 items-center gap-2 rounded-field bg-base-200 px-3 py-2.5 text-sm">
          <StageDisc card={card} /><span className="min-w-0 truncate text-muted">{column(card.columnId)?.name}</span><Icon of={ArrowRight} size={16} className="shrink-0 text-muted" />
          <StageDisc card={{ boardId, columnId }} /><strong className="min-w-0 truncate font-semibold">{column(columnId)?.name}</strong></p> : <>
        {ws.boards.length > 1 && <Field label={s.board}><Select className="w-full" value={boardId} onChange={(event) => { setBoardId(event.target.value); setChosen(""); }}>{ws.boards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>}
        <div role="radiogroup" aria-label={s.status} data-hue={board(boardId)?.color} className="grid grid-cols-2 gap-2">
          {board(boardId)?.columns.map((item) => {
            const here = item.id === card.columnId;
            return <button key={item.id} type="button" role="radio" aria-checked={chosen === item.id} disabled={here} onClick={() => setChosen(item.id)}
              className={`flex min-h-11 min-w-0 items-center gap-2 rounded-field border px-3 py-1.5 text-left text-sm font-medium disabled:text-muted ${chosen === item.id ? "border-primary bg-primary/10 outline-1 outline-primary" : here ? "border-dashed border-line" : "border-line hover:bg-base-200"}`}>
              <StageDisc card={{ boardId, columnId: item.id }} />
              <span className="min-w-0"><span className="block truncate">{item.name}</span>{here && <span className="block text-xs font-normal">{s.nowHere}</span>}</span>
            </button>;
          })}
        </div></>}
        <Field label={<>{s.statusNote} <span className="font-normal text-muted">({s.optional})</span></>}><Grow autoFocus maxLength={10_000} value={note} placeholder={s.statusNoteHint} onChange={(event) => setNote(event.target.value)} className="input h-auto min-h-20 py-2 leading-snug whitespace-pre-wrap"
          onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); } }} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-primary" disabled={!chosen || busy}>{column(chosen)?.kind === "done" ? s.complete : s.change}</button></div>
      </form>
    </Dialog>
  );
}
