import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChartNoAxesColumn, Eye, History, Layers, Monitor, MonitorSmartphone, Smartphone, Sparkles, User, type IconNode } from "lucide";
import { useState } from "react";
import { api, get, type Sessions } from "../api";
import { errorText, useCards, useLocale, useMe, useMyActivity, usePath, useS } from "../data";
import { ActivityRow } from "../parts/activity";
import { Confirm, Empty, Icon, Rows, Segmented, Select } from "../parts/base";
import { CardRow, CardRows } from "../parts/card";
import { ago, fullDate, tag } from "../parts/dates";
import { toast } from "../parts/toast";
import { ChatGptPlan } from "./chatgpt";
import { Head } from "./head";
import { NotifySettings } from "./notify-settings";
import { Summaries } from "./summaries";
import { Line, MyDetails, Part, Sections } from "./settings";

const SECTIONS = ["cards", "followed", "activity", "summaries", "notifications", "devices", "chatgpt", "details"] as const;
type Section = (typeof SECTIONS)[number];

/** Someone's own page. Nobody else can open it. */
export function ProfileView({ section }: { section?: string }) {
  const s = useS();
  const path = usePath();
  const current: Section = SECTIONS.find((item) => item === section) ?? "cards";
  const names: Record<Section, [string, IconNode]> = { cards: [s.myCards, Layers], followed: [s.followedEvents, Eye], activity: [s.myActions, History], summaries: [s.summaries, ChartNoAxesColumn], notifications: [s.notifications, Bell], devices: [s.devices, MonitorSmartphone], chatgpt: [s.myPlan, Sparkles], details: [s.myDetails, User] };
  // Without the feature the entry is of no use; whoever follows a link to it is told so there.
  const { server } = useMe();
  const wide = current === "cards";
  return (
    <>
      <Head title={s.profile} />
      <div className={`grid gap-6 px-2.5 pb-12 md:gap-10 md:px-6 ${wide ? "md:grid-cols-[12rem_minmax(0,1fr)]" : "md:grid-cols-[12rem_minmax(0,40rem)]"}`}>
        <Sections label={s.profile} current={current} items={SECTIONS.filter((key) => key !== "chatgpt" || server.chatgpt).map((key) => ({ key, href: path(`/profile/${key}`), icon: names[key][1], name: names[key][0] }))} />
        <div className="min-w-0 space-y-10">{current === "cards" ? <MyCards /> : current === "followed" ? <Happened key="followed" of="followed" /> : current === "activity" ? <Happened key="mine" of="mine" /> : current === "summaries" ? <Summaries /> : current === "notifications" ? <NotifySettings /> : current === "devices" ? <Devices /> : current === "chatgpt" ? <ChatGptPlan /> : <MyDetails />}</div>
      </div>
    </>
  );
}

const STEP = 50;
function MyCards() {
  const s = useS();
  const { user } = useMe();
  const [status, setStatus] = useState<"open" | "done" | "all">("open");
  const [limit, setLimit] = useState(STEP);
  const { data, error, refetch } = useCards({ involved: user.id, status, sort: status === "open" ? "due" : "activity", limit });
  return (
    <Part title={s.myCards} hint={s.myCardsHint} action={<Segmented label={s.status} value={status} onChange={(next) => { setStatus(next); setLimit(STEP); }} options={[{ value: "open", label: s.jobsOpen }, { value: "done", label: s.jobsDone }, { value: "all", label: s.jobsAll }]} />}>
      {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows /> : !data.cards.length ? <Empty title={s.noMyCards} /> : <CardRows>{data.cards.map((card) => <CardRow key={card.id} card={card} />)}</CardRows>}
      {data && data.total > data.cards.length && limit < 1000 && <div className="mt-4 text-center"><button type="button" className="btn" onClick={() => setLimit(Math.min(1000, limit + STEP))}>{s.showMore}</button></div>}
    </Part>
  );
}

function Happened({ of }: { of: "mine" | "followed" }) {
  const s = useS();
  const list = useMyActivity(of);
  const items = list.data?.pages.flat() ?? [];
  return (
    <Part title={of === "mine" ? s.myActions : s.followedEvents} hint={of === "mine" ? undefined : s.followedEventsHint}>
      {list.error && !list.data ? <Empty title={errorText(s, list.error)}><button type="button" className="btn" onClick={() => void list.refetch()}>{s.retry}</button></Empty>
        : !list.data ? <Rows /> : !items.length ? <Empty title={of === "mine" ? s.noMyActions : s.noFollowed} hint={of === "mine" ? undefined : s.followingEmptyHint} />
        : <ul className="-mx-2">{items.map((item) => <ActivityRow key={item.id} item={item} />)}</ul>}
      {list.hasNextPage && <div className="mt-4 text-center"><button type="button" className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{s.showMore}</button></div>}
    </Part>
  );
}

const DAYS = [7, 30, 90, 180, 365];
function Devices() {
  const s = useS();
  const locale = useLocale();
  const client = useQueryClient();
  const { data, error, refetch } = useQuery({ queryKey: ["sessions"], queryFn: () => get<Sessions>("/me/sessions") });
  const [ending, setEnding] = useState<{ id?: string; name: string } | null>(null);
  const run = async (method: string, path: string, body?: unknown, done?: string) => {
    try { await api(method, path, body); if (done) toast({ text: done }); } catch (failure) { toast({ text: errorText(s, failure), tone: "error" }); }
    await client.invalidateQueries({ queryKey: ["sessions"] });
  };
  if (!data) return error ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : <Rows />;
  const nameOf = (item: Sessions["items"][number]) => item.device ?? (item.client === "mobile" ? s.unknownPhone : s.unknownBrowser);
  const choices = data.mobileDays === null || DAYS.includes(data.mobileDays) ? DAYS : [...DAYS, data.mobileDays].sort((a, b) => a - b);
  const day = (value: string) => new Date(value).toLocaleDateString(tag(locale), { day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <Part title={s.devices} hint={s.devicesHint}>
        <ul className="divide-y divide-line">{data.items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 py-3">
            <Icon of={item.client === "mobile" ? Smartphone : Monitor} size={20} className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{nameOf(item)}{item.current && <span className="font-normal text-success"> ({s.thisDevice})</span>}</span>
              <span className="block text-sm text-muted">{item.device && <>{item.client === "mobile" ? s.inApp : s.inBrowser} · </>}<span title={fullDate(locale, item.lastUsedAt)}>{s.lastUsed(ago(locale, item.lastUsedAt))}</span></span>
              <span className="block text-sm text-muted"><span title={fullDate(locale, item.createdAt)}>{s.signedInOn(day(item.createdAt))}</span> · {item.expiresAt ? s.expires(day(item.expiresAt)) : s.noEnd}</span></span>
            {!item.current && <button type="button" className="btn btn-sm max-md:btn-md" aria-label={`${s.endSession}: ${nameOf(item)}`} onClick={() => setEnding({ id: item.id, name: nameOf(item) })}>{s.endSession}</button>}
          </li>))}</ul>
        {data.items.length > 1 && <button type="button" className="btn mt-4 text-error" onClick={() => setEnding({ name: "" })}>{s.endOthers}</button>}
      </Part>
      <Part title={s.phoneSession} hint={s.phoneSessionHint}>
        <Line label={s.keyDays} hint={data.mobileDays === null ? s.stayForeverHint : undefined}><Select aria-label={s.phoneSession} value={data.mobileDays ?? 0} onChange={(event) => void run("PATCH", "/me/sessions", { mobileDays: Number(event.target.value) || null }, s.saved)}>{choices.map((days) => <option key={days} value={days}>{s.stayFor(days)}</option>)}<option value={0}>{s.stayForever}</option></Select></Line>
      </Part>
      {ending && <Confirm title={ending.id ? s.endSession : s.endOthers} text={ending.id ? s.endSessionAsk(ending.name) : s.endOthersAsk} action={s.endSession} onClose={() => setEnding(null)} onYes={() => run("DELETE", ending.id ? `/me/sessions/${ending.id}` : "/me/sessions", undefined, s.sessionsEnded)} />}
    </>
  );
}
