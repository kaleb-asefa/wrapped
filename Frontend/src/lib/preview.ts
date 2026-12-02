/** One audio element for the whole app, so starting a song preview anywhere stops the last. */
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

export function previewSrc(trackId: string) {
  return apiUrl("/api/preview/track", { id: trackId });
}

/** Play a track's preview, resuming it when it is already the loaded one. */
export async function play(trackId: string): Promise<PlayResult> {
  if (missing.has(trackId)) return "failed";
  const a = element();
  if (current !== trackId) {
    current = trackId;
    a.src = previewSrc(trackId);
  }
  if (status !== "playing") set("loading");
  try {
    await a.play();
    return "playing";
  } catch (e) {
    if (current === trackId) set("idle");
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

/** The track whose preview is loaded (playing or paused), if any. */
export function loaded(): string | null {
  return current;
}

export function stateOf(trackId: string): PreviewState {
  if (missing.has(trackId)) return "missing";
  return current === trackId ? status : "idle";
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePreview(trackId: string | null | undefined) {
  const state = useSyncExternalStore(
    subscribe,
    () => (trackId ? stateOf(trackId) : "missing"),
    () => "idle" as PreviewState,
  );
  const toggle = useCallback(() => {
    if (!trackId) return;
    if (stateOf(trackId) === "idle") void play(trackId);
    else pause();
  }, [trackId]);
  return { state, toggle };
}
