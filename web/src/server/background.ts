import { waitUntil } from "@vercel/functions";
import { fault } from "./faults";

/** Runs work after the response. On Vercel the function is kept alive for it; elsewhere the process simply carries on. */
export function background(name: string, work: () => Promise<unknown>) {
  const promise = work().catch((error) => fault(name, error));
  if (process.env.VERCEL) waitUntil(promise);
}
