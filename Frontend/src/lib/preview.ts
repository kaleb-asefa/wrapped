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
const missing = new Set<string>();
const listeners = new Set<() => void>();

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
  // The API answers 404 when Deezer has no preview for the song.
  a.addEventListener("error", () => {
    if (!live()) return;
    missing.add(src);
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

/** Start loading a preview that is about to play, so it starts without the first lookup's
 *  delay (several seconds). */
export function prime(src: string) {
  if (missing.has(src) || elements.has(src)) return;
  // Resolves the song on the server even where the browser ignores preload (iOS, data saver).
  void fetch(src, { redirect: "manual" }).catch(() => undefined);
  const a = element(src);
  a.preload = "auto";
  a.load();
}

/** Play a preview, resuming it when it is the one already loaded. */
export async function play(src: string): Promise<PlayResult> {
  if (missing.has(src)) return "failed";
  if (current !== null && current !== src) {
    const prev = elements.get(current);
    prev?.pause();
    if (prev) prev.currentTime = 0;
  }
  current = src;
  const a = element(src);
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
  if (current !== null) elements.get(current)?.pause();
  set("idle");
}

export function stop() {
  if (current === null) return;
  const a = elements.get(current);
  a?.pause();
  if (a) a.currentTime = 0;
  current = null;
  set("idle");
}

/** The preview that is loaded to play (playing or paused), if any. */
export function loaded(): string | null {
  return current;
}

export function stateOf(src: string): PreviewState {
  if (missing.has(src)) return "missing";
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
