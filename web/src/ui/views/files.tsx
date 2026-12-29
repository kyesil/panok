import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, Flag, Search, Trash2, Upload } from "lucide";
import { useDeferredValue, useRef, useState } from "react";
import type { listFiles } from "../../server/services/files";
import { get } from "../api";
import { errorText, useLocale, useMe, useOpenCard, useS, useSend, useWs } from "../data";
import { Thumb, useFileDrop, useUploads } from "../card/files";
import { Confirm, Empty, Icon, IconButton, Rows, Segmented } from "../parts/base";
import { ago, fileSize } from "../parts/dates";
import { ReportDialog, type Reported } from "../parts/safety";
import { Head } from "./head";

type List = Awaited<ReturnType<typeof listFiles>>;
type Kind = "all" | "image" | "document" | "other";

/** Every file of the workspace: those on cards, and those added here. */
export function FilesView() {
  const s = useS();
  const locale = useLocale();
  const { id, board, member } = useWs();
  const { user } = useMe();
  const send = useSend();
  const card = useOpenCard();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [limit, setLimit] = useState(60);
  const [removing, setRemoving] = useState<List["files"][number] | null>(null);
  const [reporting, setReporting] = useState<Reported | null>(null);
  const words = useDeferredValue(text.trim());
  const query = new URLSearchParams({ limit: String(limit), ...(words && { q: words }), ...(kind !== "all" && { kind }) });
  const { data, error, isPlaceholderData, refetch } = useQuery({ queryKey: ["files", id, String(query)], queryFn: () => get<List>(`/w/${id}/files?${query}`), placeholderData: keepPreviousData });
  const { busy, upload } = useUploads("/files");
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const over = useFileDrop(area, upload);
  const url = (file: string) => `/api/w/${id}/files/${file}`;
  return (
    <div ref={area} className={`min-h-full ${over ? "bg-primary/10" : ""}`}>
      <Head title={s.files} action={<><button type="button" className="btn btn-primary btn-sm max-md:btn-md max-md:btn-square gap-1.5" aria-label={s.addFile} onClick={() => input.current?.click()}><Icon of={Upload} size={17} /><span className="max-md:hidden">{s.addFile}</span></button>
        <input ref={input} type="file" multiple hidden onChange={(event) => { void upload([...(event.target.files ?? [])]); event.target.value = ""; }} /></>}>
        <p className="max-w-prose text-sm text-muted">{over ? s.dropFiles : s.filesHint}</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="input input-sm max-md:input-md w-full gap-2 sm:w-80"><Icon of={Search} size={16} className="text-muted" /><input type="search" aria-label={s.findFiles} placeholder={s.findFiles} maxLength={200} value={text} onChange={(event) => setText(event.target.value)} /></label>
          <Segmented<Kind> label={s.viewAs} value={kind} onChange={setKind} options={[{ value: "all", label: s.filesAll }, { value: "image", label: s.filesImages }, { value: "document", label: s.filesDocuments }, { value: "other", label: s.filesOther }]} />
          {data && <span className="tabular text-sm text-muted">{data.total}</span>}
        </div>
      </Head>
      <div className={`px-2.5 pb-10 transition-opacity md:px-6 ${isPlaceholderData ? "opacity-60" : ""}`}>
        {busy.length > 0 && <ul role="status" className="mb-2">{busy.map((name, index) => <li key={`${name}${index}`} className="flex items-center gap-3 px-2 py-1.5 text-sm text-muted"><span className="loading loading-spinner loading-sm mx-3" /><span className="truncate">{s.uploading}: {name}</span></li>)}</ul>}
        {error && !data ? <Empty title={errorText(s, error)}><button type="button" className="btn" onClick={() => void refetch()}>{s.retry}</button></Empty> : !data ? <Rows count={8} />
          : !data.files.length ? <Empty title={words || kind !== "all" ? s.filesNone : s.filesEmpty} hint={words || kind !== "all" ? undefined : s.filesEmptyHint} />
          : <ul className="divide-y divide-line rounded-box border border-line bg-base-100">{data.files.map((file) => (
            <li key={file.id} className="flex items-center gap-2 px-2 py-1.5">
              <a href={url(file.id)} target="_blank" rel="noreferrer" aria-label={file.name} tabIndex={-1}><Thumb url={url(file.id)} mime={file.mime} /></a>
              <div className="min-w-0 flex-1 px-1">
                <a href={url(file.id)} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium underline-offset-4 hover:underline">{file.name}</a>
                {words && file.glimpse && <p className="line-clamp-2 text-xs text-base-content/80">…{file.glimpse}…</p>}
                <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted">
                  {file.cardId ? <button type="button" className="flex max-w-full min-w-0 items-center gap-1.5 underline-offset-4 hover:underline" onClick={() => card.open(file.cardId!)}><span data-hue={board(file.boardId ?? "")?.color} className="tint-dot size-2 shrink-0 rounded-[3px]" /><span className="truncate">{file.cardTitle}</span></button> : <span>{s.noCardFile}</span>}
                  <span>{member(file.uploaderId)?.name.split(" ")[0] ?? "Panok"} · {fileSize(locale, file.size)} · <time dateTime={file.createdAt}>{ago(locale, file.createdAt)}</time></span></p>
              </div>
              <a href={`${url(file.id)}?download=1`} className="btn btn-ghost btn-square btn-sm max-md:btn-md text-muted" aria-label={`${s.download}: ${file.name}`} title={s.download}><Icon of={Download} /></a>
              {file.uploaderId !== user.id && <span className="max-sm:hidden"><IconButton of={Flag} label={`${s.report}: ${file.name}`} onClick={() => { const person = member(file.uploaderId); setReporting({ kind: "file", targetId: file.id, person: person ? { id: person.id, name: person.name } : null }); }} /></span>}
              <IconButton of={Trash2} label={`${s.delete}: ${file.name}`} onClick={() => setRemoving(file)} />
            </li>))}</ul>}
        {data && data.total > data.files.length && limit < 1000 && <div className="mt-4 text-center"><button type="button" className="btn" onClick={() => setLimit(Math.min(1000, limit + 200))}>{s.showMore}</button></div>}
      </div>
      {reporting && <ReportDialog {...reporting} onClose={() => setReporting(null)} />}
      {removing && <Confirm title={s.delete} text={s.deleteFileAsk(removing.name)} action={s.delete} onClose={() => setRemoving(null)} onYes={() => send("DELETE", `/files/${removing.id}`)} />}
    </div>
  );
}
