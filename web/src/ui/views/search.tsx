import { Building2, Search } from "lucide";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useCards, useOpenCard, usePath, useS, useWs } from "../data";
import { Dialog, Icon } from "../parts/base";
import { ColumnChip, LastState } from "../parts/card";
import { fold } from "../parts/dates";

/** The last search, so the next result is one key away after looking at the first. */
let last = "";

export function SearchDialog({ onClose }: { onClose: () => void }) {
  const s = useS();
  const { ws } = useWs();
  const path = usePath();
  const { open } = useOpenCard();
  const [, navigate] = useLocation();
  const [text, setText] = useState(last);
  const [query, setQuery] = useState(last);
  const [index, setIndex] = useState(0);
  useEffect(() => { const timer = setTimeout(() => setQuery(text), 160); return () => clearTimeout(timer); }, [text]);
  const { data } = useCards({ q: query, status: "all", sort: "activity", limit: 12 });
  const words = fold(text.trim());
  // Closed first and opened after, so the search window does not take the card's place in the history.
  const then = (run: () => void) => { last = text; onClose(); setTimeout(run, 0); };
  const results = useMemo(() => [
    ...(words ? ws.boards.filter((board) => fold(board.name).includes(words)).map((board) => ({ key: board.id, run: () => navigate(path(`/b/${board.id}`)), view: <><span data-hue={board.color} className="tint-dot size-4 rounded-[5px]" /><span className="truncate font-medium">{board.name}</span></> })) : []),
    ...(words ? ws.organizations.filter((item) => fold(item.name).includes(words)).slice(0, 4).map((item) => ({ key: item.id, run: () => navigate(path(`/organizations/${item.id}`)), view: <><Icon of={Building2} size={16} className="text-muted" /><span className="truncate font-medium">{item.name}</span></> })) : []),
    ...(data?.cards ?? []).map((card) => ({ key: card.id, run: () => open(card.id), view: <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate font-medium">{card.title}</span><span className="tabular text-xs text-muted">#{card.number}</span></span><span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted"><ColumnChip card={card} /><LastState card={card} /></span></span> })),
  ], [words, ws, data]);
  useEffect(() => setIndex(0), [text]);
  return (
    <Dialog label={s.search} onClose={onClose} size="max-w-xl md:mt-[10vh]">
      <label className="flex items-center gap-3 border-b border-line px-4"><Icon of={Search} className="text-muted" />
        <input autoFocus onFocus={(event) => event.target.select()} type="search" role="combobox" aria-expanded aria-controls="found" aria-activedescendant={results[index] ? `found-${results[index].key}` : undefined} className="h-13 flex-1 bg-transparent text-base outline-none" placeholder={s.search} aria-label={s.search} value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setIndex((old) => Math.max(0, Math.min(results.length - 1, old + (event.key === "ArrowDown" ? 1 : -1)))); }
            if (event.key === "Enter" && results[index]) { event.preventDefault(); then(results[index].run); }
          }} /></label>
      <ul id="found" role="listbox" className="max-h-[min(60vh,30rem)] min-h-24 overflow-y-auto p-1.5">
        {results.map((item, at) => <li key={item.key} id={`found-${item.key}`} role="option" aria-selected={at === index} ref={(element) => { if (at === index) element?.scrollIntoView({ block: "nearest" }); }} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-field px-3 py-2 text-sm ${at === index ? "bg-base-200" : ""}`} onPointerMove={() => setIndex(at)} onClick={() => then(item.run)}>{item.view}</li>)}
        {data && !results.length && <li className="px-3 py-6 text-center text-sm text-muted">{s.noMatch}</li>}
      </ul>
    </Dialog>
  );
}
