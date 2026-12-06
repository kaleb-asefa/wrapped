import { useQuery, type UseQueryOptions } from "@tanstack/react-query";

/** Base URL of the Python API. Empty = same origin (proxied by Vite / Nitro). */
export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

// Storage keys keep the pre-rename prefix so existing browsers keep their uploaded session.
const SESSION_KEY = "wrappedlab_session";

function uuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function sessionId(): string {
  if (typeof localStorage === "undefined") return "ssr-placeholder";
  let id = localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = uuid();
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

export function resetSessionId() {
  localStorage.removeItem(SESSION_KEY);
  return sessionId();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function apiUrl(path: string, params?: Record<string, string | number | undefined | null>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const q = qs.toString();
  return `${API_BASE}${path}${q ? (path.includes("?") ? "&" : "?") + q : ""}`;
}

export async function api<T>(
  path: string,
  init: RequestInit & { params?: Record<string, string | number | undefined | null> } = {},
): Promise<T> {
  const { params, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(apiUrl(path, params), {
      ...rest,
      headers: { ...(rest.headers ?? {}), "X-Session": sessionId() },
    });
  } catch {
    throw new ApiError(0, "Can't reach the Rewind API. Is the backend running on port 8000?");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = typeof body.detail === "string" ? body.detail : `Request failed (${res.status})`;
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

/** Image urls from the API are relative (/api/img/...) — prefix the API base. */
export function imgSrc(path: string | null | undefined) {
  if (!path) return undefined;
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
}

export function useApi<T>(
  path: string,
  params?: Record<string, string | number | undefined | null>,
  options?: Omit<UseQueryOptions<T>, "queryKey" | "queryFn">,
) {
  return useQuery<T>({
    queryKey: [path, params ?? {}],
    queryFn: () => api<T>(path, { params }),
    staleTime: 5 * 60 * 1000,
    retry: (count, err) =>
      !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    ...options,
  });
}

/* ----------------------------------------------------------------------------- types */

export interface Enrichment {
  state: "idle" | "running" | "done" | "error";
  stage: string | null;
  done: number;
  total: number;
}

export interface SessionInfo {
  loaded: boolean;
  plays: number;
  first: string | null;
  last: string | null;
  years: number[];
  tz: string | null;
  source: "upload" | null;
  enrichment: Enrichment;
}

export interface Entity {
  k?: string;
  id: string;
  rank?: number;
  name: string;
  artist?: string;
  album?: string;
  track_id?: string | null;
  image?: string | null;
  minutes: number;
  streams: number;
  plays?: number;
  skip_rate?: number;
  days?: number;
  track_count?: number;
  first_played?: string;
  last_played?: string;
  prev_rank?: number | null;
  change?: number | null;
  is_new?: boolean;
  share?: number;
  top_artists?: string[];
  artist_count?: number;
  /** Top lists: rank with every play counting once, whatever the mode. */
  raw_rank?: number;
  raw_minutes?: number;
  raw_streams?: number;
  /** Top lists: counted plays you started yourself. */
  picked?: number;
}

/** Charts' ranking: raw counts every play once, weighted by how it started (db.PICK_WEIGHT_SQL). */
export type Mode = "raw" | "weighted";

/** A song or artist on the Played page, ranked both ways. */
export interface PlayedEntity {
  k: string;
  id: string;
  name: string;
  artist: string;
  track_id: string | null;
  image: string | null;
  raw_minutes: number;
  weighted_minutes: number;
  /** Counted plays (30 s+) and how many of them you started yourself. */
  plays: number;
  picked: number;
  raw_rank: number;
  weighted_rank: number;
}

export interface PlayedData {
  kind: "tracks" | "artists";
  favourite: {
    most_played: PlayedEntity;
    /** null when it's the same one or was picked too few times to call it a favourite. */
    chosen: PlayedEntity | null;
  } | null;
  /** The raw and the weighted top 10 together, in weighted order. */
  slope: PlayedEntity[];
  shuffle_carried: PlayedEntity[];
  go_tos: PlayedEntity[];
}

/** One value both ways: every play counted once, and weighted by how plays started. */
export interface RawWeighted {
  raw: number | null;
  weighted: number | null;
}

export interface PlayedTaste {
  /** 0–1 audio features, plus tempo in BPM. */
  sound: (RawWeighted & {
    key: "energy" | "valence" | "danceability" | "acousticness" | "tempo";
  })[];
  /** Average Spotify popularity, 0–100. */
  mainstream: RawWeighted;
  era: { year: RawWeighted; decades: (RawWeighted & { decade: number })[] };
  /** Shares of listening (0–1) for your top genres. */
  genres: (RawWeighted & { name: string })[];
  /** Share of listening per hour, 0–23; empty when nothing played. */
  hours: { hour: number; raw: number; weighted: number }[];
}

export interface Totals {
  plays: number;
  streams: number;
  minutes: number;
  tracks: number;
  artists: number;
  albums: number;
  active_days: number;
  skip_rate: number | null;
  shuffle_rate: number | null;
  first_day: string | null;
  last_day: string | null;
  span_days?: number;
  minutes_per_day?: number;
}

export interface PeriodInfo {
  key: string;
  label: string;
  start: string | null;
  end: string | null;
}

export type Kind = "artists" | "tracks" | "albums";
/** Loosely-typed API payload row (the analytics responses are wide and evolving). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRow = any;
