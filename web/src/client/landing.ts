/** The travelling card of the public page: the step follows the scroll. */
const story = document.querySelector<HTMLElement>("[data-story]")!;
const done = story.querySelector("[data-done]")!;
const enter = story.querySelector<HTMLElement>("[data-enter]")!;
const lines = [...story.querySelectorAll<HTMLElement>("[data-line]")];
// Whoever asked for less motion gets the first scene as an ordinary page.
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!still) story.classList.add("moving");
let at = 0, queued = false;
const update = () => {
  queued = false;
  const room = story.offsetHeight - innerHeight;
  const next = still ? 0 : Math.max(0, Math.min(lines.length - 1, Math.floor(((scrollY - story.offsetTop) / room) * lines.length + 0.15)));
  document.body.classList.toggle("scrolled", scrollY > story.offsetTop + room);
  if (next === at) return;
  at = next;
  story.dataset.at = String(at);
  story.style.setProperty("--at", String(at));
  done.textContent = lines[at]!.dataset.doneText!;
  enter.inert = at !== 0;
};
addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
addEventListener("resize", update);
update();

// One film at a time.
const films = [...document.querySelectorAll<HTMLVideoElement>("[data-film]")];
for (const film of films) film.addEventListener("play", () => { for (const other of films) if (other !== film) other.pause(); });
export {};
