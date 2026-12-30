import { useMemo } from "react";
import { describeNotification } from "../../lib/describe";
import { Link } from "wouter";
import type { Card } from "../api";
import { errorText, useHome, useLocale, useMe, useNotifications, useNow, usePath, useS, useSetPrefs } from "../data";
import { ActivityRow } from "../parts/activity";
import { Empty, Rows, Segmented } from "../parts/base";
import { CardRow, CardRows } from "../parts/card";
import { ago, dayDistance, isLate } from "../parts/dates";
import { useOpenNotification } from "./inbox";
import { Head, useShell } from "./head";

/** Under everything that is open, only the latest of what is finished. */
const DONE_IN_ALL = 15;

function Group({ title, cards, tone, total = cards.length, more }: { title: string; cards: Card[]; tone?: "error"; /** With `more`, when not all of them are here. */ total?: number; more?: () => void }) {
  const s = useS();
  if (!cards.length) return null;
  return (
    <section>
      <h2 className={`mb-2 flex items-baseline gap-2 px-1 font-semibold ${tone === "error" ? "text-error" : ""}`}>{title}<span className="tabular text-sm font-normal text-muted">{total}</span></h2>
      <CardRows>{cards.map((card) => <CardRow key={card.id} card={card} />)}</CardRows>
      {total > cards.length && more && <p className="mt-3 text-center"><button type="button" className="btn" onClick={more}>{s.showAllDone(total)}</button></p>}
    </section>
  );
}

/** A queue, not a dashboard: what is late comes first, whichever side of the work you are on. */
export function HomeView() {
  const s = useS();
  const { user } = useMe();
  const setPrefs = useSetPrefs();
  const path = usePath();
  const { switcher } = useShell();
  // Not "posture", which phones up to 1.0.1 set: everything open is where people start.
  const posture = user.prefs.homeTab === "following" || user.prefs.homeTab === "doing" || user.prefs.homeTab === "done" ? user.prefs.homeTab : "all";
  const { data, error, refetch } = useHome();
  const now = useNow();
  const groups = useMemo(() => {
    if (!data) return null;
    if (posture === "done") {
      const age = (card: Card) => -dayDistance(card.completedAt ?? card.lastActivityAt);
      return [{ title: s.today, cards: data.done.filter((card) => age(card) < 1) }, { title: s.lastDays, cards: data.done.filter((card) => age(card) >= 1 && age(card) < 7) }, { title: s.earlier, cards: data.done.filter((card) => age(card) >= 7) }];
    }
    if (posture !== "following") {
      const cards = posture === "all" ? data.open : data.assigned;
      const late = cards.filter(isLate);
      const rest = cards.filter((card) => !isLate(card));
      const within = (from: number, to: number) => rest.filter((card) => { if (!card.dueAt) return false; const day = dayDistance(card.dueAt); return day >= from && day <= to; });
      return [
        { title: s.overdue, cards: late, tone: "error" as const }, { title: s.today, cards: within(-9999, 0) }, { title: s.nextDays, cards: within(1, 7) },
        { title: s.later, cards: within(8, 99999) }, { title: s.noDate, cards: rest.filter((card) => !card.dueAt) },
      ];
    }
    // Each job once, under its most pressing reason.
    const seen = new Set<string>();
    const once = (cards: Card[]) => cards.filter((card) => !seen.has(card.id) && seen.add(card.id));
    return [{ title: s.overdue, cards: once(data.overdue), tone: "error" as const }, { title: s.unassigned, cards: once(data.unassigned) }, { title: s.stale, cards: once(data.stale) }, { title: s.moving, cards: once(data.following) }];
  }, [data, posture, s, now]);
  const empty = groups?.every((group) => !group.cards.length) && !(posture === "all" && data?.done.length);
  return (
    <>
      <Head title={<><span className="max-md:hidden">{s.home}</span><span className="md:hidden">{switcher}</span></>} tools={<Segmented label={s.viewAs} value={posture} onChange={(homeTab) => void setPrefs({ homeTab })} options={[{ value: "all", label: s.homeAll }, { value: "doing", label: s.doing }, { value: "following", label: s.following }, { value: "done", label: s.homeDone }]} />} />
      <div className="grid gap-x-8 gap-y-8 max-md:gap-y-5 px-2.5 pb-10 md:px-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-6">
          {error ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty>
            : !groups ? <Rows /> : empty ? <Empty title={s[`${posture}Empty`]} hint={s[`${posture}EmptyHint`]} />
            : groups.map((group) => <Group key={group.title} {...group} />)}
          {posture === "done" && data && data.doneTotal > data.done.length && <p className="text-center"><Link href={path("/cards?status=done&sort=moved")} className="btn">{s.showAllDone(data.doneTotal)}</Link></p>}
          {posture === "all" && data && data.openTotal > data.open.length && <p className="text-center"><Link href={path("/cards")} className="btn">{s.showAllCards(data.openTotal)}</Link></p>}
          {posture === "all" && data && <Group title={s.homeDone} cards={data.done.slice(0, DONE_IN_ALL)} total={data.doneTotal} more={() => { void setPrefs({ homeTab: "done" }); scrollTo(0, 0); }} />}
        </div>
        <Rail />
      </div>
    </>
  );
}

function Rail() {
  const s = useS();
  const locale = useLocale();
  const path = usePath();
  const { data } = useHome();
  const { data: news } = useNotifications();
  const openNotification = useOpenNotification();
  const unread = news?.items.filter((item) => !item.readAt).slice(0, 5) ?? [];
  return (
    <aside className="space-y-7 max-xl:grid max-xl:gap-8 max-xl:space-y-0 md:max-xl:grid-cols-2">
      <section>
        <h2 className="mb-1 flex items-baseline justify-between px-2 font-semibold">{s.aboutMe}<Link href={path("/inbox")} className="text-sm font-normal text-muted underline-offset-4 hover:underline">{s.all}</Link></h2>
        {unread.length ? <ul>{unread.map((item) => (
          <li key={item.id}><button type="button" className="block w-full rounded-field px-2 py-2 text-left text-sm hover:bg-base-content/[.05]" onClick={() => openNotification(item)}>
            <span className="font-medium">{describeNotification(locale, item.type, { ...item.data, actor: item.actor })}</span>
            <span className="block truncate text-muted">{item.cardTitle ?? item.workspaceName} · <time dateTime={item.createdAt}>{ago(locale, item.createdAt)}</time></span>
          </button></li>
        ))}</ul> : <p className="px-2 py-1 text-sm text-muted">{s.noNews}</p>}
      </section>
      <section>
        <h2 className="mb-1 flex items-baseline justify-between px-2 font-semibold">{s.recent}<Link href={path("/events")} className="text-sm font-normal text-muted underline-offset-4 hover:underline">{s.all}</Link></h2>
        {data && !data.recent.length && <p className="px-2 py-1 text-sm text-muted">{s.noActivity}</p>}
        <ul>{data?.recent.slice(0, 12).map((item) => <ActivityRow key={item.id} item={item} />)}</ul>
      </section>
    </aside>
  );
}
