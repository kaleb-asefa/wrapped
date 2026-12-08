/**
 * Pure geometry for the rank-velocity chart, shared by the on-page SVG and the video export
 * so both draw exactly the same lines, ticks and tips.
 */
import type { AnyRow } from "@/lib/api";

export const PALETTE = [
  "oklch(0.78 0.19 150)",
  "oklch(0.76 0.14 210)",
  "oklch(0.83 0.16 85)",
  "oklch(0.72 0.2 350)",
  "oklch(0.7 0.17 285)",
  "oklch(0.75 0.16 40)",
  "oklch(0.8 0.15 125)",
  "oklch(0.72 0.15 250)",
  "oklch(0.78 0.13 180)",
  "oklch(0.74 0.18 15)",
];

/** Periods a line that just left keeps showing in the trailing camera window. */
const COLOR_NEAR = 3;

/**
 * One colour per line, chosen so lines on screen together rarely share one. In order of first
 * appearance, each line takes the colour whose lines overlap it on the chart the least (ties:
 * the colour whose last line left earliest). Cycling the palette in list order put the same
 * colour on two visible lines in ~80 periods of a real 4-year history; this cuts it to ~5.
 */
export function lineColors(items: AnyRow[], slots: number): Map<string, string> {
  const on = items.map((it) => (it.ranks as number[]).flatMap((r, i) => (r <= slots ? [i] : [])));
  const order = items
    .map((_, i) => i)
    .sort((a, b) => (on[a]![0] ?? Infinity) - (on[b]![0] ?? Infinity) || a - b);
  const overlap = (a: number[], b: number[]) =>
    a.filter((i) => b.some((j) => Math.abs(i - j) <= COLOR_NEAR)).length;
  const users: number[][] = PALETTE.map(() => []);
  const out = new Map<string, string>();
  for (const i of order) {
    let pick = 0;
    let best = { cost: Infinity, last: Infinity };
    for (let c = 0; c < PALETTE.length; c++) {
      const cost = users[c]!.reduce((s, o) => s + overlap(on[i]!, on[o]!), 0);
      const last = Math.max(-1, ...users[c]!.map((o) => on[o]!.at(-1) ?? -1));
      if (cost < best.cost || (cost === best.cost && last < best.last)) {
        pick = c;
        best = { cost, last };
      }
    }
    users[pick]!.push(i);
    out.set(items[i]!.k, PALETTE[pick]!);
  }
  return out;
}

/** Seconds per period at 1×. */
/** The line at #1 in period `period` (the page and the video play its songs). */
export function rankLeader(items: AnyRow[], period: number) {
  return items.find((it) => (it.ranks as number[])[period] === 1);
}

export const RANK_SECONDS = { week: 0.55, month: 0.75 };

export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function periodParts(p: string | undefined) {
  if (!p) return { y: 0, m: 0, d: 1 };
  const [y, m, d] = p.split("-").map(Number);
  return { y: y!, m: (m ?? 1) - 1, d: d ?? 1 };
}

export function periodLabel(p: string | undefined, gran: string) {
  if (!p) return "";
  const { y, m, d } = periodParts(p);
  return gran === "week" ? `Week of ${MONTHS[m]} ${d}, ${y}` : `${MONTHS_LONG[m]} ${y}`;
}

const smooth = (f: number) => (1 - Math.cos(f * Math.PI)) / 2;
/** Hold the current rank for the first part of a step, then glide: less time spent crossing. */
const HOLD = 0.35;
const holdThenGlide = (f: number) => smooth(Math.min(1, Math.max(0, (f - HOLD) / (1 - HOLD))));

/** The rank a line is drawn at, `t` periods in (of `max`): it holds, then glides to the next. */
export function drawnRank(ranks: number[], t: number, max: number) {
  if (t <= 0) return ranks[0]!;
  if (t >= max) return ranks[max]!;
  const i = Math.floor(t);
  return ranks[i]! + (ranks[i + 1]! - ranks[i]!) * holdThenGlide(t - i);
}

/** The line drawn with the #1 badge at progress `p`, if any. It takes the lead late in a
 *  period, once its glide passes the line before it, not when the period starts. */
export function drawnLeader(items: AnyRow[], p: number, max: number) {
  let best: AnyRow | undefined;
  let bestRank = 1.5; // the badge shows #1 below this
  for (const it of items) {
    const r = drawnRank(it.ranks as number[], p, max);
    if (r < bestRank) [best, bestRank] = [it, r];
  }
  return best;
}

/** Where "now" sits inside the sliding window (0 = left edge, 1 = right edge). */
const FOCUS = 0.7;

export interface RankBox {
  VW: number;
  VH: number;
  PAD: { l: number; r: number; t: number; b: number };
  WINDOW: number;
  compact: boolean;
}

export function rankScene(
  box: RankBox,
  periods: string[],
  items: AnyRow[],
  slots: number,
  progress: number,
) {
  const { VW, VH, PAD, WINDOW, compact } = box;
  const CW = VW - PAD.l - PAD.r;
  const CH = VH - PAD.t - PAD.b;
  const n = periods.length;
  const max = n - 1;
  const p = progress;
  const span = Math.min(WINDOW - 1, Math.max(1, max));
  const focusOffset = span * FOCUS;
  const winStart =
    p <= focusOffset
      ? 0
      : p >= max - (span - focusOffset)
        ? Math.max(0, max - span)
        : p - focusOffset;
  const x = (i: number) => PAD.l + ((i - winStart) / span) * CW;
  const y = (r: number) => PAD.t + ((r - 1) / (slots - 1)) * CH;
  const rankAt = (ranks: number[], t: number) => drawnRank(ranks, t, max);

  /** SVG path data for a line up to "now" (also usable as a canvas Path2D). */
  const path = (ranks: number[]) => {
    const from = Math.max(0, Math.floor(winStart) - 1);
    const pts: { x: number; y: number }[] = [];
    for (let i = from; i < p; i++) pts.push({ x: x(i), y: y(ranks[i]!) });
    pts.push({ x: x(p), y: y(rankAt(ranks, p)) });
    if (pts.length < 2) return "";
    let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)]!;
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
      // Keep control points between the segment's endpoints so curves never overshoot #1.
      const lo = Math.min(p1.y, p2.y);
      const hi = Math.max(p1.y, p2.y);
      const c1y = Math.min(hi, Math.max(lo, p1.y + (p2.y - p0.y) / 6));
      const c2y = Math.min(hi, Math.max(lo, p2.y - (p3.y - p1.y) / 6));
      d += ` C ${(p1.x + (p2.x - p0.x) / 6).toFixed(1)} ${c1y.toFixed(1)}, ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  };

  // Which entities have any part of their line on-chart inside the visible window.
  const from = Math.max(0, Math.floor(winStart) - 1);
  const to = Math.min(max, Math.ceil(p));
  const visible = items.filter((it) => {
    for (let i = from; i <= to; i++) if (it.ranks[i] <= slots) return true;
    return rankAt(it.ranks, p) <= slots + 0.5;
  });

  const ticks: { i: number; label: string; year: boolean }[] = [];
  for (
    let i = Math.max(0, Math.floor(winStart) - 1);
    i <= Math.min(max, Math.ceil(winStart + span) + 1);
    i++
  ) {
    const cur = periodParts(periods[i]);
    const prev = periodParts(periods[i - 1]);
    const monthStart = i === 0 || cur.m !== prev.m;
    if (!monthStart) continue;
    // Narrow charts: label every other month (always keep January) so labels don't collide.
    if (compact && cur.m % 2 === 1 && cur.m !== 0) continue;
    ticks.push({
      i,
      label: `${MONTHS[cur.m]} '${String(cur.y).slice(2)}`,
      year: i > 0 && cur.y !== prev.y,
    });
  }

  // Label the best-placed tips first; a tip only gets a name if it doesn't collide with one
  // already labelled, so reshuffles never pile names on top of each other.
  const placed: number[] = [];
  const tips = visible
    .map((it) => ({ it, r: rankAt(it.ranks, p), label: false }))
    .filter((t) => t.r <= slots + 0.6)
    .sort((a, b) => a.r - b.r)
    .map((t) => {
      if (placed.every((r) => Math.abs(r - t.r) >= 0.85)) {
        placed.push(t.r);
        t.label = true;
      }
      return t;
    })
    .reverse();

  return { CW, CH, x, y, rankAt, path, visible, ticks, tips, tipX: x(p), max };
}
