import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import app from "./app";

const server = new Hono();
server.use(serveStatic({
  root: fileURLToPath(new URL("../client", import.meta.url)),
  // File names under /assets change with their content, the rest keep theirs. The films are large, so a browser may keep them for a week.
  onFound: (path, c) => c.header("cache-control", /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : /[\\/]film[\\/]/.test(path) ? "public, max-age=604800" : "public, max-age=0"),
}));
server.all("*", (c) => app.fetch(c.req.raw));

// The libraries behind the API expect the platform's own Request and Response.
const running = serve({ fetch: server.fetch, port: Number(process.env.PORT) || 4321, hostname: process.env.HOST || "127.0.0.1", overrideGlobalObjects: false }, ({ address, port }) => console.log(`Panok is on http://${address}:${port}`));

// As the first process of a container Node gets no default handling of these signals.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => {
  running.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});
