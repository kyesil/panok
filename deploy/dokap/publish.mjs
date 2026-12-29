// Sends web/dist (made by "pnpm build") to Panok's Dokap instance as a new version and follows the job.
//   node --env-file=<file with DOKAP_URL and DOKAP_TOKEN> deploy/dokap/publish.mjs
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { DOKAP_URL, DOKAP_TOKEN, DOKAP_INSTANCE = "panok" } = process.env;
if (!DOKAP_URL || !DOKAP_TOKEN) throw new Error("DOKAP_URL and DOKAP_TOKEN are needed.");
const web = fileURLToPath(new URL("../../web/", import.meta.url));
if (!existsSync(web + "dist/server/node.mjs")) throw new Error("Run pnpm build in web/ first.");

async function dokap(path, init = {}) {
  const res = await fetch(new URL(path, DOKAP_URL), { ...init, headers: { ...init.headers, authorization: `Bearer ${DOKAP_TOKEN}` } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const archive = execFileSync("tar", ["-czf", "-", "-C", "dist", "."], { cwd: web, maxBuffer: 2 ** 28 });
console.log(`Sending ${(archive.length / 1e6).toFixed(1)} MB to ${DOKAP_INSTANCE}`);
const { jobId } = await dokap(`/api/managed/${DOKAP_INSTANCE}/site?kind=node`, { method: "POST", headers: { "content-type": "application/gzip" }, body: archive });

for (let shown = 0; ; await new Promise((r) => setTimeout(r, 1500))) {
  const job = await dokap(`/api/jobs/${jobId}`);
  for (const line of job.lines.slice(shown)) console.log(line);
  shown = job.lines.length;
  if (job.status === "running") continue;
  if (job.status !== "ok") process.exitCode = 1;
  break;
}
