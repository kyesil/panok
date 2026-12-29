/** The first words of a description as they read, without the marks that shape them. For the card's face, where two lines fit. */
export function brief(markdown: string, max = 240) {
  const text = markdown
    .replace(/@\[([^\]]+)\]\(([0-9a-f-]{36}|panok)\)/g, "@$1")
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1")
    .replace(/^\s*(`{3,}|~{3,}).*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/(\*\*|__|~~|`)(?=\S)(.*?\S)\1/g, "$2")
    .replace(/(^|[\s(])[*_](?=\S)([^*_\n]*\S)[*_](?=$|[\s).,;:!?])/gm, "$1$2")
    .replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
