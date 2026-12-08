/** Music for the animated charts: the current #1's songs play while the animation runs. */
import { useEffect, useRef, useState } from "react";

import type { AnyRow } from "@/lib/api";
import {
  albumPreview,
  fadeOut,
  loaded,
  pause,
  play,
  prime,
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

/** Periods ahead to scan for the next #1: about 4 s at 1×, enough to download a clip. */
export const LOOKAHEAD = 6;

/** The song an entity would play if it took the lead now (its cursor's next playable song). */
function peek(deck: Deck, it: AnyRow, kind: string, missing: (src: string) => boolean) {
  const songs = songsOf(it, kind);
  const start = deck.cursor.get(it.k as string) ?? 0;
  for (let j = 0; j < songs.length; j++) {
    const src = songs[(start + j) % songs.length]!;
    if (!missing(src)) return src;
  }
  return null;
}

/**
 * Songs to download now because they are about to play, most urgent first: the song of the
 * next new #1 within `ahead` (leaders of the coming periods, in order), then the current #1's
 * next song for when its reign rotates. Downloading these early makes a switch start at once
 * instead of after a lookup and download (measured 150-1100 ms of silence, seconds on a slow
 * connection).
 */
export function upcomingSongs(
  deck: Deck,
  leader: AnyRow | undefined,
  ahead: (AnyRow | undefined)[],
  kind: string,
  missing: (src: string) => boolean,
): string[] {
  const out: string[] = [];
  const add = (src: string | null) => {
    if (src && src !== deck.src && !out.includes(src)) out.push(src);
  };
  const next = ahead.find((it) => it && it.k !== (deck.key ?? leader?.k));
  if (next) add(peek(deck, next, kind, missing));
  if (leader && leader.k === deck.key) add(peek(deck, leader, kind, missing));
  return out;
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

/** An entity's songs for the moment `period`, best first: what the user played most of it in
 *  that period, then in the periods nearest it (earlier first), then its all-time favourites. */
export function songsAround(it: AnyRow, kind: string, period: number): string[] {
  const per = (it.period_songs as string[][] | undefined) ?? [];
  const out = new Set<string>();
  const add = (ids: string[] | undefined) => ids?.forEach((id) => out.add(trackPreview(id)));
  for (let d = 0; d < per.length; d++) {
    add(per[period - d]);
    if (d) add(per[period + d]);
  }
  for (const src of songsOf(it, kind)) out.add(src);
  return [...out];
}

/** A song in the exported video: `src` plays from its start (looping) between the times. */
export interface Cue {
  src: string;
  start: number;
  end: number;
}

/**
 * The soundtrack of the exported video. `leaderAt(frame)` is the #1 shown at a frame, and
 * `periodAt(frame)` the period the chart is at.
 *
 * The page decides as it plays, so a new #1's song can only start once the current one has
 * played MIN_DWELL, which leaves the music seconds behind the chart. The video knows the whole
 * race up front: each song starts the moment its #1 takes the lead, and a reign too short to
 * hear is skipped instead (the song before plays on). The final #1 always gets its song.
 *
 * Each song is what the user was playing of the #1 at that point of the race (`songsAround`),
 * skipping songs the video has already played until the #1 has none left.
 */
export function planSoundtrack(
  frames: number,
  fps: number,
  leaderAt: (frame: number) => AnyRow | undefined,
  periodAt: (frame: number) => number,
  kind: string,
  missing: (src: string) => boolean,
): Cue[] {
  const reigns: { it: AnyRow; start: number; end: number }[] = [];
  for (let f = 0; f < frames; f++) {
    const it = leaderAt(f);
    const last = reigns.at(-1);
    if (last && (!it || it.k === last.it.k)) last.end = (f + 1) / fps;
    else if (it) reigns.push({ it, start: f / fps, end: (f + 1) / fps });
  }
  const kept: typeof reigns = [];
  reigns.forEach((r, i) => {
    const prev = kept.at(-1);
    const short = r.end - r.start < MIN_DWELL && i < reigns.length - 1;
    if (prev && (short || r.it.k === prev.it.k)) prev.end = r.end;
    else kept.push({ ...r });
  });
  // A short opening reign goes to the next #1 instead, rather than a scrap of song.
  if (kept.length > 1 && kept[0]!.end - kept[0]!.start < MIN_DWELL) {
    kept[1]!.start = kept[0]!.start;
    kept.shift();
  }
  // The music starts with the video, even while the first rows are still rising into place.
  if (kept[0]) kept[0].start = 0;

  const cues: Cue[] = [];
  const lastPlayed = new Map<string, number>();
  const songAt = (it: AnyRow, t: number) => {
    const frame = Math.min(frames - 1, Math.round(t * fps));
    const options = songsAround(it, kind, periodAt(frame)).filter((s) => !missing(s));
    // A fresh song if there is one, else the one heard longest ago.
    return (
      options.find((s) => !lastPlayed.has(s)) ??
      options.reduce<string | undefined>(
        (a, s) => (a === undefined || lastPlayed.get(s)! < lastPlayed.get(a)! ? s : a),
        undefined,
      )
    );
  };
  for (const { it, start, end } of kept) {
    if (!songAt(it, start)) {
      // Nothing to play for this #1: the song before plays on.
      const last = cues.at(-1);
      if (last) last.end = end;
      continue;
    }
    for (let t = start; t < end;) {
      // A long reign moves on every ROTATE s, but never into a scrap at its end.
      const until = end - t >= ROTATE + MIN_DWELL ? t + ROTATE : end;
      const src = songAt(it, t)!;
      lastPlayed.set(src, t);
      const last = cues.at(-1);
      if (last && last.src === src && last.end === t) last.end = until;
      else cues.push({ src, start: t, end: until });
      t = until;
    }
  }
  return cues;
}

const PREF = "rewind.chart-sound";

/**
 * Plays the leader's songs while `playing`. Yields when another preview starts (e.g. the other
 * chart was played) until this animation is paused and played again. Returns the sound toggle.
 *
 * `leaderAt(i)` is the #1 at period `i`; the animation is at `progress` of `length` periods.
 */
export function useSoundtrack(
  playing: boolean,
  progress: number,
  length: number,
  leaderAt: (period: number) => AnyRow | undefined,
  items: AnyRow[],
  kind: string,
) {
  const [on, setOn] = useState(true);
  useEffect(() => setOn(localStorage.getItem(PREF) !== "off"), []);
  const deck = useRef(newDeck());
  const last = useRef<number | null>(null);
  const yielded = useRef(false);
  const lookedAt = useRef({ at: -1, src: null as string | null });
  const at = Math.min(Math.max(0, length - 1), Math.round(progress));
  const leader = leaderAt(at);

  // Have the server look up each line's first song now: a first lookup can take seconds.
  useEffect(() => {
    // New data (another kind or period) starts the music over.
    const old = deck.current.src;
    if (old && loaded() === old) stop();
    deck.current = newDeck();
    last.current = null;
    lookedAt.current = { at: -1, src: null };
    for (const it of items) {
      const first = songsOf(it, kind)[0];
      if (first) warm(first);
    }
  }, [items, kind]);

  // Download the opening song while the chart is on screen, so the first Play isn't silent.
  useEffect(() => {
    const first = leaderAt(0);
    const src = on && first ? peek(newDeck(), first, kind, missingNow) : null;
    if (src) prime(src);
  }, [leaderAt, kind, on]);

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
    // Re-plan downloads when the period or the song changes, not on every frame.
    if (lookedAt.current.at !== at || lookedAt.current.src !== d.src) {
      lookedAt.current = { at, src: d.src };
      const ahead = Array.from({ length: LOOKAHEAD }, (_, j) =>
        at + 1 + j < length ? leaderAt(at + 1 + j) : undefined,
      );
      for (const src of upcomingSongs(d, leader, ahead, kind, missingNow)) prime(src);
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
