import { Building2, History, Search, X } from "lucide";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { forgetSearches, foundBefore, rememberSearch, searchedWords, type Found } from "../parts/recent";
import type { Board, Card, Organization } from "../api";
import { useCards, useMe, useOpenCard, usePath, useS, useSetPrefs, useWs } from "../data";
import { Dialog, Icon, IconButton } from "../parts/base";
import { ColumnChip, LastState } from "../parts/card";
import { fold } from "../parts/dates";

type Result = Found & { group: string; run: () => void; view: ReactNode };

/** Cards come first. With nothing typed: the last searches, and what was opened from them. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const s = useS();
  const { id: workspace, ws, board } = useWs();
  const { user } = useMe();
  const setPrefs = useSetPrefs();
  const path = usePath();
  const { open } = useOpenCard();
  const [, navigate] = useLocation();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  useEffect(() => { const timer = setTimeout(() => setQuery(text), 160); return () => clearTimeout(timer); }, [text]);
  const typed = !!text.trim();
  const words = searchedWords(user.prefs, workspace);
  const before = foundBefore(user.prefs, workspace);
  const cardIds = before.filter((item) => item.kind === "card").map((item) => item.id);
  const { data } = useCards({ q: query, status: "all", sort: "activity", limit: 12 }, typed || !before.length);
  const { data: opened } = useCards({ ids: cardIds, status: "all", limit: 50 }, !typed && cardIds.length > 0);

  const results = useMemo(() => {
    const ofCard = (card: Card, group: string): Result => ({ kind: "card", id: card.id, group, run: () => open(card.id), view: <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate font-medium">{card.title}</span><span className="tabular text-xs text-muted">#{card.number}</span></span><span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted"><ColumnChip card={card} /><LastState card={card} /></span></span> });
    const ofBoard = (item: Board, group: string): Result => ({ kind: "board", id: item.id, group, run: () => navigate(path(`/b/${item.id}`)), view: <><span data-hue={item.color} className="tint-dot size-4 rounded-[5px]" /><span className="truncate font-medium">{item.name}</span></> });
    const ofPlace = (item: Organization, group: string): Result => ({ kind: "org", id: item.id, group, run: () => navigate(path(`/organizations/${item.id}`)), view: <><Icon of={Building2} size={16} className="text-muted" /><span className="truncate font-medium">{item.name}</span></> });
    if (typed) {
      const word = fold(text.trim());
      return [
        ...(data?.cards ?? []).map((card) => ofCard(card, s.cardsFound)),
        ...ws.boards.filter((item) => fold(item.name).includes(word)).map((item) => ofBoard(item, s.boards)),
        ...ws.organizations.filter((item) => fold(item.name).includes(word)).slice(0, 5).map((item) => ofPlace(item, s.organizations)),
      ];
    }
    if (!before.length) return (data?.cards ?? []).map((card) => ofCard(card, s.moving));
    // What has been deleted or archived since is left out.
    return before.flatMap((item) => {
      const card = item.kind === "card" && opened?.cards.find((one) => one.id === item.id), place = item.kind === "org" && ws.organizations.find((one) => one.id === item.id), here = item.kind === "board" && ws.boards.some((one) => one.id === item.id) && board(item.id);
      return card ? [ofCard(card, s.openedBefore)] : place ? [ofPlace(place, s.openedBefore)] : here ? [ofBoard(here, s.openedBefore)] : [];
    });
  }, [typed, text, ws, data, opened, user.prefs, s]);
  useEffect(() => setIndex(0), [text]);

  // Closed first and opened after, so the search window does not take the card's place in the history.
  const choose = (item: Result) => { void setPrefs(rememberSearch(user.prefs, workspace, text, { kind: item.kind, id: item.id })); onClose(); setTimeout(item.run, 0); };
  return (
    <Dialog label={s.search} onClose={onClose} size="max-w-xl md:mt-[10vh]">
      <label className="flex items-center gap-3 border-b border-line px-4"><Icon of={Search} className="text-muted" />
        <input autoFocus type="search" role="combobox" aria-expanded aria-controls="found" aria-activedescendant={results[index] ? `found-${results[index].id}` : undefined} className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none" placeholder={s.search} aria-label={s.search} maxLength={200} value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setIndex((old) => Math.max(0, Math.min(results.length - 1, old + (event.key === "ArrowDown" ? 1 : -1)))); }
            if (event.key === "Enter" && results[index]) { event.preventDefault(); choose(results[index]); }
          }} /></label>
      {!typed && words.length > 0 && <div className="flex items-center gap-1 border-b border-line pr-2">
        <ul aria-label={s.searchedBefore} className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain py-2 pl-3 [scrollbar-width:none]">{words.map((word) => <li key={word} className="shrink-0"><button type="button" onClick={() => setText(word)} className="flex h-8 max-w-56 items-center gap-1.5 rounded-field bg-base-200 px-2.5 text-sm hover:bg-base-content/10 focus-visible:-outline-offset-2 max-md:h-10"><Icon of={History} size={14} className="shrink-0 text-muted" /><span className="truncate">{word}</span></button></li>)}</ul>
        <IconButton of={X} size={16} label={s.clearSearches} onClick={() => void setPrefs(forgetSearches(workspace))} />
      </div>}
      <ul id="found" role="listbox" aria-label={s.search} className="max-h-[min(60vh,30rem)] min-h-24 overflow-y-auto p-1.5">
        {results.map((item, at) => <Fragment key={`${item.kind}${item.id}`}>
          {item.group !== results[at - 1]?.group && <li role="presentation" className="px-3 pt-2 pb-1 text-xs font-medium text-muted">{item.group}</li>}
          <li id={`found-${item.id}`} role="option" aria-selected={at === index} ref={(element) => { if (at === index && at > 0) element?.scrollIntoView({ block: "nearest" }); }} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-field px-3 py-2 text-sm ${at === index ? "bg-base-200" : ""}`} onPointerMove={() => setIndex(at)} onClick={() => choose(item)}>{item.view}</li>
        </Fragment>)}
        {typed && data && !results.length && <li className="px-3 py-6 text-center text-sm text-muted">{s.nothingFound}</li>}
      </ul>
    </Dialog>
  );
}
