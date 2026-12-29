import { strFromU8, unzipSync } from "fflate";
import { getDocumentProxy } from "unpdf";

/** Enough for several hundred pages; what is beyond is not kept. */
const MOST = 1_500_000;
const PLAIN = /\.(txt|md|markdown|csv|tsv|log|json|xml|ya?ml|ini|html?|sql|srt|geojson|gpx|kml)$/i;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string) => text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
  if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
});
const strip = (xml: string) => decode(xml.replace(/<[^>]*>/g, ""));

/** The named parts of an Office file. Its own sizes are checked first: a small file can claim to hold a very large one. */
function parts(bytes: Uint8Array, wanted: RegExp) {
  let room = 120_000_000;
  const files = unzipSync(bytes, { filter: (file) => wanted.test(file.name) && (room -= file.originalSize) > 0 });
  return new Map(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}
const numbered = (names: Iterable<string>) => [...names].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

const paragraphs = (xml: string, end: RegExp) => strip(xml.replace(/<(?:w:tab|text:tab)\s*\/>/g, "\t").replace(/<(?:w:br|a:br|text:line-break)\b[^>]*>/g, "\n").replace(/<text:s\b[^>]*>/g, " ").replace(/<\/(?:w:tc|table:table-cell)>/g, "\t").replace(end, "\n"));

const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
/** Built-in and custom formats that show a number as a day or an hour. */
function dateStyles(xml: string) {
  const custom = new Set<string>();
  for (const [tag] of xml.matchAll(/<numFmt\b[^>]*>/g)) if (/[dmyh]/i.test(decode(attribute(tag, "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""))) custom.add(attribute(tag, "numFmtId") ?? "");
  const cells = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  return [...cells.matchAll(/<xf\b[^>]*>/g)].map(([tag]) => { const id = attribute(tag, "numFmtId") ?? "0"; return custom.has(id) || (+id >= 14 && +id <= 22) || (+id >= 45 && +id <= 47); });
}
const excelDate = (value: number) => new Date(Math.round((value - 25569) * 86_400) * 1000).toISOString().replace("T", " ").replace(/( 00:00)?:\d\d\.\d+Z$/, "");

function sheets(bytes: Uint8Array) {
  const all = parts(bytes, /^xl\/(workbook\.xml|styles\.xml|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/);
  const shared = [...(all.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, inner]) => strip(inner!.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "")));
  const dates = dateStyles(all.get("xl/styles.xml") ?? "");
  const names = [...(all.get("xl/workbook.xml") ?? "").matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => decode(attribute(tag, "name") ?? ""));
  const out: string[] = [];
  let size = 0;
  for (const [index, name] of numbered([...all.keys()].filter((key) => key.startsWith("xl/worksheets/"))).entries()) {
    out.push(`# ${names[index] ?? `Sheet ${index + 1}`}`);
    for (const [, row] of all.get(name)!.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const [, tag, inner] of row!.matchAll(/<c\b((?:[^>/]|\/(?!>))*)>([\s\S]*?)<\/c>/g)) {
        const type = attribute(tag!, "t"), value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner!)?.[1];
        const text = type === "s" ? shared[Number(value)] ?? "" : type === "inlineStr" ? strip(inner!) : type === "b" ? (value === "1" ? "TRUE" : "FALSE")
          : value === undefined ? "" : !type && dates[Number(attribute(tag!, "s") ?? -1)] && Number.isFinite(+value) && +value < 2_958_466 ? excelDate(+value) : decode(value);
        // Empty cells are left out of the file, so the letter says which column this is.
        const letters = /^[A-Z]+/.exec(attribute(tag!, "r") ?? "")?.[0];
        const at = letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
        if (at < 500) { while (cells.length < at) cells.push(""); cells.push(text.replace(/\s+/g, " ")); }
      }
      if (cells.some(Boolean)) { const line = cells.join("\t"); out.push(line); size += line.length; }
      if (size > MOST) return out.join("\n");
    }
  }
  return out.join("\n");
}

async function pdf(bytes: Uint8Array) {
  const document = await getDocumentProxy(new Uint8Array(bytes));
  try {
    let text = "";
    for (let page = 1; page <= document.numPages && text.length < MOST; page++) {
      const { items } = await (await document.getPage(page)).getTextContent();
      const words = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "")).join("").replace(/[ \t]+/g, " ").trim();
      if (words) text += `[${page}/${document.numPages}]\n${words}\n\n`;
    }
    return text;
  } finally { await document.loadingTask.destroy(); }
}

/** What is written in a file, as plain text. Null when it holds none that can be read here: pictures, scans, drawings, old Office files. */
export async function textOf(name: string, mime: string, bytes: Uint8Array): Promise<string | null> {
  const kind = /\.([a-z\d]+)$/i.exec(name)?.[1]?.toLowerCase();
  let text: string | undefined;
  if (kind === "pdf" || mime === "application/pdf") text = await pdf(bytes);
  else if (kind === "docx") text = [...parts(bytes, /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/)].sort(([a], [b]) => Number(b.includes("document")) - Number(a.includes("document"))).map(([, xml]) => paragraphs(xml, /<\/w:p>/g)).join("\n");
  else if (kind === "xlsx" || kind === "xlsm") text = sheets(bytes);
  else if (kind === "pptx") { const all = parts(bytes, /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/); text = numbered(all.keys()).map((key) => `# ${/\d+/.exec(key)![0]}${key.includes("notes") ? " (notes)" : ""}\n${paragraphs(all.get(key)!, /<\/a:p>/g)}`).join("\n"); }
  else if (kind === "odt" || kind === "ods" || kind === "odp") text = paragraphs(parts(bytes, /^content\.xml$/).get("content.xml") ?? "", /<\/(?:text:p|text:h|table:table-row)>/g);
  else if (PLAIN.test(name) || (mime.startsWith("text/") && !kind)) {
    // Older Turkish Windows files are not UTF-8.
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1254").decode(bytes); }
  }
  // PostgreSQL does not take the null character.
  const clean = text?.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MOST);
  return clean || null;
}
