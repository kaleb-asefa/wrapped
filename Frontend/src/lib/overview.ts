import type { AnyRow } from "@/lib/api";
import { date, DOW_LONG, duration, hourLabel, monthLabel, pct } from "@/lib/format";

/** First row with the largest value; ties keep the earliest so the pick is stable. */
export function argmax<T>(rows: T[], value: (r: T) => number): T | null {
  let best: T | null = null;
  for (const r of rows) if (best == null || value(r) > value(best)) best = r;
  return best;
}

/** Calendar days of `month` (YYYY-MM) inside [first, last], so partial first and last months
 *  don't show up as dips in a per-day average. */
export function daysCovered(month: string, first: string | null, last: string | null): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const start = Date.UTC(y, m - 1, 1);
  const end = Date.UTC(y, m, 0);
  const lo = first ? Math.max(start, Date.parse(first.slice(0, 10))) : start;
  const hi = last ? Math.min(end, Date.parse(last.slice(0, 10))) : end;
  return Math.max(1, Math.round((hi - lo) / 864e5) + 1);
}

export interface Trend {
  unit: "month" | "day";
  rows: { x: string; hours: number }[];
}

/** Monthly points read best; a short period has too few months, so fall back to days. */
export function trend(monthly: AnyRow[], daily: AnyRow[]): Trend {
  if (monthly.length >= 3)
    return { unit: "month", rows: monthly.map((m) => ({ x: m.month, hours: m.minutes / 60 })) };
  return {
    unit: "day",
    rows: daily.map((d) => ({ x: String(d.date).slice(0, 10), hours: d.minutes / 60 })),
  };
}

/** Which record a pin marks. Pins carry an icon per kind, not a number, because numbered pins on
 *  an hours chart read as a ranking of the months. */
export type MarkerKind = "peak" | "day" | "streak";

export interface Marker {
  kind: MarkerKind;
  x: string;
  /** Markers on the same point stack upward instead of overlapping. */
  stack: number;
  label: string;
  detail: string;
}

/** The records worth pinning to the timeline, in the order the key lists them. */
export function records(
  t: Trend,
  bestDay: AnyRow | null,
  streak: AnyRow | null,
): { markers: Marker[]; streakRange: [string, string] | null } {
  const at = (iso: string) => (t.unit === "month" ? iso.slice(0, 7) : iso.slice(0, 10));
  const xs = new Set(t.rows.map((r) => r.x));
  const raw: Omit<Marker, "stack">[] = [];
  const peak = t.unit === "month" ? argmax(t.rows, (r) => r.hours) : null;
  if (peak && peak.hours > 0)
    raw.push({
      kind: "peak",
      x: peak.x,
      label: "Peak month",
      detail: `${monthLabel(peak.x, true)} · ${duration(peak.hours * 60)}`,
    });
  if (bestDay)
    raw.push({
      kind: "day",
      x: at(String(bestDay.date)),
      label: "Biggest day",
      detail:
        `${date(bestDay.date)} · ${duration(bestDay.minutes)}` +
        (bestDay.top_track ? `, mostly “${bestDay.top_track}”` : ""),
    });
  if (streak && streak.days > 1)
    raw.push({
      kind: "streak",
      x: at(String(streak.start)),
      label: "Longest streak",
      detail: `${streak.days} days · ${date(streak.start)} – ${date(streak.end)}`,
    });
  const seen = new Map<string, number>();
  const markers = raw
    .filter((m) => xs.has(m.x))
    .map((m) => {
      const stack = seen.get(m.x) ?? 0;
      seen.set(m.x, stack + 1);
      return { ...m, stack };
    });
  const streakRange: [string, string] | null =
    streak && streak.days > 1 ? [at(String(streak.start)), at(String(streak.end))] : null;
  return { markers, streakRange };
}

export interface Habit {
  text: string;
  sub: string;
  chapter: "rhythm" | "behavior";
}

/** One short line per listening habit, each pointing at the Explore chapter that explains it. */
export function habits(
  hours: AnyRow[],
  weekdays: AnyRow[],
  skipRate: number | null,
  shuffleRate: number | null,
): Habit[] {
  const out: Habit[] = [];
  const peak = argmax(hours, (r) => r.minutes ?? 0);
  if (peak?.minutes)
    out.push({
      text: `Peaks at ${hourLabel(peak.hour)}`,
      sub: "your busiest hour of the day",
      chapter: "rhythm",
    });
  const day = argmax(weekdays, (r) => r.minutes ?? 0);
  const name = day?.minutes ? DOW_LONG[day.dow - 1] : undefined;
  if (name)
    out.push({
      text: `${name}s are your biggest day`,
      sub: "most total listening",
      chapter: "rhythm",
    });
  if (skipRate != null)
    out.push({
      text: `Skips ${pct(skipRate)} of tracks`,
      sub: "or stops within 30s",
      chapter: "behavior",
    });
  if (shuffleRate != null)
    out.push({
      text: `Shuffles ${pct(shuffleRate)} of plays`,
      sub: "the rest play in order",
      chapter: "behavior",
    });
  return out;
}
