import { useEffect, useRef, useSyncExternalStore } from "react";

type Toast = { id: number; text: string; tone?: "error"; action?: { label: string; run: () => unknown } };
let items: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const set = (value: Toast[]) => { items = value; listeners.forEach((listener) => listener()); };
const drop = (id: number) => set(items.filter((item) => item.id !== id));

/** On a phone they come from the top: the keyboard, the menu and the boxes people write in are at the bottom. A tap puts one away.
 * With an action it stays 8 seconds: long enough to notice a wrong drop and take it back. */
export function toast(input: Omit<Toast, "id">) {
  const item = { ...input, id: next++ };
  set([...items.filter((old) => old.text !== item.text).slice(-2), item]);
  setTimeout(() => drop(item.id), item.action || item.tone ? 8000 : 3000);
}

export function Toasts() {
  const list = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => items, () => items);
  const box = useRef<HTMLDivElement>(null);
  // Shown again on every change, so it stays above a dialog that opened in between.
  useEffect(() => { const element = box.current; if (!element) return; if (element.matches(":popover-open")) element.hidePopover(); if (list.length) element.showPopover(); }, [list]);
  return (
    <div ref={box} popover="manual" role="status" aria-live="polite" className="fixed inset-x-0 top-auto bottom-[calc(1.25rem+env(safe-area-inset-bottom))] m-0 mx-auto w-fit max-w-[calc(100vw-2rem)] bg-transparent p-0 max-md:top-[calc(3.75rem+env(safe-area-inset-top))] max-md:bottom-auto">
      <div className="flex flex-col items-center gap-2">
        {list.map((item) => (
          <div key={item.id} onClick={() => drop(item.id)} className={`toast-in flex items-center gap-3 rounded-field px-4 py-2.5 text-sm shadow-float ${item.tone === "error" ? "bg-error text-error-content" : "bg-neutral text-neutral-content"}`}>
            <span className="line-clamp-2">{item.text}</span>
            {item.action && <button type="button" className="-my-1 shrink-0 rounded-field px-2 py-1 font-semibold underline underline-offset-4 hover:no-underline focus-visible:outline-current" onClick={() => { drop(item.id); void item.action!.run(); }}>{item.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
