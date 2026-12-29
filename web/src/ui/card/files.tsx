import { dropTargetForExternal } from "@atlaskit/pragmatic-drag-and-drop/adapter/drop-target-for-external";
import { monitorForExternal } from "@atlaskit/pragmatic-drag-and-drop/adapter/monitor-for-external";
import { containsFiles } from "@atlaskit/pragmatic-drag-and-drop/utils/contains-files";
import { getFiles } from "@atlaskit/pragmatic-drag-and-drop/utils/get-files";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/utils/combine";
import { Download, File as FileIcon, FileText, Flag, Paperclip, Trash2 } from "lucide";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, type CardDetail } from "../api";
import { errorText, useLocale, useMe, useS, useSend, useWs } from "../data";
import { Confirm, Icon, IconButton } from "../parts/base";
import { ago, fileSize } from "../parts/dates";
import { ReportDialog, type Reported } from "../parts/safety";
import { toast } from "../parts/toast";

/** `place`: where they go, "/cards/<id>/files" or "/files" for the workspace itself. */
export function useUploads(place: string) {
  const s = useS();
  const locale = useLocale();
  const { server } = useMe();
  const send = useSend();
  const [busy, setBusy] = useState<string[]>([]);
  const upload = useCallback(async (list: File[]) => {
    await Promise.all(list.map(async (file) => {
      if (file.size > server.maxUploadBytes) return toast({ text: `${file.name}: ${s.errors.file_too_large} (${fileSize(locale, server.maxUploadBytes)})`, tone: "error" });
      if (!file.size) return;
      setBusy((old) => [...old, file.name]);
      try {
        const target = await send<{ id: string; url: string; headers: Record<string, string> }>("POST", place, { name: file.name, mime: file.type || "application/octet-stream", size: file.size });
        if (!target) return;
        const put = await fetch(target.url, { method: "PUT", body: file, headers: target.headers });
        if (!put.ok) throw new ApiError("upload_incomplete", put.status, "");
        await send("POST", `${place}/${target.id}/done`, {});
      } catch { toast({ text: `${file.name}: ${errorText(s, new ApiError("upload_incomplete", 0, ""))}`, tone: "error" }); }
      finally { setBusy((old) => { const at = old.indexOf(file.name); return old.filter((_, index) => index !== at); }); }
    }));
  }, [place, send, s, server.maxUploadBytes, locale]);
  return { busy, upload };
}

/** Files can be dropped anywhere on the open card. */
export function useFileDrop(ref: RefObject<HTMLElement | null>, onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    return combine(
      dropTargetForExternal({ element: ref.current, canDrop: containsFiles, onDragEnter: () => setOver(true), onDragLeave: () => setOver(false), onDrop: ({ source }) => { setOver(false); onFiles(getFiles({ source })); } }),
      monitorForExternal({ canMonitor: containsFiles }),
    );
  }, [onFiles]);
  return over;
}

export const Thumb = ({ url, mime }: { url: string; mime: string }) => (/^image\/(png|jpe?g|gif|webp|avif)$/.test(mime) ? <img src={url} alt="" loading="lazy" className="h-11 w-14 shrink-0 rounded-field bg-base-200 object-cover" />
  : <span className="grid h-11 w-14 shrink-0 place-items-center rounded-field bg-base-200 text-muted"><Icon of={mime === "application/pdf" ? FileText : FileIcon} size={20} /></span>);

export function Files({ card, busy, upload }: { card: CardDetail; busy: string[]; upload: (files: File[]) => void }) {
  const s = useS();
  const locale = useLocale();
  const { id, member } = useWs();
  const { user } = useMe();
  const send = useSend();
  const input = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [reporting, setReporting] = useState<Reported | null>(null);
  const url = (file: string) => `/api/w/${id}/cards/${card.id}/files/${file}`;
  return (
    <section aria-label={s.files}>
      <header className="mb-2 flex items-center justify-between"><h3 className="flex items-center gap-2 font-semibold"><Icon of={Paperclip} className="text-muted" />{s.files}</h3>
        <button type="button" className="btn btn-ghost btn-sm max-md:btn-md" onClick={() => input.current?.click()}>{s.addFile}</button>
        <input ref={input} type="file" multiple hidden onChange={(event) => { upload([...(event.target.files ?? [])]); event.target.value = ""; }} /></header>
      <ul className="space-y-1">
        {busy.map((name, index) => <li key={`${name}${index}`} className="flex items-center gap-3 px-1 py-1.5 text-sm text-muted"><span className="loading loading-spinner loading-sm mx-3" /><span className="truncate">{name}</span></li>)}
        {card.files.map((file) => (
          <li key={file.id} className="group flex items-center gap-3 rounded-field px-1 py-1 hover:bg-base-200">
            <a href={url(file.id)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3">
              <Thumb url={url(file.id)} mime={file.mime} />
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{file.name}</span><span className="text-xs text-muted">{fileSize(locale, file.size)} · {ago(locale, file.createdAt)}</span></span>
            </a>
            <a href={`${url(file.id)}?download=1`} className="btn btn-ghost btn-square btn-sm max-md:btn-md text-muted" aria-label={`${s.download}: ${file.name}`} title={s.download}><Icon of={Download} /></a>
            {file.uploaderId !== user.id && <IconButton of={Flag} label={`${s.report}: ${file.name}`} onClick={() => { const person = member(file.uploaderId); setReporting({ kind: "file", targetId: file.id, person: person ? { id: person.id, name: person.name } : null }); }} />}
            <IconButton of={Trash2} label={`${s.delete}: ${file.name}`} onClick={() => setRemoving(file)} />
          </li>
        ))}
      </ul>
      {reporting && <ReportDialog {...reporting} onClose={() => setReporting(null)} />}
      {removing && <Confirm title={s.delete} text={removing.name} action={s.delete} onClose={() => setRemoving(null)} onYes={() => send("DELETE", `/cards/${card.id}/files/${removing.id}`)} />}
    </section>
  );
}
