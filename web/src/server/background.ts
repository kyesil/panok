import { waitUntil } from "@vercel/functions";

/** Runs work after the response. On Vercel the function is kept alive for it; elsewhere the process simply carries on. */
export function background(name: string, work: () => Promise<unknown>) {
  const promise = work().catch((error) => console.error(`[${name}]`, error));
  if (process.env.VERCEL) waitUntil(promise);
}
