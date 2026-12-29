import { createRoot } from "react-dom/client";
import App from "../ui/App";
import { api, ApiError } from "../ui/api";

/** Tells the server about a fault of ours, once per message, so that nobody has to describe it. */
const told = new Set<string>();
function tell(error: unknown, message?: string) {
  // What the server refused is known there. Faults of browser extensions are not ours.
  if (error instanceof ApiError || told.size > 5) return;
  const text = error instanceof Error ? `${error.name}: ${error.message}` : message ?? String(error), stack = error instanceof Error ? error.stack : undefined;
  if (told.has(text) || /ResizeObserver loop|^Script error|dynamically imported module|AbortError/.test(text) || /extension:\/\//.test(stack ?? "")) return;
  told.add(text);
  void api("POST", "/me/faults", { message: text.slice(0, 2000) || "?", stack: stack?.slice(0, 10_000), place: location.pathname.slice(0, 500) }).catch(() => {});
}
addEventListener("error", (event) => tell(event.error, event.message));
addEventListener("unhandledrejection", (event) => tell(event.reason));

createRoot(document.getElementById("root")!).render(<App />);
