import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import { useLocation } from "wouter";

DOMPurify.addHook("afterSanitizeAttributes", (node) => { if (node.tagName === "A") { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noreferrer"); } });
const escape = (text: string) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

/** People write Markdown, or plain text that happens to contain links. Mentions are stored as @[Name](id). */
export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const [, navigate] = useLocation();
  const html = useMemo(() => DOMPurify.sanitize(
    marked.parse(text.replace(/@\[([^\]]+)\]\((?:[0-9a-f-]{36}|panok)\)/g, (_, name: string) => `<mark>@${escape(name)}</mark>`), { async: false, breaks: true, gfm: true }),
    { FORBID_TAGS: ["style", "form", "input", "img", "video", "audio"], FORBID_ATTR: ["style", "class", "id"] },
  ), [text]);
  return <div className={`markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} onClick={(event) => {
    // The assistant links to cards; those open here instead of in a new tab.
    const link = (event.target as HTMLElement).closest("a");
    if (!link || event.ctrlKey || event.metaKey) return;
    const url = new URL(link.href);
    if (url.origin === location.origin && url.pathname.startsWith("/ui/")) { event.preventDefault(); navigate(url.pathname.slice(3) + url.search); }
  }} />;
}
