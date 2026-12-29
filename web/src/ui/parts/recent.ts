import type { Prefs } from "../api";

/** What someone searched for and opened from the search, newest first. Kept with their other preferences, so the phone and the browser know the same. */
export type Found = { kind: "card" | "board" | "org"; id: string };
const WORDS = 10, OPENED = 15;
const listIn = (prefs: Prefs, key: string) => { const value = prefs[key]; return Array.isArray(value) ? value : []; };
const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");

export const searchedWords = (prefs: Prefs, workspace: string) => listIn(prefs, `searches:${workspace}`);
export const foundBefore = (prefs: Prefs, workspace: string) => listIn(prefs, `found:${workspace}`).flatMap<Found>((entry) => {
  const [kind, id] = entry.split(":");
  return id && (kind === "card" || kind === "board" || kind === "org") ? [{ kind, id }] : [];
});

export function rememberSearch(prefs: Prefs, workspace: string, text: string, opened: Found): Prefs {
  const word = text.trim().slice(0, 80), entry = `${opened.kind}:${opened.id}`;
  return {
    ...(word.length > 1 && { [`searches:${workspace}`]: [word, ...searchedWords(prefs, workspace).filter((old) => !same(old, word))].slice(0, WORDS) }),
    [`found:${workspace}`]: [entry, ...listIn(prefs, `found:${workspace}`).filter((old) => old !== entry)].slice(0, OPENED),
  };
}
export const forgetSearches = (workspace: string): Prefs => ({ [`searches:${workspace}`]: null, [`found:${workspace}`]: null });
