import { monitorForElements, dropTargetForElements } from "@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/utils/combine";
import { Archive, ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowRightLeft, ArrowUp, ArrowUpToLine, Ban, Check, ChevronDown, CircleDot, Columns3, Ellipsis, LayoutGrid, List, Pencil, Plus, Settings2, Trash2 } from "lucide";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Board, Card, Column } from "../api";
import { errorText, useCardActions, useCards, useMe, useOpenCard, usePath, useS, useSend, useSetPrefs, useWs } from "../data";
import { Dialog, DialogHead, Empty, Field, Grow, Icon, IconButton, MenuItem, MenuLine, MenuTitle, Popover, Rows, Segmented, Select, Swatches } from "../parts/base";
import { BoardCard, CardRow, CardRows } from "../parts/card";
import { FilterBar, useFilter } from "../parts/filter";
import { ColumnOptions } from "../parts/pickers";
import { dropBefore, useSortable } from "../parts/sortable";
import { toast } from "../parts/toast";
import { Unsaved } from "../parts/unsaved";
import { Head, useShell } from "./head";

const SORTS = ["position", "activity", "moved", "due", "created", "title"];

export function BoardView({ id }: { id: string }) {
  const s = useS();
  const { id: workspace, board } = useWs();
  const { user } = useMe();
  const setPrefs = useSetPrefs();
  const { filter, active, clear } = useFilter();
  const here = board(id);
  const view = user.prefs[`view:${id}`] === "list" ? "list" : "board";
  const { data, error } = useCards({ ...filter, boardIds: [id], status: "all", /* On the board the order is the one people made by hand. */ sort: view === "list" ? filter.sort ?? "position" : "position", limit: 1000 }, !!here);
  const [settings, setSettings] = useState(false);
  const known = !!here && !here.archivedAt;
  // Where the boards tab opens next time, here and on the phone.
  useEffect(() => { if (known && user.prefs[`board:${workspace}`] !== id) void setPrefs({ [`board:${workspace}`]: id }); }, [id, known]);
  if (!here) return <><Head title={s.board} /><Empty title={s.errors.not_found} /></>;
  const cards = data?.cards ?? [];
  return (
    <div data-hue={here.color} className="tint-ground flex min-h-0 flex-1 flex-col">
      <Head title={<BoardSwitcher board={here} />}
        before={<span className="tint-dot size-3 shrink-0 rounded-[4px]" />}
        tools={<><IconButton of={Settings2} label={s.boardSettings} onClick={() => setSettings(true)} />
          <Segmented label={s.viewAs} value={view} onChange={(value) => void setPrefs({ [`view:${id}`]: value })} options={[{ value: "board", label: s.board, icon: Columns3 }, { value: "list", label: s.list, icon: List }]} /></>}>
        <FilterBar sorts={view === "list" ? SORTS : []} defaultSort="position" count={data?.cards.length} />
      </Head>
      {error ? <Empty title={errorText(s, error)} /> : view === "board" ? <Kanban board={here} cards={cards} loading={!data} />
        : <div className="flex-1 space-y-5 overflow-y-auto px-2.5 pb-10 md:px-6">{!data ? <Rows /> : !cards.length ? <Empty title={active ? s.noMatch : s.emptyBoard} hint={active ? undefined : s.emptyBoardHint}>{active && <button type="button" className="btn" onClick={clear}>{s.clearAll}</button>}</Empty>
          : filter.sort ? <CardRows>{cards.map((card) => <CardRow key={card.id} card={card} board={false} />)}</CardRows>
          : here.columns.map((column) => { const list = cards.filter((card) => card.columnId === column.id); return !!list.length && <section key={column.id}><h2 className="mb-2 flex items-center gap-2 px-1 font-semibold"><KindMark kind={column.kind} />{column.name}<span className="tabular text-sm font-normal text-muted">{list.length}</span></h2><CardRows>{list.map((card) => <CardRow key={card.id} card={card} chip={false} />)}</CardRows></section>; })}</div>}
      {settings && <BoardSettings board={here} onClose={() => setSettings(false)} />}
    </div>
  );
}

/** The board's name opens the other boards. */
function BoardSwitcher({ board }: { board: Board }) {
  const s = useS();
  const { ws } = useWs();
  const path = usePath();
  const { newBoard } = useShell();
  const [, navigate] = useLocation();
  return (
    <Popover label={s.boards} width={260} button={(props) => <button type="button" className="-mx-1.5 flex min-h-9 max-w-[calc(100%+.75rem)] items-center gap-1 rounded-field px-1.5 hover:bg-base-content/[.06] max-md:min-h-11" {...props}><span className="min-w-0 truncate">{board.name}</span><Icon of={ChevronDown} size={18} className="shrink-0 text-muted" /></button>}>
      {(close) => <>{ws.boards.map((item) => <MenuItem key={item.id} active={item.id === board.id} icon={<span data-hue={item.color} className="tint-dot size-3 shrink-0 rounded-[4px]" />} hint={item.id === board.id ? <Icon of={Check} size={16} /> : undefined} onClick={() => { close(); navigate(path(`/b/${item.id}`)); }}>{item.name}</MenuItem>)}
        <MenuLine /><MenuItem icon={<Icon of={LayoutGrid} />} onClick={() => { close(); navigate(path("/boards")); }}>{s.allBoards}</MenuItem><MenuItem icon={<Icon of={Plus} />} onClick={() => { close(); newBoard(); }}>{s.newBoard}</MenuItem></>}
    </Popover>
  );
}

const KindMark = ({ kind }: { kind: Column["kind"] }) => (kind === "normal" ? null : <Icon of={kind === "done" ? Check : Ban} size={16} className={kind === "done" ? "text-success" : "text-muted"} />);

function Kanban({ board, cards, loading }: { board: Board; cards: Card[]; loading: boolean }) {
  const s = useS();
  const { move } = useCardActions();
  const send = useSend();
  const scroller = useRef<HTMLDivElement>(null);
  const byColumn = useMemo(() => {
    const map = new Map<string, Card[]>(board.columns.map((column) => [column.id, []]));
    for (const card of cards) map.get(card.columnId)?.push(card);
    return map;
  }, [board.columns, cards]);
  const latest = useRef({ byColumn, cards, columns: board.columns });
  latest.current = { byColumn, cards, columns: board.columns };

  useEffect(() => combine(
    monitorForElements({
      canMonitor: ({ source }) => source.data.type === "card" || source.data.type === "column",
      onDrop: (drop) => {
        const { byColumn, cards, columns } = latest.current;
        const id = drop.source.data.id as string;
        if (drop.source.data.type === "column") {
          const beforeId = dropBefore(drop, "column", columns.map((column) => column.id));
          if (beforeId !== undefined && beforeId !== id) void send("PATCH", `/boards/${board.id}/columns/${id}`, { beforeId });
          return;
        }
        const card = cards.find((item) => item.id === id);
        const target = drop.location.current.dropTargets.find((item) => item.data.type === "cards")?.data.column as string | undefined;
        if (!card || !target) return;
        const beforeId = dropBefore(drop, "card", (byColumn.get(target) ?? []).map((item) => item.id));
        if (beforeId !== id) void move(card, target, beforeId ?? null);
      },
    }),
    autoScrollForElements({ element: scroller.current! }),
  ), [board.id, move, send]);

  return (
    <div ref={scroller} className="flex min-h-0 flex-1 snap-x snap-proximity scroll-px-2.5 items-start gap-2 overflow-x-auto px-2.5 pb-4 max-md:snap-mandatory max-md:pb-2 md:snap-none md:px-6">
      {board.columns.map((column, index) => <ColumnView key={column.id} board={board} column={column} index={index} cards={byColumn.get(column.id) ?? []} loading={loading} />)}
      <AddColumn boardId={board.id} key={board.columns.length} label={s.addColumn} />
    </div>
  );
}

function ColumnView({ board, column, index, cards, loading }: { board: Board; column: Column; index: number; cards: Card[]; loading: boolean }) {
  const s = useS();
  const { active } = useFilter();
  const grip = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const [limit, setLimit] = useState(40);
  const [adding, setAdding] = useState<"top" | "bottom" | null>(null);
  const { ref, edge, dragging } = useSortable<HTMLElement>({ type: "column", id: column.id, axis: "x", handle: grip });
  useEffect(() => combine(
    dropTargetForElements({
      element: ref.current!, canDrop: ({ source }) => source.data.type === "card", getData: () => ({ type: "cards", column: column.id }),
      onDragEnter: () => setOver(true), onDragLeave: () => setOver(false), onDrop: () => setOver(false),
    }),
    autoScrollForElements({ element: list.current!, canScroll: ({ source }) => source.data.type === "card" }),
  ), [column.id]);
  return (
    <section ref={ref} aria-label={column.name} className={`relative flex max-h-full w-73 shrink-0 snap-start flex-col rounded-[.75rem] bg-base-200/75 transition-colors duration-150 dark:bg-base-200/70 max-md:w-[min(85vw,20rem)] ${over ? "bg-base-200 outline-2 -outline-offset-2 outline-primary/45 dark:bg-base-200" : ""} ${dragging ? "opacity-40" : ""}`}>
      {edge && <span className={`drop-line inset-y-1 w-0.5 ${edge === "left" ? "-left-[5px]" : "-right-[5px]"}`} />}
      <header ref={grip} className="flex cursor-grab items-center gap-2 px-3 pt-2 pb-1">
        <KindMark kind={column.kind} />
        <h2 className="min-w-0 truncate text-sm font-semibold">{column.name}</h2><span className="tabular text-xs text-muted">{cards.length || ""}</span>
        <span className="flex-1" />
        <ColumnMenu board={board} column={column} index={index} />
      </header>
      <div ref={list} className="min-h-2 flex-1 overflow-y-auto overscroll-contain px-2 [scrollbar-width:thin]">
        {loading ? <div className="pb-1"><Rows count={3 - (index % 3)} /></div> : cards.length ? <ul className="space-y-2 pb-1">{cards.slice(0, limit).map((card, at) => <Draggable key={card.id} card={card} list={cards} at={at} />)}</ul> : !adding && active && <p className="px-1 py-2 text-xs text-muted">{s.emptyColumn}</p>}
        {cards.length > limit && <button type="button" className="btn btn-ghost btn-sm mb-1 w-full" onClick={() => setLimit(limit + 60)}>{s.showMore} ({cards.length - limit})</button>}
        {adding && <QuickAdd columnId={column.id} onClose={() => setAdding(null)} onAdded={() => requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight }))} />}
      </div>
      {!adding && <button type="button" className="m-1.5 flex h-9 items-center gap-2 rounded-field px-2.5 text-sm text-muted hover:bg-base-content/[.07] hover:text-base-content max-md:h-11" onClick={() => { setLimit(1000); setAdding("bottom"); }}><Icon of={Plus} size={16} />{s.addCard}</button>}
      {adding && <div className="h-1.5" />}
    </section>
  );
}

function Draggable({ card, list, at }: { card: Card; list: Card[]; at: number }) {
  const s = useS();
  const { open } = useOpenCard();
  const { move } = useCardActions();
  const { ref, edge, dragging } = useSortable<HTMLLIElement>({ type: "card", id: card.id });
  return (
    <li ref={ref} className={`group relative ${dragging ? "opacity-40" : ""}`}>
      {edge && <span className={`drop-line inset-x-0 h-0.5 ${edge === "top" ? "-top-[5px]" : "-bottom-[5px]"}`} />}
      <div className="relative rounded-box bg-base-100 p-3 shadow-card transition-shadow duration-150 hover:shadow-[0_3px_10px_-2px_oklch(.2_.02_155/.2)] has-[.card-open:focus-visible]:outline-2 has-[.card-open:focus-visible]:outline-primary">
        <button type="button" className="card-open absolute inset-0 rounded-box outline-none" aria-label={card.title} onClick={() => open(card.id)} />
        <div className="pointer-events-none relative [@media(hover:none)]:pr-9 [&_a]:pointer-events-auto [&_button]:pointer-events-auto"><BoardCard card={card} /></div>
        <span className="absolute top-1.5 right-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:top-0.5 [@media(hover:none)]:right-0.5 [@media(hover:none)]:opacity-100">
          <Popover align="end" label={s.moveTo} button={(props) => <button type="button" className="btn btn-square btn-xs bg-base-100 text-muted hover:text-base-content [@media(hover:none)]:size-11" aria-label={`${s.move}: ${card.title}`} title={s.move} {...props}><Icon of={ArrowRightLeft} size={14} /></button>}>
            {(close) => <>
              {list.length > 1 && <><MenuTitle>{s.reorder}</MenuTitle><div className="grid grid-cols-2 gap-x-1">
                {([[s.toTop, ArrowUpToLine, list[0]?.id, at > 0], [s.moveUp, ArrowUp, list[at - 1]?.id, at > 0], [s.toBottom, ArrowDownToLine, null, at < list.length - 1], [s.moveDown, ArrowDown, list[at + 2]?.id ?? null, at < list.length - 1]] as const).map(([text, icon, beforeId, can]) =>
                  <MenuItem key={text} icon={<Icon of={icon} size={16} />} disabled={!can} onClick={() => { close(); void move(card, card.columnId, beforeId ?? null); }}>{text}</MenuItem>)}
              </div><MenuLine /></>}
              <ColumnOptions title={s.moveTo} boardId={card.boardId} columnId={card.columnId} onChoose={(columnId) => { close(); void move(card, columnId, null); }} />
            </>}
          </Popover>
        </span>
      </div>
    </li>
  );
}

function QuickAdd({ columnId, onClose, onAdded }: { columnId: string; onClose: () => void; onAdded: () => void }) {
  const s = useS();
  const send = useSend();
  const [title, setTitle] = useState("");
  const box = useRef<HTMLFormElement>(null);
  // In a full column the form would grow out of sight below; it stays in view with every line.
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, [title]);
  const [unsaved, setUnsaved] = useState<{ id: string; title: string }[]>([]);
  // A card keeps the id it was first sent with, so trying again never makes a second one.
  const save = async (card: { id: string; title: string }) => {
    setUnsaved((old) => old.filter((item) => item.id !== card.id));
    if (await send("POST", "/cards", { ...card, columnId })) setTimeout(onAdded, 250); else setUnsaved((old) => [...old, card]);
  };
  const add = () => {
    const text = title.trim();
    if (!text) return;
    // The field empties at once, so the next one can be typed while this one is on its way.
    setTitle("");
    void save({ id: crypto.randomUUID(), title: text });
  };
  return (
    <form ref={box} className="rounded-box bg-base-100 p-2 shadow-card" onSubmit={(event) => { event.preventDefault(); add(); }} onBlur={(event) => { if (!title.trim() && !unsaved.length && !event.currentTarget.contains(event.relatedTarget)) onClose(); }}>
      <Grow autoFocus maxLength={300} value={title} placeholder={s.cardTitle} aria-label={s.cardTitle} className="min-h-10 rounded-field bg-transparent px-1.5 py-1 text-sm outline-none max-md:text-base" onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); add(); } if (event.key === "Escape") onClose(); }} />
      {unsaved.map((card) => <Unsaved key={card.id} text={card.title} onRetry={() => void save(card)} onDiscard={() => setUnsaved((old) => old.filter((item) => item.id !== card.id))} />)}
      <div className="flex items-center gap-2 pt-1"><button className="btn btn-primary btn-sm max-md:btn-md">{s.add}</button><span className="text-xs text-muted max-md:hidden">{s.addCardHint}</span><button type="button" className="btn btn-ghost btn-md ml-auto md:hidden" onClick={onClose}>{s.done}</button></div>
    </form>
  );
}

function ColumnMenu({ board, column, index }: { board: Board; column: Column; index: number }) {
  const s = useS();
  const send = useSend();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(column.name);
  const [moveTo, setMoveTo] = useState("");
  const [count, setCount] = useState(0);
  const path = `/boards/${board.id}/columns/${column.id}`;
  const { data } = useCards({ boardIds: [board.id], status: "all", limit: 1000 }, dialog === "delete");
  useEffect(() => setCount(data?.cards.filter((card) => card.columnId === column.id).length ?? 0), [data, column.id]);
  const others = board.columns.filter((item) => item.id !== column.id);
  return (
    <>
      <Popover align="end" width={248} label={column.name} button={(props) => <IconButton of={Ellipsis} size={16} label={`${s.more}: ${column.name}`} {...props} />}>
        {(close) => <>
          <MenuItem icon={<Icon of={Pencil} />} onClick={() => { close(); setName(column.name); setDialog("rename"); }}>{s.renameColumn}</MenuItem>
          <MenuItem icon={<Icon of={ArrowLeft} />} disabled={!index} onClick={() => { close(); void send("PATCH", path, { beforeId: board.columns[index - 1].id }); }}>{s.moveLeft}</MenuItem>
          <MenuItem icon={<Icon of={ArrowRight} />} disabled={index === board.columns.length - 1} onClick={() => { close(); void send("PATCH", path, { beforeId: board.columns[index + 2]?.id ?? null }); }}>{s.moveRight}</MenuItem>
          <MenuLine /><MenuTitle>{s.kind}</MenuTitle>
          {([["normal", s.kindNormal, CircleDot], ["done", s.kindDone, Check], ["cancelled", s.kindCancelled, Ban]] as const).map(([kind, text, icon]) => <MenuItem key={kind} active={column.kind === kind} icon={<Icon of={icon} />} onClick={() => { close(); void send("PATCH", path, { kind }); }}>{text}</MenuItem>)}
          <MenuLine /><MenuItem tone="error" icon={<Icon of={Trash2} />} disabled={!others.length} onClick={() => { close(); setMoveTo(others[0]?.id ?? ""); setDialog("delete"); }}>{s.deleteColumn}</MenuItem>
        </>}
      </Popover>
      {dialog === "rename" && <Dialog label={s.renameColumn} onClose={() => setDialog(null)} size="max-w-sm"><DialogHead title={s.renameColumn} onClose={() => setDialog(null)} />
        <form className="px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await send("PATCH", path, { name })) setDialog(null); }}><input autoFocus required maxLength={120} className="input w-full" aria-label={s.columnName} value={name} onChange={(event) => setName(event.target.value)} /><div className="mt-4 flex justify-end"><button className="btn btn-primary">{s.save}</button></div></form></Dialog>}
      {dialog === "delete" && <Dialog label={s.deleteColumn} onClose={() => setDialog(null)} size="max-w-sm"><DialogHead title={`${s.deleteColumn}: ${column.name}`} onClose={() => setDialog(null)} />
        <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await send("DELETE", `${path}${count ? `?moveTo=${moveTo}` : ""}`)) setDialog(null); }}>
          {count > 0 && <><p className="text-sm text-muted">{s.columnNotEmpty(count)}</p><Select className="w-full" aria-label={s.moveTo} value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>{others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></>}
          <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>{s.cancel}</button><button className="btn btn-error" disabled={!data}>{s.delete}</button></div></form></Dialog>}
    </>
  );
}

function AddColumn({ boardId, label }: { boardId: string; label: string }) {
  const s = useS();
  const send = useSend();
  const [name, setName] = useState<string | null>(null);
  if (name === null) return <button type="button" className="flex h-11 w-60 shrink-0 snap-start items-center gap-2 rounded-[.75rem] bg-base-200/40 px-3 text-sm text-muted hover:bg-base-200/70 hover:text-base-content" onClick={() => setName("")}><Icon of={Plus} size={16} />{label}</button>;
  return (
    <form className="w-60 shrink-0 rounded-[.75rem] bg-base-200/80 p-2" onSubmit={async (event) => { event.preventDefault(); if (name.trim()) await send("POST", `/boards/${boardId}/columns`, { name }); }} onKeyDown={(event) => { if (event.key === "Escape") setName(null); }}>
      <input autoFocus required maxLength={120} className="input input-sm max-md:input-md w-full" placeholder={s.columnName} aria-label={s.columnName} value={name} onChange={(event) => setName(event.target.value)} />
      <div className="mt-2 flex gap-2"><button className="btn btn-primary btn-sm">{s.add}</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => setName(null)}>{s.cancel}</button></div>
    </form>
  );
}

function BoardSettings({ board, onClose }: { board: Board; onClose: () => void }) {
  const s = useS();
  const { canManage } = useWs();
  const send = useSend();
  const path = usePath();
  const { open } = useOpenCard();
  const [, navigate] = useLocation();
  const [name, setName] = useState(board.name);
  const { data: archived } = useCards({ boardIds: [board.id], status: "all", archived: true, limit: 50 });
  return (
    <Dialog label={s.boardSettings} onClose={onClose}>
      <DialogHead title={s.boardSettings} onClose={onClose} />
      <form className="space-y-5 px-5 pb-5" onSubmit={async (event) => { event.preventDefault(); if (await send("PATCH", `/boards/${board.id}`, { name })) onClose(); }}>
        <Field label={s.boardName}><input required maxLength={120} className="input w-full" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <div><p className="mb-2 text-sm font-medium">{s.color}</p><Swatches label={s.color} value={board.color} onChange={(color) => void send("PATCH", `/boards/${board.id}`, { color })} /></div>
        {!!archived?.cards.length && <details><summary className="py-1 text-sm font-medium">{s.archivedCards} ({archived.total})</summary><ul className="mt-1 max-h-48 overflow-y-auto">{archived.cards.map((card) => <li key={card.id}><MenuItem onClick={() => { onClose(); setTimeout(() => open(card.id), 0); }}>{card.title}</MenuItem></li>)}</ul></details>}
        <div className="flex items-center justify-between gap-2">
          {canManage ? <button type="button" className="btn btn-ghost -ml-3" onClick={async () => { if (await send("PATCH", `/boards/${board.id}`, { archived: true })) { onClose(); navigate(path()); toast({ text: `${s.archiveBoard}: ${board.name}`, action: { label: s.undo, run: () => send("PATCH", `/boards/${board.id}`, { archived: false }) } }); } }}><Icon of={Archive} size={16} />{s.archiveBoard}</button> : <span />}
          <button className="btn btn-primary">{s.save}</button>
        </div>
      </form>
    </Dialog>
  );
}
