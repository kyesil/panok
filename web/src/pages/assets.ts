import { readFileSync } from "node:fs";

type Manifest = Record<string, { file: string; imports?: string[] }>;
// The build puts the list of hashed files next to the server. While developing, Vite serves the sources under their own names.
const manifest: Manifest | null = import.meta.env.PROD ? JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8")) : null;

export const asset = (source: string) => (manifest ? `/${manifest[source]!.file}` : `/${source}`);

/** Everything a script imports, so the browser fetches it all at once instead of one level at a time. */
export function preloads(source: string, seen = new Set<string>()): string[] {
  for (const name of manifest?.[source]?.imports ?? []) if (!seen.has(name)) { seen.add(name); preloads(name, seen); }
  return [...seen].map(asset);
}
