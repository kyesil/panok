import { useMemo } from "react";
import { describeActivity, describeNotification } from "../../lib/describe";
import { Link } from "wouter";
import type { Card } from "../api";
import { errorText, useHome, useLocale, useMe, useNotifications, useNow, useOpenCard, usePath, useS, useSetPrefs, useWs } from "../data";
import { Avatar, Empty, Rows, Segmented } from "../parts/base";
import { CardRow, CardRows } from "../parts/card";
import { ago, dayDistance, isLate } from "../parts/dates";
import { useOpenNotification } from "./inbox";
import { Head } from "./head";

function Group({ title, cards, tone }: { title: string; cards: Card[]; tone?: "error" }) {
  if (!cards.length) return null;
  return (
    <section>
      <h2 className={`mb-2 flex items-baseline gap-2 px-1 font-semibold ${tone === "error" ? "text-error" : ""}`}>{title}<span className="tabular text-sm font-normal text-muted">{cards.length}</span></h2>
      <CardRows>{cards.map((card) => <CardRow key={card.id} card={card} />)}</CardRows>
    </section>
  );
}

/** A queue, not a dashboard: what is late comes first, whichever side of the work you are on. */
export function HomeView() {
  const s = useS();
  const { user } = useMe();
  const setPrefs = useSetPrefs();
  const posture = user.prefs.posture === "following" ? "following" : "doing";
  const { data, error, refetch } = useHome();
  const now = useNow();
  const groups = useMemo(() => {
    if (!data) return null;
    if (posture === "doing") {
      const late = data.assigned.filter(isLate);
      const rest = data.assigned.filter((card) => !isLate(card));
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
  const empty = groups?.every((group) => !group.cards.length);
  return (
    <>
      <Head title={s.home} tools={<Segmented label={s.viewAs} value={posture} onChange={(posture) => void setPrefs({ posture })} options={[{ value: "doing", label: s.doing }, { value: "following", label: s.following }]} />} />
      <div className="grid gap-x-8 gap-y-8 px-4 pb-10 md:px-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-6">
          {error ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty>
            : !groups ? <Rows /> : empty ? <Empty title={posture === "doing" ? s.doingEmpty : s.followingEmpty} hint={posture === "doing" ? s.doingEmptyHint : s.followingEmptyHint} />
            : groups.map((group) => <Group key={group.title} {...group} />)}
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
  const { board } = useWs();
  const { open } = useOpenCard();
  const openNotification = useOpenNotification();
  const unread = news?.items.filter((item) => !item.readAt).slice(0, 5) ?? [];
  return (
    <aside className="space-y-7 max-xl:grid max-xl:gap-8 max-xl:space-y-0 md:max-xl:grid-cols-2">
      <section>
        <h2 className="mb-1 flex items-baseline justify-between px-2 font-semibold">{s.aboutMe}<Link href={path("/inbox")} className="text-sm font-normal text-muted underline-offset-4 hover:underline">{s.all}</Link></h2>
        {unread.length ? <ul>{unread.map((item) => (
          <li key={item.id}><button type="button" className="block w-full rounded-field px-2 py-2 text-left text-sm hover:bg-base-content/[.05]" onClick={() => openNotification(item)}>
            <span className="font-medium">{describeNotification(locale, item.type, { ...item.data, actor: item.actor })}</span>
            <span className="block truncate text-muted">{item.cardTitle} · <time dateTime={item.createdAt}>{ago(locale, item.createdAt)}</time></span>
          </button></li>
        ))}</ul> : <p className="px-2 py-1 text-sm text-muted">{s.noNews}</p>}
      </section>
      <section>
        <h2 className="mb-1 px-2 font-semibold">{s.recent}</h2>
        {data && !data.recent.length && <p className="px-2 py-1 text-sm text-muted">{s.noActivity}</p>}
        <ul>{data?.recent.slice(0, 12).map((item) => (
          <li key={item.id}><button type="button" className="flex w-full gap-2.5 rounded-field px-2 py-2 text-left text-sm hover:bg-base-content/[.05]" onClick={() => open(item.cardId)}>
            {item.actorId ? <Avatar id={item.actorId} name={item.actor ?? "?"} size={24} /> : <img src="/mark.png" alt="" className="size-6 shrink-0" />}
            <span className="min-w-0 flex-1"><span className="line-clamp-2"><span className="font-medium">{item.actor?.split(" ")[0] ?? "Panok"}</span> {item.type === "comment.added" ? `“${describeActivity(locale, item.type, item.data)}”` : describeActivity(locale, item.type, item.data)}</span>
              <span className="flex items-center gap-1.5 text-xs text-muted"><span data-hue={board(item.boardId ?? "")?.color} className="tint-dot size-2 shrink-0 rounded-[3px]" /><span className="truncate">{item.cardTitle}</span><time dateTime={item.createdAt} className="shrink-0">{ago(locale, item.createdAt)}</time></span></span>
          </button></li>
        ))}</ul>
      </section>
    </aside>
  );
}
