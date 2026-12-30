import { CheckCheck } from "lucide";
import { useCallback, useState } from "react";
import { useLocation } from "wouter";
import { describeNotification } from "../../lib/describe";
import type { Notification } from "../api";
import { errorText, useInbox, useLocale, useMarkRead, useNotifications, useOpenCard, useS, useWs } from "../data";
import { Avatar, Empty, Icon, Rows, Segmented } from "../parts/base";
import { ago, dayDistance, tag } from "../parts/dates";
import { Head } from "./head";

export function useOpenNotification() {
  const { id } = useWs();
  const [, navigate] = useLocation();
  const { open } = useOpenCard();
  // The card itself marks its notifications as read, once it is really on screen.
  const markRead = useMarkRead();
  return useCallback((item: Notification) => {
    if (!item.cardId) {
      markRead({ ids: [item.id] });
      const { about, period, from, to } = item.data;
      navigate(`/w/${item.workspaceId}/profile/summaries?${new URLSearchParams({ about, period, from, to })}`);
    } else if (item.workspaceId === id) open(item.cardId); else navigate(`/w/${item.workspaceId}/c/${item.cardId}`);
  }, [id, open, navigate, markRead]);
}

export function InboxView() {
  const s = useS();
  const locale = useLocale();
  const { id } = useWs();
  const { data: news } = useNotifications();
  const [which, setWhich] = useState<"all" | "unread">("all");
  const markRead = useMarkRead();
  const open = useOpenNotification();
  const { data, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInbox(which === "unread");
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  const days = new Map<string, Notification[]>();
  for (const item of items) {
    const distance = dayDistance(item.createdAt);
    const key = distance === 0 ? s.today : distance === -1 ? s.yesterday : new Date(item.createdAt).toLocaleDateString(tag(locale), { day: "numeric", month: "long" });
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  return (
    <>
      <Head title={s.inbox} tools={<Segmented label={s.filter} value={which} onChange={setWhich} options={[{ value: "all", label: s.all }, { value: "unread", label: s.unreadOnly }]} />}>
        {!!news?.unread && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md -ml-2" onClick={() => markRead({ all: true })}><Icon of={CheckCheck} size={16} />{s.markAllRead}</button>}
      </Head>
      <div className="max-w-3xl space-y-6 px-2.5 pb-10 md:px-6">
        {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows /> : !items.length ? <Empty title={s.inboxEmpty} hint={s.inboxEmptyHint} /> : [...days].map(([day, list]) => (
          <section key={day}>
            <h2 className="mb-2 px-1 font-semibold">{day}</h2>
            <ul className="divide-y divide-line/70 overflow-hidden rounded-box bg-base-100 shadow-card">{list.map((item) => (
              <li key={item.id}><button type="button" className="flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-base-200/70 focus-visible:-outline-offset-2" onClick={() => open(item)}>
                {item.actorId ? <Avatar id={item.actorId} name={item.actor ?? "?"} size={32} /> : <img src="/mark.png" alt="" className="size-8 shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${item.readAt ? "" : "font-semibold"}`}>{describeNotification(locale, item.type, { ...item.data, actor: item.actor })}</span>
                  <span className="block truncate text-sm text-muted">{[item.cardTitle, item.workspaceId === id && item.boardName ? item.boardName : item.workspaceName].filter(Boolean).join(" · ")}</span>
                  {item.data.excerpt && <span className="mt-1 line-clamp-2 block text-sm">“{item.data.excerpt}”</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted"><time dateTime={item.createdAt}>{ago(locale, item.createdAt)}</time>{!item.readAt && <span className="size-2 rounded-full bg-primary"><span className="sr-only">{s.unreadOnly}</span></span>}</span>
              </button></li>
            ))}</ul>
          </section>
        ))}
        {hasNextPage && <div className="text-center"><button type="button" className="btn" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>{s.showMore}</button></div>}
      </div>
    </>
  );
}
