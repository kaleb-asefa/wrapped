/**
 * Bar-race motion maths (ported from rewind-v2), kept pure so it can be unit tested.
 *
 * - values follow a monotone cubic through the per-period totals, so bars accelerate and
 *   ease smoothly instead of changing speed at every period boundary, and never shrink;
 * - rows move on a critically damped spring: smooth overtakes with no overshoot, and a
 *   move can be retargeted halfway without a jolt;
 * - the axis tracks the leader exactly, which is smooth because the leader's value is;
 * - near-ties keep the previous order so two close racers don't flicker.
 */

// Rewind's bar-race greens. Literal colours (not CSS vars) because the video export paints
// them on a canvas; the bars carry their own labels, so they read on both themes.
export const RACE_COLORS = [
  "#6ef58e",
  "#53e076",
  "#3fce68",
  "#1db954",
  "#2bbf63",
  "#57cf7e",
  "#149c46",
  "#39d06e",
];

/** Seconds per period at 1×. */
export const BAR_SECONDS = { week: 0.5, month: 0.8 };

/** Speeds the animated charts offer. */
export const SPEEDS = [0.25, 0.5, 1, 2];
/** The charts start at this speed; a video export plays at whichever speed is picked. */
export const PLAY_SPEED = 0.5;

const TIE_EPSILON = 0.004; // fraction of the leader's value treated as a tie

/** A racer's cumulative values with precomputed monotone-cubic tangents. */
export interface Series {
  values: readonly number[];
  tangents: readonly number[];
}

/** Fritsch–Carlson tangents: a cubic through the points that never overshoots. */
export function buildSeries(values: readonly number[]): Series {
  const n = values.length;
  const d = Array.from({ length: Math.max(0, n - 1) }, (_, k) => values[k + 1]! - values[k]!);
  const m = Array.from({ length: n }, (_, k) =>
    k === 0 ? (d[0] ?? 0) : k === n - 1 ? d[k - 1]! : (d[k - 1]! + d[k]!) / 2,
  );
  for (let k = 0; k < n - 1; k++) {
    if (d[k]! <= 0) {
      m[k] = 0;
      m[k + 1] = 0;
      continue;
    }
    const a = Math.max(0, m[k]!) / d[k]!;
    const b = Math.max(0, m[k + 1]!) / d[k]!;
    const h = a * a + b * b;
    const t = h > 9 ? 3 / Math.sqrt(h) : 1;
    m[k] = t * a * d[k]!;
    m[k + 1] = t * b * d[k]!;
  }
  return { values, tangents: m };
}

/** Value at fractional progress `p` (in periods), via cubic Hermite interpolation. */
export function seriesValue({ values, tangents }: Series, p: number): number {
  if (!values.length) return 0;
  if (!(p > 0)) return values[0]!; // also catches NaN
  const last = values.length - 1;
  if (p >= last) return values[last]!;
  const k = Math.floor(p);
  const t = p - k;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * values[k]! +
    (t3 - 2 * t2 + t) * tangents[k]! +
    (-2 * t3 + 3 * t2) * values[k + 1]! +
    (t3 - t2) * tangents[k + 1]!
  );
}

/**
 * Critically damped spring toward `target` ("smooth damp", Game Programming Gems 4).
 * `dt` and `smoothTime` are in seconds. Returns [position, velocity]; never overshoots.
 */
export function smoothDamp(
  cur: number,
  target: number,
  vel: number,
  smoothTime: number,
  dt: number,
): [number, number] {
  if (dt <= 0) return [cur, vel];
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  let nextVel = (vel - omega * temp) * exp;
  let next = target + (change + temp) * exp;
  if (target - cur > 0 === next > target) {
    next = target;
    nextVel = 0;
  }
  return [next, nextVel];
}

/** Values and 0-based ranks at a progress; `prevRank` breaks near-ties stably. */
export function standings(
  series: readonly Series[],
  progress: number,
  prevRank: readonly number[] = [],
) {
  const values = series.map((s) => seriesValue(s, progress));
  const leader = Math.max(0, ...values);
  const eps = leader * TIE_EPSILON;
  const order = values
    .map((_, i) => i)
    .sort((a, b) => {
      const diff = values[b]! - values[a]!;
      if (Math.abs(diff) > eps) return diff;
      if (prevRank.length) return (prevRank[a] ?? a) - (prevRank[b] ?? b) || diff || a - b;
      return diff || a - b;
    });
  const rank = new Array<number>(values.length).fill(values.length);
  order.forEach((item, pos) => (rank[item] = pos));
  return { values, rank, leader };
}

/** Index of the racer leading at period `period` (the page and the video play its songs). */
export function leaderIndex(series: readonly Series[], period: number) {
  return standings(series, period).rank.indexOf(0);
}

/**
 * Axis grid lines in value units. Steps of 1 and 5 × 10ⁿ fade in as they get far enough
 * apart and fade out as they crowd, so the grid never pops when the scale changes.
 */
export function gridTicks(axisMax: number, usablePx: number) {
  if (!(axisMax > 0) || !(usablePx > 0)) return [];
  const MIN_PX = 64; // lines closer than this are hidden
  const FULL_PX = 110; // …and fully visible from this spacing
  const vis = (step: number) =>
    Math.max(0, Math.min(1, ((step / axisMax) * usablePx - MIN_PX) / (FULL_PX - MIN_PX)));
  const steps: number[] = [];
  for (let e = Math.floor(Math.log10(axisMax)) - 2; steps.length < 12; e++) {
    for (const m of [1, 5]) steps.push(m * 10 ** e);
  }
  // Each line takes the visibility of the coarsest step it belongs to.
  const opacityOf = new Map<number, number>();
  for (const st of steps) {
    const v = vis(st);
    if (v <= 0) continue;
    for (let n = 1; n * st <= axisMax * 1.0001 && n <= 40; n++) {
      const value = Math.round(n * st * 1e6) / 1e6;
      opacityOf.set(value, Math.max(opacityOf.get(value) ?? 0, v));
    }
  }
  const ticks: { value: number; opacity: number }[] = [];
  for (const [value, o] of [...opacityOf].sort((a, b) => a[0] - b[0])) {
    // Lines enter at the right edge as the scale grows: fade them in there too.
    const edgePx = ((axisMax - value) / axisMax) * usablePx;
    const opacity = o * Math.max(0, Math.min(1, edgePx / 40));
    if (opacity > 0.01) ticks.push({ value, opacity });
  }
  return ticks;
}

const ROW_SMOOTH_TIME = 0.3; // s — how quickly a row slides to its new rank

/** Target lane per racer: its rank on the board, or `top` (just below it) when off it. */
export function targetSlots(values: readonly number[], rank: readonly number[], top: number) {
  return rank.map((r, i) => ((values[i] ?? 0) > 0 ? Math.min(r, top) : top));
}

/** Advance every row's spring by `dt` seconds (in place). Returns true while any row moves. */
export function stepSlots(
  slot: number[],
  vel: number[],
  target: readonly number[],
  dt: number,
): boolean {
  let moving = false;
  for (let i = 0; i < slot.length; i++) {
    const t = target[i] ?? slot[i]!;
    const [ny, nv] = smoothDamp(slot[i]!, t, vel[i] ?? 0, ROW_SMOOTH_TIME, dt);
    slot[i] = ny;
    vel[i] = nv;
    if (Math.abs(ny - t) > 0.002 || Math.abs(nv) > 0.01) moving = true;
  }
  return moving;
}
