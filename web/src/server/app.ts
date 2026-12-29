import { Hono } from "hono";
import pages, { missing } from "../pages";
import api from "./api";
import { env } from "./env";
import { fault } from "./faults";
import { appleLinks, assetLinks } from "./links";

/** The whole site: API, link proofs for the phones, and pages. Development, `pnpm start` and Vercel all serve this. */
const app = new Hono({ strict: false });
app.all("/api/*", (c) => api.fetch(c.req.raw));
app.get("/.well-known/assetlinks.json", () => assetLinks());
app.get("/.well-known/apple-app-site-association", () => appleLinks());
// Where ChatGPT sends the browser back to when Panok runs on the same machine: over to the address the person is signed in at.
app.get("/auth/callback", (c) => c.redirect(`${env.appUrl}/ui/profile/chatgpt${new URL(c.req.url).search}`));
app.route("/", pages);
app.notFound(missing);
app.onError((error, c) => { fault("page", error, `${c.req.method} ${c.req.path}`); return c.text("Something went wrong", 500); });
export default app;
