/** Music for the animated charts: the current #1's songs play while the animation runs. */
import { useEffect, useRef, useState } from "react";

import type { AnyRow } from "@/lib/api";
import {
  albumPreview,
  fadeOut,
  loaded,
  pause,
  play,
  stateOf,
  stop,
  trackPreview,
  warm,
} from "@/lib/preview";

/** Seconds a song plays before a new #1 may take over, so quick swaps at the top don't chop
 *  the music into one-second scraps. */
export const MIN_DWELL = 4;
/** Seconds before a long-reigning #1 moves on to its next song, so a reign isn't one loop. */
export const ROTATE = 12;

export interface Deck {
  key: string | null;
  src: string | null;
  /** Seconds the current song has played. */
  played: number;
  /** Per entity, the song to play next time it leads: a comeback gets a different song. */
  cursor: Map<string, number>;
}

export const newDeck = (): Deck => ({ key: null, src: null, played: 0, cursor: new Map() });

/** The song to switch to now, or null to keep the current one. Advances the leader's cursor. */
export function nextSong(
  deck: Deck,
  key: string,
  songs: string[],
  missing: (src: string) => boolean,
): string | null {
  const due =
    deck.src === null ||
    missing(deck.src) ||
    (key !== deck.key ? deck.played >= MIN_DWELL : songs.length > 1 && deck.played >= ROTATE);
  if (!due) return null;
  const start = deck.cursor.get(key) ?? 0;
  for (let j = 0; j < songs.length; j++) {
    const i = (start + j) % songs.length;
    const src = songs[i]!;
    if (missing(src)) continue;
    deck.cursor.set(key, (i + 1) % songs.length);
    return src === deck.src ? null : src;
  }
  return null;
}

/** An entity's songs as preview urls: the tracks it was played most for, or the track itself.
 *  An album without a known track falls back to its most popular song. */
export function songsOf(it: AnyRow, kind: string): string[] {
  const ids = (it.songs as string[] | undefined) ?? [];
  if (ids.length) return ids.map(trackPreview);
  return kind === "albums" && it.artist && it.name
    ? [albumPreview(it.artist as string, it.name as string)]
    : [];
}

const PREF = "rewind.chart-sound";

/**
 * Plays the leader's songs while `playing`. Yields when another preview starts (e.g. the other
 * chart was played) until this animation is paused and played again. Returns the sound toggle.
 */
export function useSoundtrack(
  playing: boolean,
  leader: AnyRow | null | undefined,
  items: AnyRow[],
  kind: string,
) {
  const [on, setOn] = useState(true);
  useEffect(() => setOn(localStorage.getItem(PREF) !== "off"), []);
  const deck = useRef(newDeck());
  const last = useRef<number | null>(null);
  const yielded = useRef(false);

  // Have the server look up each line's first song now: a first lookup can take seconds.
  useEffect(() => {
    // New data (another kind or period) starts the music over.
    const old = deck.current.src;
    if (old && loaded() === old) stop();
    deck.current = newDeck();
    last.current = null;
    for (const it of items) {
      const first = songsOf(it, kind)[0];
      if (first) warm(first);
    }
  }, [items, kind]);

  useEffect(() => {
    const d = deck.current;
    if (!playing || !on) {
      if (last.current !== null && d.src && loaded() === d.src) {
        // The animation reaching its end fades out; a pause or mute cuts at once.
        if (on) fadeOut();
        else pause();
      }
      last.current = null;
      return;
    }
    const now = performance.now();
    const resumed = last.current === null;
    if (resumed) yielded.current = false;
    else if (d.src && loaded() !== d.src) yielded.current = true;
    if (yielded.current) return;
    d.played += resumed ? 0 : (now - last.current!) / 1000;
    last.current = now;
    const next = leader ? nextSong(d, leader.k as string, songsOf(leader, kind), missingNow) : null;
    if (next && leader) {
      d.key = leader.k as string;
      d.src = next;
      d.played = 0;
      void play(next);
    } else if (d.src && (resumed || stateOf(d.src) === "idle")) {
      // Resume after a pause, or replay a clip that ran out before the animation did.
      void play(d.src);
    }
  });

  useEffect(
    () => () => {
      const src = deck.current.src;
      if (src && loaded() === src) stop();
    },
    [],
  );

  const toggle = () =>
    setOn((v) => {
      localStorage.setItem(PREF, v ? "off" : "on");
      return !v;
    });
  return { on, toggle };
}

const missingNow = (src: string) => stateOf(src) === "missing";
