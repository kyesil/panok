import { useCallback, useState } from "react";
import { api } from "../api";
import { errorText, queryClient, useMe, useS, useSend } from "../data";
import { Dialog, DialogHead, Field, KeepOpen } from "./base";
import { toast } from "./toast";

export type Reported = { kind: "comment" | "file" | "person"; targetId: string; person: { id: string; name: string } | null };

/** Hides or shows someone's comments again. Everything on screen may carry their words, so all of it is read anew. */
export function useBlock() {
  const s = useS();
  return useCallback(async (id: string, on: boolean) => {
    try { await api(on ? "PUT" : "DELETE", `/me/blocks/${id}`); await queryClient.invalidateQueries(); }
    catch (error) { toast({ text: errorText(s, error), tone: "error" }); }
  }, [s]);
}

export function ReportDialog({ kind, targetId, person, onClose }: Reported & { onClose: () => void }) {
  const s = useS();
  const { blocked } = useMe();
  const send = useSend();
  const block = useBlock();
  const [reason, setReason] = useState<keyof typeof s.reasons | "">("");
  const [note, setNote] = useState("");
  const [also, setAlso] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog label={s.reportTitle} onClose={onClose}><DialogHead title={kind === "person" && person ? `${s.reportTitle}: ${person.name}` : s.reportTitle} onClose={onClose} />
      <form className="space-y-4 px-5 pb-5" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true);
        if (await send("POST", "/reports", { kind, targetId, reason, note: note || null })) { if (also && person) await block(person.id, true); toast({ text: s.reported }); onClose(); } else setBusy(false);
      }}>
        <KeepOpen dirty={!!note.trim()} /><p className="text-sm text-muted">{s.reportHint}</p>
        <fieldset><legend className="mb-1 text-sm font-medium">{s.reason}</legend>{(Object.keys(s.reasons) as (keyof typeof s.reasons)[]).map((key) => <label key={key} className="flex min-h-9 items-center gap-2.5 max-md:min-h-11"><input type="radio" name="reason" required className="radio radio-sm" checked={reason === key} onChange={() => setReason(key)} />{s.reasons[key]}</label>)}</fieldset>
        <Field label={`${s.reportNote} (${s.optional})`}><textarea rows={2} maxLength={1000} className="textarea w-full max-md:text-base" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        {person && !blocked.some((item) => item.id === person.id) && <label className="flex items-start gap-2.5"><input type="checkbox" className="checkbox checkbox-sm mt-0.5" checked={also} onChange={(event) => setAlso(event.target.checked)} /><span>{s.blockAlso(person.name)}{also && <span className="mt-0.5 block text-sm text-muted">{s.blockAsk(person.name)}</span>}</span></label>}
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>{s.cancel}</button><button className="btn btn-primary" disabled={busy || !reason}>{s.reportSend}</button></div>
      </form></Dialog>
  );
}
