import { describeActivity } from "../../lib/describe";
import type { Activity } from "../api";
import { useLocale, useOpenCard, useWs } from "../data";
import { Avatar } from "./base";
import { ago, fullDate } from "./dates";

/** One thing that happened, and the card it happened on. */
export function ActivityRow({ item }: { item: Activity }) {
  const locale = useLocale();
  const { board } = useWs();
  const { open } = useOpenCard();
  const what = describeActivity(locale, item.type, item.data);
  return (
    <li><button type="button" className="flex w-full gap-2.5 rounded-field px-2 py-2 text-left text-sm hover:bg-base-content/[.05]" onClick={() => open(item.cardId)}>
      {item.actorId ? <Avatar id={item.actorId} name={item.actor ?? "?"} size={24} /> : <img src="/mark.png" alt="" className="size-6 shrink-0" />}
      <span className="min-w-0 flex-1"><span className="line-clamp-2"><span className="font-medium">{item.actor?.split(" ")[0] ?? "Panok"}</span> {item.type === "comment.added" ? `“${what}”` : what}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted"><span data-hue={board(item.boardId ?? "")?.color} className="tint-dot size-2 shrink-0 rounded-[3px]" /><span className="truncate">{item.cardTitle}</span><time dateTime={item.createdAt} title={fullDate(locale, item.createdAt)} className="shrink-0">{ago(locale, item.createdAt)}</time></span></span>
    </button></li>
  );
}
