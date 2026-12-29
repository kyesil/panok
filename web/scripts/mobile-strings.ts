/** Writes the phone app's wording from the web app's, so the two never drift: `node scripts/mobile-strings.ts`. */
import { writeFileSync } from "node:fs";
import { STRINGS } from "../src/ui/strings.ts";

const quote = (text: string) => `'${text.replace(/[\\'$]/g, "\\$&").replace(/\n/g, "\\n")}'`;
function flatten(value: unknown, path: string, out: string[]) {
  if (typeof value === "string") out.push(`    ${quote(path)}: ${quote(value)},`);
  else if (typeof value === "function") flatten((value as (...args: string[]) => string)("{0}", "{1}"), path, out);
  else for (const [key, inner] of Object.entries(value as object)) flatten(inner, path ? `${path}.${key}` : key, out);
}
const body = Object.entries(STRINGS).map(([locale, strings]) => { const out: string[] = []; flatten(strings, "", out); return `  '${locale}': {\n${out.join("\n")}\n  },`; }).join("\n");
writeFileSync(new URL("../../mobile/lib/core/strings.g.dart", import.meta.url), `// Generated from web/src/ui/strings.ts by web/scripts/mobile-strings.ts. Do not edit.\nconst webStrings = <String, Map<String, String>>{\n${body}\n};\n`);
