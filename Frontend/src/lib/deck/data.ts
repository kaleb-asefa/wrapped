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

/** How many of the most played songs the opening song is drawn from. */
const OPENER_POOL = 10;

/**
 * The song under the first cards: of the songs played most often, the one the minutes chart
 * ranks lowest, leaving out the top 5 the deck shows later. A short song played over and over
 * sits far down a chart ranked by minutes, so it never gets a card of its own; this gives it
 * the opening. A song beyond the fetched minutes ranking counts as ranked lowest; ties keep
 * the play-count order.
 */
export async function openingSong(qc: QueryClient, period: string): Promise<DeckItem | null> {
  const [byPlays, byMinutes] = await Promise.all([
    safe(
      fetchApi<AnyRow>(qc, "/api/top/tracks", { period, metric: "streams", limit: OPENER_POOL }),
    ),
    safe(fetchApi<AnyRow>(qc, "/api/top/tracks", { period, limit: 50 })),
  ]);
  const minutesRank = new Map<string, number>(
    ((byMinutes?.items ?? []) as AnyRow[]).map((r) => [r.id, r.rank]),
  );
  const rankOf = (r: AnyRow) => minutesRank.get(r.id) ?? Infinity;
  let best: AnyRow | null = null;
  for (const r of (byPlays?.items ?? []) as AnyRow[])
    if (rankOf(r) > 5 && (!best || rankOf(r) > rankOf(best))) best = r;
  return item(best);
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
  const [ov, sound, played, sup, opener, recaps] = await Promise.all([
    safe(fetchApi<AnyRow>(qc, "/api/overview", { period })),
    safe(fetchApi<AnyRow>(qc, "/api/explore/sound", { period })),
    safe(fetchApi<PlayedData>(qc, "/api/played", { period })),
    safe(fetchApi<AnyRow[]>(qc, "/api/superlatives", { period })),
    openingSong(qc, period),
    Promise.all(recapYears(period, years).map((y) => loadRecap(qc, y))),
  ]);
  const t = ov?.totals ?? {};
  const fav = played?.favourite;
  const chosen = item(fav?.chosen);
  const mostPlayed = item(fav?.most_played);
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
    choice: chosen && mostPlayed ? { mostPlayed, chosen } : null,
    opener,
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
    ...(d.choice ? [d.choice.mostPlayed, d.choice.chosen] : []),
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
