/** Runs in <head> before the first paint, so a dark-mode reader never sees a white flash. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("panok-theme"),d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches);document.documentElement.dataset.theme=d?"panok-dark":"panok"}catch(e){document.documentElement.dataset.theme="panok"}})()`;

export type Theme = "system" | "light" | "dark";
export function applyTheme(theme: Theme) {
  try { if (theme === "system") localStorage.removeItem("panok-theme"); else localStorage.setItem("panok-theme", theme); } catch { /* private mode */ }
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "panok-dark" : "panok";
}
