/** One audio element for the whole app, so starting a song preview anywhere stops the last.
 *  Previews are keyed by their API url, which is the same for every row showing that song. */
import { useCallback, useSyncExternalStore } from "react";

import { apiUrl } from "@/lib/api";

export type PreviewState = "idle" | "loading" | "playing" | "missing";
/** "blocked": the browser refused to start audio without a click (autoplay policy). */
export type PlayResult = "playing" | "blocked" | "failed";

let audio: HTMLAudioElement | null = null;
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

function element(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = "none";
  a.addEventListener("playing", () => set("playing"));
  a.addEventListener("pause", () => set("idle"));
  a.addEventListener("ended", () => set("idle"));
  // The API answers 404 when Deezer has no preview for the song.
  a.addEventListener("error", () => {
    if (current) missing.add(current);
    status = "idle";
    emit();
  });
  audio = a;
  return a;
}

export function trackPreview(trackId: string) {
  return apiUrl("/api/preview/track", { id: trackId });
}

/** The album's most popular song, which may not be one the user played. */
export function albumPreview(artist: string, album: string) {
  return apiUrl("/api/preview/album", { artist, album });
}

/** Play a preview, resuming it when it is already the loaded one. */
export async function play(src: string): Promise<PlayResult> {
  if (missing.has(src)) return "failed";
  const a = element();
  if (current !== src) {
    current = src;
    a.src = src;
  }
  if (status !== "playing") set("loading");
  try {
    await a.play();
    return "playing";
  } catch (e) {
    if (current === src) set("idle");
    return e instanceof DOMException && e.name === "NotAllowedError" ? "blocked" : "failed";
  }
}

export function pause() {
  audio?.pause();
  set("idle");
}

export function stop() {
  if (!audio || current === null) return;
  audio.pause();
  audio.removeAttribute("src");
  current = null;
  set("idle");
}

/** The preview that is loaded (playing or paused), if any. */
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
