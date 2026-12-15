/** Loads everything the share deck draws (rewind-v2's deckData, on this app's API). Requests
 *  go through the query cache with the same keys as `useApi`, so other pages share them. */
import type { QueryClient } from "@tanstack/react-query";

import { api, imgSrc, type AnyRow, type PlayedData } from "@/lib/api";

import type { DeckData, DeckItem, HeatDay, Recap } from "./types";

/** Two plays of a song in one day is no obsession: below this the card is left out. */
export const OBSESSION_MIN = 3;
/** The all-time deck skips years with fewer active days, like the first days of an export. */
export const RECAP_MIN_DAYS = 30;

type Params = Record<string, string | number>;

function fetchApi<T>(qc: QueryClient, path: string, params: Params): Promise<T> {
  return qc.fetchQuery({
    queryKey: [path, params],
    queryFn: () => api<T>(path, { params }),
    staleTime: 5 * 60 * 1000,
  });
}

async function safe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

/** Day intensity 0–4 from quartiles of the active days' stream counts, so the colour ramp
 *  adapts to each listener (rewind-v2's heatmap_thresholds / heatmap_level). */
export function heatLevels(days: { date: string; streams: number }[]): HeatDay[] {
  const ordered = days
    .map((d) => d.streams)
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const n = ordered.length;
  const bounds = n
    ? [0.25, 0.5, 0.75].map((p) => ordered[Math.min(n - 1, Math.floor(p * n))]!)
    : [];
  const level = (c: number) => {
    if (c <= 0) return 0;
    if (!bounds.length) return 1;
    const i = bounds.findIndex((b) => c <= b);
    return i === -1 ? 4 : i + 1;
  };
  return days.map((d) => ({ date: String(d.date).slice(0, 10), level: level(d.streams) }));
}

function item(r: AnyRow | null | undefined): DeckItem | null {
  if (!r) return null;
  return {
    name: r.name ?? "—",
    artist: r.artist ?? null,
    minutes: r.minutes ?? null,
    streams: r.streams ?? null,
    plays: r.plays ?? r.value ?? null,
    picked: r.picked ?? null,
    image: r.image ?? null,
    trackId: r.track_id ?? null,
    date: r.date ?? null,
  };
}

const top = async (qc: QueryClient, kind: string, period: string) =>
  ((await safe(fetchApi<AnyRow>(qc, `/api/top/${kind}`, { period, limit: 5 })))?.items ?? [])
    .map(item)
    .filter((x: DeckItem | null): x is DeckItem => x !== null);

async function loadRecap(qc: QueryClient, year: number): Promise<Recap | null> {
  const period = String(year);
  const [ov, sup] = await Promise.all([
    safe(fetchApi<AnyRow>(qc, "/api/overview", { period })),
    safe(fetchApi<AnyRow[]>(qc, "/api/superlatives", { period })),
  ]);
  if (!ov?.daily?.length) return null;
  const t = ov.totals ?? {};
  const loyal = sup?.find((c) => c.id === "never_skipped")?.items?.[0];
  return {
    year,
    heat: {
      year,
      active_days: t.active_days ?? 0,
      total_streams: t.streams ?? 0,
      total_minutes: t.minutes ?? 0,
      days: heatLevels(ov.daily),
    },
    artist: item(ov.top?.artist),
    track: item(ov.top?.track),
    album: item(ov.top?.album),
    genre: item(ov.top?.genre),
    loyal: item(loyal),
  };
}

/** Years that get a recap card: every year for all time, newest first; the year itself for a
 *  year. */
export function recapYears(period: string, years: readonly number[]): number[] {
  if (period === "all") return [...years].sort((a, b) => b - a);
  return /^\d{4}$/.test(period) && years.includes(Number(period)) ? [Number(period)] : [];
}

export async function loadDeckData(
  qc: QueryClient,
  period: string,
  label: string,
  years: readonly number[],
): Promise<DeckData | null> {
  const [artists, tracks, albums, genres] = await Promise.all(
    ["artists", "tracks", "albums", "genres"].map((k) => top(qc, k, period)),
  );
  if (!artists?.length && !tracks?.length) return null;
  const [ov, sound, played, sup, recaps] = await Promise.all([
    safe(fetchApi<AnyRow>(qc, "/api/overview", { period })),
    safe(fetchApi<AnyRow>(qc, "/api/explore/sound", { period })),
    safe(fetchApi<PlayedData>(qc, "/api/played", { period })),
    safe(fetchApi<AnyRow[]>(qc, "/api/superlatives", { period })),
    Promise.all(recapYears(period, years).map((y) => loadRecap(qc, y))),
  ]);
  const t = ov?.totals ?? {};
  const fav = played?.favourite;
  const chosen = item(fav?.chosen);
  const mostPlayed = item(fav?.most_played);
  // The API's chosen is null both when the most played song is also the one picked most and
  // when the most picked one has too few picks to count; only the first is the same song.
  const same = fav?.most_played.weighted_rank === 1;
  const obsession = item(sup?.find((c) => c.id === "obsession")?.items?.[0]);
  return {
    label,
    subtitle: `${period === "all" ? "ALL-TIME" : label.toUpperCase()} LISTENING`,
    totals: { activeDays: t.active_days ?? 0, artists: t.artists ?? 0 },
    artists: artists ?? [],
    tracks: tracks ?? [],
    albums: albums ?? [],
    genres: genres ?? [],
    totalMinutes: ov?.totals?.minutes ?? 0,
    vibe: sound?.headline ?? null,
    choice: mostPlayed && (chosen || same) ? { mostPlayed, chosen } : null,
    obsession: (obsession?.plays ?? 0) >= OBSESSION_MIN ? obsession : null,
    recaps: recaps.filter(
      (r): r is Recap => r !== null && (period !== "all" || r.heat.active_days >= RECAP_MIN_DAYS),
    ),
  };
}

function loadImage(path: string | null | undefined): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!path) return resolve(null);
    const img = new Image();
    // raw=1 proxies the bytes (full-size art) from our origin, so drawing them never taints
    // the canvas; anonymous CORS covers the case where it falls back to a CDN redirect.
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = imgSrc(path) + (path.startsWith("/api/") ? "&raw=1" : "");
  });
}

/** Attach cover images to every item; `onUpdate` repaints as each group lands. */
export async function attachCovers(d: DeckData, onUpdate: () => void): Promise<void> {
  const fromRecaps = (key: "artist" | "track" | "album" | "loyal") =>
    d.recaps.map((r) => r[key]).filter((x): x is DeckItem => !!x);
  const songs = [
    ...(d.choice ? [d.choice.mostPlayed, d.choice.chosen].filter((x) => x !== null) : []),
    ...(d.obsession ? [d.obsession] : []),
  ];
  const groups = [
    [...d.artists, ...fromRecaps("artist")],
    [...d.tracks, ...fromRecaps("track"), ...fromRecaps("loyal"), ...songs],
    [...d.albums, ...fromRecaps("album")],
  ];
  await Promise.all(
    groups.map(async (items) => {
      await Promise.all(items.map(async (it) => (it.img = await loadImage(it.image))));
      onUpdate();
    }),
  );
}
