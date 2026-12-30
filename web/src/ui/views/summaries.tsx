import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Share2 } from "lucide";
import { useState } from "react";
import { useSearchParams } from "wouter";
import { PERIODS, SUMMARY_HOUR, type Period } from "../../lib/periods";
import { api, get, type Summary, type SummaryWish } from "../api";
import { errorText, useMe, useOpenCard, useLocale, useS, useSetPrefs, useWs } from "../data";
import { Empty, Field, Icon, Rows, Segmented, Select } from "../parts/base";
import { toast } from "../parts/toast";
import { Line, Part } from "./settings";

const FIRST = 8;
type Via = SummaryWish["via"];

/** What happened in a day, a week, a month or a year: to be read here, taken along as a file, or sent by itself when the period ends. */
export function Summaries() {
  const s = useS();
  const { id, ws } = useWs();
  const boards = ws.boards.filter((board) => !board.archivedAt);
  const { user, server } = useMe();
  const locale = useLocale();
  const setPrefs = useSetPrefs();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const asked = params.get("about") ?? "me";
  const about = asked === "me" || asked === "workspace" || boards.some((board) => board.id === asked) ? asked : "me";
  const period = PERIODS.find((item) => item === params.get("period")) ?? "day";
  const from = params.get("from"), to = params.get("to");
  // One that was sent is shown for exactly the time it was about.
  const which = from && to ? "sent" : params.get("which") === "last" ? "last" : "current";
  const choose = (next: { about?: string; period?: Period; which?: string }) => setParams({ about, period, which: which === "sent" ? "last" : which, ...next }, { replace: true });
  const query = new URLSearchParams({ about, period, lang: locale, ...(which === "sent" ? { from: from!, to: to! } : { which }) });
  const { data, error, refetch, isPlaceholderData } = useQuery({ queryKey: ["summary", id, query.toString()], queryFn: () => get<Summary>(`/w/${id}/summary?${query}`), placeholderData: keepPreviousData });
  const wishes = useQuery({ queryKey: ["summaries", id], queryFn: () => get<SummaryWish[]>(`/w/${id}/summaries`) });
  const nameOf = (key: string) => (key === "me" ? s.aboutMyself : key === "workspace" ? ws.name : boards.find((board) => board.id === key)?.name ?? "");
  const viaOf = (key: Period): Via | "" => wishes.data?.find((item) => item.about === about && item.period === key)?.via ?? "";
  const want = async (key: Period, via: Via | "") => {
    client.setQueryData<SummaryWish[]>(["summaries", id], (old = []) => [...old.filter((item) => item.about !== about || item.period !== key), ...(via ? [{ about, period: key, via }] : [])]);
    try { await api("PUT", `/w/${id}/summaries`, { about, period: key, via: via || null }); } catch (failure) { toast({ text: errorText(s, failure), tone: "error" }); }
    await client.invalidateQueries({ queryKey: ["summaries", id] });
  };
  const others = [...new Set((wishes.data ?? []).filter((item) => item.about !== about).map((item) => item.about))].filter(nameOf);
  const hour = typeof user.prefs.summaryHour === "number" ? user.prefs.summaryHour : SUMMARY_HOUR;
  return (
    <>
      <Part title={s.summaries}>
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <Field label={s.summaryAbout}><Select value={about} onChange={(event) => choose({ about: event.target.value })} className="w-56 max-w-full">
            <option value="me">{s.aboutMyself}</option><option value="workspace">{ws.name}</option>
            {boards.length > 0 && <optgroup label={s.boards}>{boards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}</optgroup>}
          </Select></Field>
          <Segmented label={s.summaryPeriod} value={period} onChange={(value) => choose({ period: value })} options={PERIODS.map((value) => ({ value, label: s.periods[value] }))} />
          <Segmented label={s.summaryWhich} value={which} onChange={(value) => choose({ which: value })} options={[{ value: "current", label: s.periodCurrent }, { value: "last", label: s.periodLast }]} />
        </div>
        {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows /> : <Shown key={`${query}`} data={data} stale={isPlaceholderData} />}
      </Part>
      <Part title={s.summarySend(nameOf(about))}>
        <div className="divide-y divide-line">
          {PERIODS.map((key) => <Line key={key} label={s.periodEnds[key]}><Select aria-label={s.periodEnds[key]} value={viaOf(key)} disabled={!wishes.data} onChange={(event) => void want(key, event.target.value as Via | "")}>
            <option value="">{s.summaryOff}</option>{(server.mail || viaOf(key) === "mail") && <option value="mail">{s.summaryMail}</option>}<option value="md">{s.summaryFile}</option>
          </Select></Line>)}
          <Line label={s.summaryHour}><Select aria-label={s.summaryHour} value={hour} onChange={(event) => void setPrefs({ summaryHour: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, value) => <option key={value} value={value}>{`${String(value).padStart(2, "0")}:00`}</option>)}</Select></Line>
        </div>
        {others.length > 0 && <p className="mt-3 text-sm text-muted">{s.summaryAlso} {others.map((key, index) => <span key={key}>{index > 0 && ", "}<button type="button" className="font-medium text-base-content underline-offset-4 hover:underline" onClick={() => choose({ about: key })}>{nameOf(key)}</button></span>)}</p>}
      </Part>
    </>
  );
}

function Shown({ data, stale }: { data: Summary; stale: boolean }) {
  const s = useS();
  const { open } = useOpenCard();
  const [whole, setWhole] = useState<string[]>([]);
  const file = () => new File([data.markdown], data.file, { type: "text/markdown" });
  const sheet = matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file()] });
  const take = async () => {
    if (sheet) try { return await navigator.share({ files: [file()], title: `${data.title}: ${data.about}` }); } catch (error) { if ((error as Error).name === "AbortError") return; }
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file()), download: data.file });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  return (
    <div className={`mt-5 space-y-6 ${stale ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p><span className="block font-semibold">{data.title}: {data.about}</span><span className="block text-sm text-muted">{data.range}</span></p>
        <button type="button" className="btn btn-sm max-md:btn-md gap-1.5" onClick={() => void take()}><Icon of={sheet ? Share2 : Download} size={16} />{sheet ? s.summaryShare : s.summaryDownload}</button>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">{data.numbers.map(({ label, value }) => <div key={label} className="flex flex-col-reverse"><dt className="text-sm text-muted">{label}</dt><dd className="tabular text-2xl font-semibold">{value}</dd></div>)}</dl>
      {data.quiet && <p className="text-muted">{s.summaryQuiet}</p>}
      {data.lists.map((list) => {
        const items = whole.includes(list.key) ? list.items : list.items.slice(0, FIRST);
        return <section key={list.key}>
          <h3 className="mb-1 font-semibold">{list.title} <span className="tabular font-normal text-muted">{list.total}</span></h3>
          <ul className="-mx-2">{items.map((item, index) => <li key={item.cardId ?? index}>{item.cardId
            ? <button type="button" className="block w-full rounded-field px-2 py-1.5 text-left hover:bg-base-content/[.05]" onClick={() => open(item.cardId!)}><span className="block break-words">{item.text}</span>{item.note && <span className="block text-sm text-muted">{item.note}</span>}</button>
            : <p className="px-2 py-1.5"><span className="block break-words">{item.text}</span><span className="block text-sm text-muted">{item.note}</span></p>}</li>)}</ul>
          {list.items.length > items.length && <button type="button" className="btn btn-ghost btn-sm max-md:btn-md -ml-1" onClick={() => setWhole([...whole, list.key])}>{s.showMore}</button>}
        </section>;
      })}
    </div>
  );
}
