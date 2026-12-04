/** Song previews for the whole app: one plays at a time, and starting one stops the last.
 *  Previews are keyed by their API url, which is the same for every row showing that song.
 *  Each url gets its own audio element so a preview can be loaded ahead (`prime`) without
 *  interrupting the one playing. */
import { useCallback, useSyncExternalStore } from "react";

import { apiUrl } from "@/lib/api";

export type PreviewState = "idle" | "loading" | "playing" | "missing";
/** "blocked": the browser refused to start audio without a click (autoplay policy). */
export type PlayResult = "playing" | "blocked" | "failed";

/** Loaded previews kept around (oldest dropped first); a 30 s clip is about half a megabyte. */
const KEEP = 6;
const elements = new Map<string, HTMLAudioElement>();
let current: string | null = null;
let status: "idle" | "loading" | "playing" = "idle";
/** Bumped by every play/pause so a fade in progress stops touching the element. */
let fading = 0;
/** When each preview last failed to load. Tried again after a while: a failure is often a
 *  lookup that timed out, not a song without a preview. */
const failed = new Map<string, number>();
const RETRY_MS = 120_000;
const listeners = new Set<() => void>();

function missing(src: string): boolean {
  const at = failed.get(src);
  if (at === undefined) return false;
  if (Date.now() - at < RETRY_MS) return true;
  failed.delete(src);
  return false;
}

function emit() {
  for (const l of listeners) l();
}

function set(next: typeof status) {
  if (status === next) return;
  status = next;
  emit();
}

function element(src: string): HTMLAudioElement {
  const known = elements.get(src);
  if (known) {
    elements.delete(src); // most recently used goes last
    elements.set(src, known);
    return known;
  }
  const a = new Audio();
  a.preload = "none";
  // Events from an element that was dropped, or isn't the one playing, change nothing.
  const live = () => elements.get(src) === a;
  const mine = () => live() && current === src;
  a.addEventListener("playing", () => mine() && set("playing"));
  a.addEventListener("pause", () => mine() && set("idle"));
  a.addEventListener("ended", () => mine() && set("idle"));
  // The API answers 404 when there is no preview for the song. The broken element is
  // dropped so a later try starts fresh.
  a.addEventListener("error", () => {
    if (!live()) return;
    failed.set(src, Date.now());
    elements.delete(src);
    if (current === src) status = "idle";
    emit();
  });
  a.src = src;
  elements.set(src, a);
  for (const [s, old] of elements) {
    if (elements.size <= KEEP) break;
    if (s === current) continue;
    elements.delete(s);
    old.removeAttribute("src");
    old.load(); // aborts its download
  }
  return a;
}

export function trackPreview(trackId: string) {
  return apiUrl("/api/preview/track", { id: trackId });
}

/** The album's most popular song, which may not be one the user played. */
export function albumPreview(artist: string, album: string) {
  return apiUrl("/api/preview/album", { artist, album });
}

/** Have the server look up a preview a click is likely to ask for. A first lookup can take
 *  10-20 s on a slow connection; afterwards the server answers at once. No audio is fetched. */
export function warm(src: string) {
  if (missing(src) || elements.has(src)) return;
  void fetch(src, { redirect: "manual" }).catch(() => undefined);
}

/** Start loading a preview that is about to play, so it starts without the first lookup's
 *  delay. */
export function prime(src: string) {
  if (missing(src) || elements.has(src)) return;
  // The lookup also happens where the browser ignores preload (iOS, data saver).
  warm(src);
  const a = element(src);
  a.preload = "auto";
  a.load();
}

/** Play a preview, resuming it when it is the one already loaded. */
export async function play(src: string): Promise<PlayResult> {
  if (missing(src)) return "failed";
  fading++;
  if (current !== null && current !== src) {
    const prev = elements.get(current);
    prev?.pause();
    if (prev) {
      prev.currentTime = 0;
      prev.volume = 1;
    }
  }
  current = src;
  const a = element(src);
  a.volume = 1;
  a.preload = "auto";
  if (a.paused) set("loading");
  try {
    await a.play();
    return "playing";
  } catch (e) {
    if (current === src) set("idle");
    return e instanceof DOMException && e.name === "NotAllowedError" ? "blocked" : "failed";
  }
}

export function pause() {
  fading++;
  if (current !== null) elements.get(current)?.pause();
  set("idle");
}

/** Lower the playing preview to silence over `ms`, then pause it (an animation's ending). */
export function fadeOut(ms = 1200) {
  const a = current === null ? undefined : elements.get(current);
  if (!a || a.paused) return;
  const token = ++fading;
  const from = a.volume;
  const start = performance.now();
  const step = (now: number) => {
    if (token !== fading) return;
    // A frame's timestamp can be a little older than `start`, so clamp at both ends.
    const k = Math.min(1, Math.max(0, (now - start) / ms));
    a.volume = from * (1 - k);
    if (k < 1) requestAnimationFrame(step);
    else {
      a.pause();
      a.volume = 1;
      set("idle");
    }
  };
  requestAnimationFrame(step);
}

export function stop() {
  if (current === null) return;
  fading++;
  const a = elements.get(current);
  a?.pause();
  if (a) {
    a.currentTime = 0;
    a.volume = 1;
  }
  current = null;
  set("idle");
}

/** The preview that is loaded to play (playing or paused), if any. */
export function loaded(): string | null {
  return current;
}

export function stateOf(src: string): PreviewState {
  if (missing(src)) return "missing";
  return current === src ? status : "idle";
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePreview(src: string | null | undefined) {
  const state = useSyncExternalStore(
    subscribe,
    () => (src ? stateOf(src) : "missing"),
    () => "idle" as PreviewState,
  );
  const toggle = useCallback(() => {
    if (!src) return;
    if (stateOf(src) === "idle") void play(src);
    else pause();
  }, [src]);
  return { state, toggle };
}
