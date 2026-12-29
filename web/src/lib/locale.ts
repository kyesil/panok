import type { Locale } from "./describe";

/** The language picked with the link on the public page. The browser reads it too, so it is not httpOnly. */
export const LANG_COOKIE = "panok_lang";
export const pickedLocale = (cookies: string | null): Locale | undefined => cookies?.match(/(?:^|;\s*)panok_lang=(tr|en)(?:;|$)/)?.[1] as Locale | undefined;

/** The language of pages drawn before anyone has signed in: the one picked, else the browser's. Turkish unless it clearly prefers something else. */
export function pageLocale(request: Request): Locale {
  const asked = new URL(request.url).searchParams.get("lang");
  if (asked === "tr" || asked === "en") return asked;
  const picked = pickedLocale(request.headers.get("cookie"));
  if (picked) return picked;
  const first = request.headers.get("accept-language")?.split(",")[0]?.trim().toLowerCase();
  return !first || first.startsWith("tr") || first === "*" ? "tr" : "en";
}
