import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { getRequestListener } from "@hono/node-server";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const vercel = !!process.env.VERCEL;

/** `pnpm dev`: Vite serves the sources, everything else goes to the same Hono app that runs in production. */
const site: Plugin = {
  name: "panok-site",
  configureServer: (server) => () => {
    server.middlewares.use(getRequestListener(async (request) => {
      const { default: app } = await server.ssrLoadModule("/src/server/app.ts");
      const response: Response = await app.fetch(request);
      if (!response.headers.get("content-type")?.startsWith("text/html")) return response;
      return new Response(await server.transformIndexHtml(new URL(request.url).pathname, await response.text()), response);
    }, { overrideGlobalObjects: false }));
  },
};

/** Vercel's Build Output API: files as they are, and one function for the rest. */
async function writeVercelOutput() {
  const out = ".vercel/output", fn = `${out}/functions/server.func`;
  await rm(out, { recursive: true, force: true });
  await mkdir(fn, { recursive: true });
  await cp("dist/client", `${out}/static`, { recursive: true });
  await cp("dist/server", fn, { recursive: true });
  await writeFile(`${fn}/.vc-config.json`, JSON.stringify({ runtime: `nodejs${process.versions.node.split(".")[0]}.x`, handler: "vercel.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 120 }));
  await writeFile(`${out}/config.json`, JSON.stringify({ version: 3, routes: [
    { src: "^/assets/.*$", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
    { handle: "filesystem" },
    { src: "^/.*$", dest: "server" },
  ] }));
}

export default defineConfig(({ command }) => ({
  appType: "custom",
  plugins: [react(), tailwindcss(), site],
  server: { host: "127.0.0.1", port: 4321, strictPort: true },
  environments: {
    client: {
      build: {
        outDir: "dist/client", manifest: true,
        rolldownOptions: { input: ["src/client/app.tsx", "src/client/auth.tsx", "src/client/landing.ts", "src/styles/base.css", "src/styles/app.css", "src/styles/landing.css"] },
      },
    },
    ssr: {
      // The built server carries its libraries with it, so it runs without node_modules. These two are optional extras we do not use.
      ...(command === "build" && { resolve: { noExternal: true as const, external: ["pg-native", "@react-email/render"] }, define: { "process.env.NODE_ENV": '"production"' } }),
      build: {
        outDir: "dist/server", copyPublicDir: false,
        rolldownOptions: { input: vercel ? ["src/server/vercel.ts"] : ["src/server/node.ts", "scripts/setup.ts"], output: { entryFileNames: "[name].mjs", chunkFileNames: "[name]-[hash].mjs" } },
      },
    },
  },
  builder: {
    async buildApp(builder) {
      await builder.build(builder.environments.client!);
      await builder.build(builder.environments.ssr!);
      // The server needs the names of the hashed files; visitors do not.
      await writeFile("dist/server/manifest.json", await readFile("dist/client/.vite/manifest.json"));
      await rm("dist/client/.vite", { recursive: true });
      if (vercel) await writeVercelOutput();
      // dist/ is then complete: `node server/setup.mjs && node server/node.mjs` inside it is all a server needs.
      else { await rm("dist/drizzle", { recursive: true, force: true }); await cp("drizzle", "dist/drizzle", { recursive: true }); }
    },
  },
}));
