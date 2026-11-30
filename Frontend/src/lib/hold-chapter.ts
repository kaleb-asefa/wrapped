import { createContext } from "react";

/** True once the reader jumps to a chapter. Lazy chapters passed on the way would otherwise load
 *  one by one around the target and keep shoving it, so a jump loads them all at once. */
export const LoadAllChapters = createContext(false);

const STOP_ON = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * Keep the element with `id` at the top of the viewport while the page above it settles.
 *
 * Explore chapters load lazily, so right after a jump to one, the chapters above it are short
 * placeholders that grow when their data arrives and push the target down. Fixed retry timers
 * fired before slow chapters loaded, so this re-aims on every page resize instead, until the
 * reader scrolls on their own or `ms` passes. Returns a function that stops holding.
 */
export function holdChapter(id: string, ms = 10_000): () => void {
  const target = document.getElementById(id);
  if (!target) return () => {};
  // Instant, not the page's smooth scrolling: each resize would cut a smooth scroll short and
  // restart it from wherever it had reached, so it never caught up with the moving target.
  const aim = () => target.scrollIntoView({ behavior: "instant" });
  aim();
  const ro = new ResizeObserver(aim);
  ro.observe(document.body);
  const stop = () => {
    ro.disconnect();
    clearTimeout(timer);
    STOP_ON.forEach((e) => window.removeEventListener(e, stop));
  };
  const timer = setTimeout(stop, ms);
  STOP_ON.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  return stop;
}
