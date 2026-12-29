import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { LANDING } from "../lib/landing";
import { LANG_COOKIE, pageLocale } from "../lib/locale";
import { PRIVACY } from "../lib/privacy";
import { db, t } from "../server/db";
import { env } from "../server/env";
import { authenticate } from "../server/services/auth";
import { readInvite } from "../server/services/workspaces";
import Auth from "../ui/Auth";
import { STRINGS } from "../ui/strings";
import { page } from "./document";
import { Landing } from "./landing";
import { Privacy } from "./privacy";

const COOKIE = "panok_session";
const pages = new Hono();

/** The form is drawn here and continued by src/client/auth.tsx, which needs the same props. */
function auth(title: string, props: ComponentProps<typeof Auth>) {
  return page({
    title, lang: props.locale, script: "src/client/auth.tsx",
    children: <>
      <div id="root" dangerouslySetInnerHTML={{ __html: renderToString(<Auth {...props} />) }} />
      <script id="props" type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify(props).replace(/</g, "\\u003c") }} />
    </>,
  });
}

// Pages name hashed files and may show who is signed in, so they are asked for again every time.
pages.use(async (c, next) => { await next(); c.header("cache-control", "private, no-cache"); });

/** The language of a public page. One picked with the link is remembered. */
function publicLocale(c: Context) {
  const lang = pageLocale(c.req.raw);
  if (c.req.query("lang") === lang) setCookie(c, LANG_COOKIE, lang, { sameSite: "Lax", secure: env.appUrl.startsWith("https:"), path: "/", maxAge: 365 * 86400 });
  c.header("vary", "accept-language, cookie");
  return lang;
}

pages.get("/", (c) => {
  const lang = publicLocale(c);
  return c.html(page({
    title: LANDING[lang].title, lang, index: { path: "/", description: LANDING[lang].description }, className: "landing",
    styles: ["src/styles/landing.css"], script: "src/client/landing.ts", children: <Landing lang={lang} known={!!getCookie(c, COOKIE)} />,
  }));
});

pages.get("/privacy", (c) => {
  const lang = publicLocale(c);
  return c.html(page({ title: `${PRIVACY[lang].title} · Panok`, lang, index: { path: "/privacy", description: PRIVACY[lang].description }, children: <Privacy lang={lang} /> }));
});

pages.get("/login", (c) => {
  const locale = pageLocale(c.req.raw);
  return c.html(auth(`${STRINGS[locale].signIn} · Panok`, { locale, view: "login", signup: env.allowSignup }));
});
pages.get("/forgot", (c) => {
  const locale = pageLocale(c.req.raw);
  return c.html(auth(`${STRINGS[locale].forgotTitle} · Panok`, { locale, view: "forgot" }));
});
pages.get("/reset/:token", (c) => {
  const locale = pageLocale(c.req.raw);
  c.header("referrer-policy", "no-referrer");
  return c.html(auth(`${STRINGS[locale].resetTitle} · Panok`, { locale, view: "reset", token: c.req.param("token") }));
});
pages.get("/invite/:token", async (c) => {
  const token = c.req.param("token");
  const invite = await readInvite(token).catch(() => null);
  const cookie = getCookie(c, COOKIE);
  const session = cookie ? await authenticate(cookie) : null;
  const [person] = session ? await db.select({ email: t.users.email }).from(t.users).where(eq(t.users.id, session.actor.userId)) : [];
  c.header("referrer-policy", "no-referrer");
  return c.html(auth("Panok", { locale: pageLocale(c.req.raw), view: "invite", token, invite, signedInAs: person?.email ?? null }));
});

/** One page for the whole app; the browser picks the screen from the address. */
pages.get("/ui/*", (c) => c.html(page({
  title: "Panok", lang: pageLocale(c.req.raw), styles: ["src/styles/app.css"], script: "src/client/app.tsx", children: <div id="root" />,
})));

export function missing(c: Context) {
  const tr = pageLocale(c.req.raw) === "tr";
  return c.html(page({
    title: tr ? "Sayfa bulunamadı · Panok" : "Page not found · Panok", lang: tr ? "tr" : "en",
    children: (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5">
        <img src="/mark.png" alt="" width="64" height="64" className="mb-6 size-14" />
        <h1 className="text-2xl font-semibold">{tr ? "Bu sayfa yok." : "This page does not exist."}</h1>
        <p className="mt-2 text-muted">{tr ? "Bağlantı eksik kopyalanmış ya da sayfa kaldırılmış olabilir." : "The link may be incomplete, or the page was removed."}</p>
        <a href="/ui/" className="btn btn-primary mt-6 w-fit">{tr ? "Panolarıma git" : "Go to my boards"}</a>
      </main>
    ),
  }), 404);
}

export default pages;
