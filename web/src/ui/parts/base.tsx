import { ChevronDown, X, type IconNode } from "lucide";
import { createContext, createElement, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { useS } from "../data";

export function Icon({ of, size = 18, className = "" }: { of: IconNode; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      {of.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
    </svg>
  );
}

export function IconButton({ of, label, className = "", size = 18, ...rest }: { of: IconNode; label: string; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} title={label} className={`btn btn-ghost btn-square btn-sm max-md:btn-md text-muted hover:text-base-content ${className}`} {...rest}><Icon of={of} size={size} /></button>;
}

export function Logo({ className = "text-2xl" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center font-semibold tracking-[-.03em] select-none ${className}`} role="img" aria-label="Panok">
      <span aria-hidden="true">pan</span><img src="/mark.png" alt="" width="64" height="64" className="mx-[.07em] size-[.86em] translate-y-[.07em]" draggable={false} /><span aria-hidden="true">k</span>
    </span>
  );
}

const HUES = ["sage", "lagoon", "sky", "slate", "rose", "apricot", "sand", "olive"] as const;
export { HUES };
const hueOf = (id: string) => HUES[[...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7) % HUES.length];
export const initials = (name: string) => { const words = name.trim().split(/\s+/); return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words.at(-1)![0] : "")).toLocaleUpperCase("tr"); };

export function Avatar({ id, name, size = 24 }: { id: string; name: string; size?: number }) {
  return <span data-hue={hueOf(id)} title={name} className="tint inline-grid shrink-0 place-items-center rounded-full font-semibold select-none" style={{ width: size, height: size, fontSize: size * 0.4 }}><span aria-hidden="true">{initials(name)}</span><span className="sr-only">{name}</span></span>;
}
export function Avatars({ people, size = 24, max = 3 }: { people: { id: string; name: string }[]; size?: number; max?: number }) {
  if (!people.length) return null;
  const extra = people.length - max;
  return (
    <span className="flex shrink-0 -space-x-1.5">
      {people.slice(0, max).map((person) => <span key={person.id} className="rounded-full ring-2 ring-base-100"><Avatar {...person} size={size} /></span>)}
      {extra > 0 && <span className="inline-grid place-items-center rounded-full bg-base-300 text-xs font-medium ring-2 ring-base-100" style={{ width: size, height: size }}>+{extra}</span>}
    </span>
  );
}

/** Menus and pickers. Uses the browser's own popover layer, so nothing clips it and Escape or a tap outside closes it. */
export function Popover({ button, children, width = 264, align = "start", label }: {
  button: (props: { popoverTarget: string; "aria-expanded": boolean; "aria-haspopup": "dialog" }) => ReactNode;
  children: (close: () => void) => ReactNode; width?: number; align?: "start" | "end"; label?: string;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const measure = () => {
      const anchor = document.querySelector(`[popovertarget="${CSS.escape(id)}"]`)?.getBoundingClientRect();
      const box = panel.current;
      if (!anchor || !box) return;
      const gap = 6;
      const below = innerHeight - anchor.bottom - gap * 2;
      const above = anchor.top - gap * 2;
      const height = Math.min(box.scrollHeight + 2, 560);
      const up = below < height && above > below;
      const maxHeight = Math.min(560, Math.max(160, up ? above : below));
      const left = align === "end" ? anchor.right - box.offsetWidth : anchor.left;
      setPlace({ left: Math.max(8, Math.min(left, innerWidth - box.offsetWidth - 8)), top: up ? Math.max(8, anchor.top - gap - Math.min(height, maxHeight)) : anchor.bottom + gap, maxHeight });
    };
    measure();
    const watcher = new ResizeObserver(measure);
    if (panel.current?.firstElementChild) watcher.observe(panel.current.firstElementChild);
    addEventListener("resize", measure);
    return () => { watcher.disconnect(); removeEventListener("resize", measure); };
  }, [open, align, id]);

  return (
    <>
      {button({ popoverTarget: id, "aria-expanded": open, "aria-haspopup": "dialog" })}
      <div ref={panel} id={id} popover="auto" role="dialog" aria-label={label} onToggle={(event) => { if (event.target === event.currentTarget) setOpen(event.newState === "open"); }}
        onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
        className="fixed m-0 overflow-y-auto overscroll-contain rounded-box bg-base-100 p-0 text-sm font-normal tracking-normal whitespace-normal text-base-content shadow-float outline-1 outline-line"
        style={{ width: `min(${width}px, calc(100vw - 16px))`, left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: place?.maxHeight, opacity: place ? 1 : 0 }}>
        {open && <div className="p-1.5">{children(() => panel.current?.hidePopover())}</div>}
      </div>
    </>
  );
}

export function MenuItem({ icon, children, onClick, active, tone, hint, ...rest }: { icon?: ReactNode; active?: boolean; tone?: "error"; hint?: ReactNode } & ComponentProps<"button">) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} {...rest}
      className={`flex min-h-9 w-full items-center gap-2.5 rounded-field px-2.5 py-1.5 text-left hover:bg-base-200 focus-visible:-outline-offset-2 disabled:opacity-45 max-md:min-h-11 ${tone === "error" ? "text-error" : ""} ${active ? "bg-base-200 font-medium" : ""}`}>
      {icon}<span className="min-w-0 flex-1 truncate">{children}</span>{hint}
    </button>
  );
}
export const MenuTitle = ({ children }: { children: ReactNode }) => <h3 className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">{children}</h3>;
export const MenuLine = () => <hr className="mx-1 my-1.5 border-line" />;

type Held = { dirty: boolean; save?: () => Promise<boolean> };
const LeaveContext = createContext<{ hold: (held: { current: Held }) => () => void; leave: (then: () => void) => void } | null>(null);

/** Keeps a dialog from closing over something typed. `save` is tried first; without it, or when it fails, the person is asked. */
export function useUnsaved(dirty: boolean, save?: () => Promise<boolean>) {
  const dialog = useContext(LeaveContext);
  const held = useRef<Held>({ dirty, save });
  held.current = { dirty, save };
  useEffect(() => dialog?.hold(held), [dialog?.hold]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);
}
/** The same, for a form that draws the dialog itself: it stands inside, so the dialog knows of it. */
export function KeepOpen({ dirty }: { dirty: boolean }) { useUnsaved(dirty); return null; }
/** Closes the dialog around it the careful way. */
export function useLeave() {
  const dialog = useContext(LeaveContext);
  return useCallback((then: () => void) => (dialog ? dialog.leave(then) : then()), [dialog]);
}

/** The browser's own modal: focus stays inside and returns afterwards. `sheet` fills a phone's screen. */
export function Dialog({ onClose, children, label, size = "max-w-md", sheet = false }: { onClose: () => void; children: ReactNode; label: string; size?: string; sheet?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressed = useRef(false);
  const s = useS();
  const held = useRef(new Set<{ current: Held }>());
  const [asking, setAsking] = useState<{ go: () => void } | null>(null);
  const hold = useCallback((item: { current: Held }) => { held.current.add(item); return () => { held.current.delete(item); }; }, []);
  const leave = useCallback(async (then: () => void) => {
    const kept = await Promise.all([...held.current].filter((item) => item.current.dirty).map(async (item) => !(await item.current.save?.())));
    if (kept.includes(true)) setAsking({ go: then }); else then();
  }, []);
  const context = useMemo(() => ({ hold, leave }), [hold, leave]);
  // The contents come in once the dialog is open: a field in a closed dialog cannot take the focus.
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    setShown(true);
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = ""; dialog.close(); (before?.isConnected ? before : document.getElementById("main"))?.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} aria-label={label} onCancel={(event) => { if (event.target !== ref.current) return; event.preventDefault(); void leave(onClose); }}
      onPointerDown={(event) => { pressed.current = event.target === ref.current; }}
      onClick={(event) => { if (event.target === ref.current && pressed.current) void leave(onClose); }}
      className={`dialog m-auto w-full outline-none ${size} max-h-none bg-transparent p-0 ${sheet ? "md:mt-[max(0px,calc(7vh-2rem))] max-md:m-0 max-md:h-dvh max-md:max-w-none" : "max-md:mb-0 max-md:max-w-none"} md:py-8`}>
      <div className={`dialog-body relative bg-base-100 shadow-float ${sheet ? "rounded-2xl max-md:min-h-dvh max-md:rounded-none" : "rounded-2xl max-md:rounded-b-none max-md:pb-[env(safe-area-inset-bottom)]"}`}><LeaveContext value={context}>{shown && children}</LeaveContext></div>
      {asking && <Confirm title={s.unsavedTitle} text={s.unsavedAsk} action={s.unsavedLeave} stay={s.unsavedStay} onYes={asking.go} onClose={() => setAsking(null)} />}
    </dialog>
  );
}
export function DialogHead({ title, onClose }: { title: string; onClose: () => void }) {
  const s = useS();
  const leave = useLeave();
  return <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-2"><h2 className="text-lg font-semibold">{title}</h2><IconButton of={X} label={s.close} onClick={() => leave(onClose)} className="-mr-2" /></header>;
}

/** Asks before anything that cannot be undone. With `phrase`, the name must be typed. */
export function Confirm({ title, text, action, phrase, stay, onYes, onClose }: { title: string; text: string; action: string; phrase?: string; /** What not doing it is called, when "cancel" would be unclear. */ stay?: string; onYes: () => unknown; onClose: () => void }) {
  const s = useS();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog label={title} onClose={onClose}>
      <form className="p-5" onSubmit={async (event) => { event.preventDefault(); setBusy(true); await onYes(); setBusy(false); onClose(); }}>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-2 text-muted">{text}</p>
        {phrase && <input autoFocus className="input mt-4 w-full" aria-label={text} value={typed} onChange={(event) => setTyped(event.target.value)} />}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" autoFocus={!!stay} onClick={onClose}>{stay ?? s.cancel}</button>
          <button className="btn btn-error" disabled={busy || (!!phrase && typed.trim() !== phrase)}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return <div className="mx-auto max-w-sm px-4 py-14 text-center"><p className="font-medium">{title}</p>{hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}{children && <div className="mt-4">{children}</div>}</div>;
}
export const Bone = ({ className = "" }: { className?: string }) => <div className={`skeleton rounded-field bg-base-300/60 ${className}`} />;
export function Rows({ count = 5 }: { count?: number }) {
  return <div className="space-y-2" aria-hidden="true">{Array.from({ length: count }, (_, index) => <Bone key={index} className="h-14 w-full rounded-box" />)}</div>;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-sm font-medium">{label}</span>{children}{hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}</label>;
}

/** A few choices side by side. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: IconNode }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[.5rem] bg-base-content/[.07] p-0.5">
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}
          className={`flex h-8 items-center gap-1.5 rounded-field px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150 max-md:h-10 ${options.length > 3 ? "max-md:px-2" : ""} ${value === option.value ? "bg-base-100 shadow-card dark:bg-base-content/[.16]" : "text-muted hover:text-base-content"}`}>
          {option.icon && <Icon of={option.icon} size={16} />}{option.label}
        </button>
      ))}
    </div>
  );
}

export function Select({ className = "", children, ...rest }: ComponentProps<"select">) {
  return <span className={`relative inline-flex ${className}`}><select {...rest} className="input w-full appearance-none pr-8">{children}</select><Icon of={ChevronDown} size={16} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted" /></span>;
}

export function Swatches({ value, onChange, label }: { value: string; onChange: (hue: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {HUES.map((hue) => <button key={hue} type="button" role="radio" aria-checked={value === hue} aria-label={hue} data-hue={hue} onClick={() => onChange(hue)}
        className={`tint-dot size-7 rounded-field max-md:size-10 ${value === hue ? "outline-2 outline-offset-2 outline-base-content" : ""}`} />)}
    </div>
  );
}

/** Where the browser does it, measuring by hand would only make a scrolled page jump. */
const sizesItself = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
/** Grows with its text. */
export function Grow({ value, onChange, className = "", inputRef, ...rest }: { inputRef?: React.RefObject<HTMLTextAreaElement | null> } & ComponentProps<"textarea">) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? own;
  useLayoutEffect(() => { const box = ref.current; if (!box || sizesItself) return; box.style.height = "0"; box.style.height = `${box.scrollHeight + 2}px`; }, [value]);
  return <textarea ref={ref} rows={1} value={value} onChange={onChange} className={`block w-full resize-none overflow-hidden [field-sizing:content] ${className}`} {...rest} />;
}
