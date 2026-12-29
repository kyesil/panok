import { CalendarDays, List } from "lucide";
import { useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { errorText, useCards, usePath, useS } from "../data";
import { Empty, Rows, Segmented } from "../parts/base";
import { CardRow, CardRows } from "../parts/card";
import { FilterBar, useFilter } from "../parts/filter";
import { Head } from "./head";

export function ListOrCalendar({ value }: { value: "list" | "calendar" }) {
  const s = useS();
  const path = usePath();
  const [, navigate] = useLocation();
  const [params] = useSearchParams();
  // The filters come along; what only one of the two understands is ignored by the other and still there on the way back.
  return <Segmented label={s.viewAs} value={value} onChange={(next) => navigate(`${path(next === "list" ? "/cards" : "/calendar")}${params.size ? `?${params}` : ""}`)} options={[{ value: "list", label: s.list, icon: List }, { value: "calendar", label: s.calendar, icon: CalendarDays }]} />;
}

export function CardsView() {
  const s = useS();
  const { filter, active, clear } = useFilter();
  const [limit, setLimit] = useState(100);
  const { data, error, isPlaceholderData } = useCards({ ...filter, status: filter.status ?? "open", sort: filter.sort ?? "activity", limit });
  return (
    <>
      <Head title={s.cards} tools={<ListOrCalendar value="list" />}><FilterBar statuses sorts={["activity", "moved", "due", "created", "title"]} defaultSort="activity" count={data?.total} /></Head>
      <div className={`px-2.5 pb-10 transition-opacity md:px-6 ${isPlaceholderData ? "opacity-60" : ""}`}>
        {error ? <Empty title={errorText(s, error)} /> : !data ? <Rows count={8} /> : !data.cards.length
          ? <Empty title={active ? s.noMatch : s.noCards} hint={active ? undefined : s.noCardsHint}>{active && <button type="button" className="btn" onClick={clear}>{s.clearAll}</button>}</Empty>
          : <><CardRows>{data.cards.map((card) => <CardRow key={card.id} card={card} />)}</CardRows>
            {data.total > data.cards.length && <div className="mt-4 text-center"><button type="button" className="btn" onClick={() => setLimit(Math.min(1000, limit + 200))}>{s.showMore}</button></div>}</>}
      </div>
    </>
  );
}
