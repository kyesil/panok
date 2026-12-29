import { useS } from "../data";

/** Something typed that did not reach the server. It waits here, apart from what is being typed next. */
export function Unsaved({ text, onRetry, onDiscard }: { text: string; onRetry: () => void; onDiscard: () => void }) {
  const s = useS();
  return (
    <div role="alert" className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-field bg-error/10 px-2.5 py-1.5 text-sm">
      <span className="min-w-0 flex-1 basis-32 break-words"><span className="font-medium text-error">{s.notSaved}:</span> {text}</span>
      <button type="button" className="btn btn-sm" onClick={onRetry}>{s.retry}</button><button type="button" className="btn btn-ghost btn-sm" onClick={onDiscard}>{s.discard}</button>
    </div>
  );
}
