/**
 * Animated, frame-by-frame visualisations driven by requestAnimationFrame:
 *   <RankVelocity>  ranks over time with a sliding camera, avatars riding their line tips
 *   <BarRace>       cumulative bar-chart race: spring-eased rows, avatars riding the bar tips
 */
import { Maximize2, Minimize2, Pause, Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Cover, Empty } from "@/components/kit";
import { imgSrc, type AnyRow } from "@/lib/api";
import { fmt } from "@/lib/format";
import { buildSeries, gridTicks, smoothDamp, standings } from "@/lib/race";
import { cn } from "@/lib/utils";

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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

function periodParts(p: string | undefined) {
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

/* ------------------------------------------------------------------ timeline engine */

interface Timeline {
  kick: () => void;
  progress: number;
  playing: boolean;
  speed: number;
  toggle: () => void;
  restart: () => void;
  seek: (p: number) => void;
  setSpeed: (s: number) => void;
}

/**
 * Drives `progress` (a float period index) with requestAnimationFrame.
 * `onFrame` runs every frame (even while paused) and returns true while it still has
 * motion to settle, so eased values keep gliding after a pause or a seek.
 */
function useTimeline(
  length: number,
  secondsPerPeriod: number,
  initial: number,
  onFrame?: (dt: number, progress: number) => boolean,
  defaultSpeed = 1,
): Timeline {
  const [progress, setProgress] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(defaultSpeed);
  const state = useRef({ progress: initial, playing: false, speed: defaultSpeed });
  const frameCb = useRef(onFrame);
  frameCb.current = onFrame;
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const [, force] = useState(0);

  const loop = useCallback(
    (ts: number) => {
      const dt = last.current == null ? 0 : Math.min(0.1, (ts - last.current) / 1000);
      last.current = ts;
      const s = state.current;
      const max = Math.max(0, length - 1);
      if (s.playing) {
        s.progress += (dt / secondsPerPeriod) * s.speed;
        if (s.progress >= max) {
          s.progress = max;
          s.playing = false;
          setPlaying(false);
        }
        setProgress(s.progress);
      }
      const busy = frameCb.current?.(dt, s.progress) ?? false;
      // Always paint the frame we just computed (eased values live in refs).
      force((x) => x + 1);
      if (s.playing || busy) {
        raf.current = requestAnimationFrame(loop);
      } else {
        raf.current = null;
        last.current = null;
      }
    },
    [length, secondsPerPeriod],
  );

  const kick = useCallback(() => {
    if (raf.current == null) raf.current = requestAnimationFrame(loop);
  }, [loop]);

  useEffect(
    () => () => {
      // Reset the handle too: React dev mode mounts twice, and a stale handle would
      // make every later kick() think a frame is already scheduled.
      if (raf.current != null) cancelAnimationFrame(raf.current);
      raf.current = null;
      last.current = null;
    },
    [],
  );
  useEffect(() => {
    state.current.progress = initial;
    state.current.playing = false;
    setProgress(initial);
    setPlaying(false);
    kick();
  }, [initial, length, kick]);

  return {
    kick,
    progress,
    playing,
    speed,
    toggle: () => {
      const s = state.current;
      if (!s.playing && s.progress >= length - 1) s.progress = 0;
      s.playing = !s.playing;
      setPlaying(s.playing);
      setProgress(s.progress);
      kick();
    },
    restart: () => {
      state.current.progress = 0;
      state.current.playing = true;
      setProgress(0);
      setPlaying(true);
      kick();
    },
    seek: (p) => {
      state.current.progress = p;
      state.current.playing = false;
      setPlaying(false);
      setProgress(p);
      kick();
    },
    setSpeed: (sp) => {
      state.current.speed = sp;
      setSpeed(sp);
    },
  };
}

function useFullscreen() {
  const ref = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const h = () => setFull(document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.();
  };
  return { ref, full, toggle };
}

function Controls({
  tl,
  length,
  label,
  sub,
  full,
  onFull,
  startLabel,
  endLabel,
  extra,
  speeds = [0.5, 1, 2, 4],
}: {
  tl: Timeline;
  length: number;
  label: string;
  sub?: ReactNode;
  full: boolean;
  onFull: () => void;
  startLabel: string;
  endLabel: string;
  extra?: ReactNode;
  speeds?: number[];
}) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-xl font-bold tracking-tight text-primary tabular-nums md:text-2xl">
            {label}
          </div>
          {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {extra}
          <button
            onClick={tl.toggle}
            className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground shadow-glow transition hover:scale-105"
            aria-label={tl.playing ? "Pause" : "Play"}
          >
            {tl.playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
          </button>
          <button
            onClick={tl.restart}
            className="grid size-10 place-items-center rounded-full bg-secondary"
            aria-label="Restart"
          >
            <RotateCcw className="size-4" />
          </button>
          <div className="flex rounded-full bg-secondary p-1">
            {speeds.map((s) => (
              <button
                key={s}
                onClick={() => tl.setSpeed(s)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-bold transition",
                  tl.speed === s
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {s}×
              </button>
            ))}
          </div>
          <button
            onClick={onFull}
            className="grid size-10 place-items-center rounded-full bg-secondary"
            aria-label="Fullscreen"
          >
            {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 text-[11px] font-semibold text-muted-foreground">
        <span className="font-mono">{startLabel}</span>
        <input
          type="range"
          min={0}
          max={Math.max(0, length - 1)}
          step={0.01}
          value={tl.progress}
          onChange={(e) => tl.seek(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-[var(--primary)]"
          aria-label="Timeline"
        />
        <span className="font-mono">{endLabel}</span>
      </div>
    </>
  );
}

/* ================================================================== RANK VELOCITY */

const FOCUS = 0.7;

/** Track an element's width so the SVG can use real pixels (text stays readable at any size). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

function layout(width: number) {
  const VW = width || 1200;
  const compact = VW < 640;
  const VH = compact ? Math.max(420, Math.round(VW * 1.25)) : Math.max(380, Math.round(VW * 0.42));
  const PAD = compact ? { l: 34, r: 128, t: 26, b: 34 } : { l: 52, r: 210, t: 30, b: 40 };
  return {
    VW,
    VH,
    PAD,
    CW: VW - PAD.l - PAD.r,
    CH: VH - PAD.t - PAD.b,
    WINDOW: compact ? 5 : 10,
    compact,
  };
}

export function RankVelocity({
  periods,
  items,
  slots = 8,
  granularity,
  kind,
}: {
  periods: string[];
  items: AnyRow[];
  slots?: number;
  granularity: string;
  kind: string;
}) {
  const n = periods.length;
  const tl = useTimeline(n, granularity === "week" ? 0.55 : 0.75, 0);
  const fs = useFullscreen();
  const box = useWidth<HTMLDivElement>();
  const { VW, VH, PAD, CW, CH, WINDOW, compact } = layout(box.w);
  const colors = useMemo(
    () => new Map(items.map((it, i) => [it.k, PALETTE[i % PALETTE.length]!])),
    [items],
  );

  if (!n || !items.length) return <Empty>Not enough listening in this period to rank.</Empty>;

  const span = Math.min(WINDOW - 1, Math.max(1, n - 1));
  const focusOffset = span * FOCUS;
  const max = n - 1;
  const p = tl.progress;
  const winStart =
    p <= focusOffset
      ? 0
      : p >= max - (span - focusOffset)
        ? Math.max(0, max - span)
        : p - focusOffset;
  const x = (i: number) => PAD.l + ((i - winStart) / span) * CW;
  const y = (r: number) => PAD.t + ((r - 1) / (slots - 1)) * CH;
  const rankAt = (ranks: number[], t: number) => {
    if (t <= 0) return ranks[0]!;
    if (t >= max) return ranks[max]!;
    const i = Math.floor(t);
    return ranks[i]! + (ranks[i + 1]! - ranks[i]!) * holdThenGlide(t - i);
  };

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
    // Phones: label every other month (always keep January) so labels don't collide.
    if (compact && cur.m % 2 === 1 && cur.m !== 0) continue;
    ticks.push({
      i,
      label: `${MONTHS[cur.m]} '${String(cur.y).slice(2)}`,
      year: i > 0 && cur.y !== prev.y,
    });
  }
  const tipX = x(p);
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

  return (
    <div
      ref={fs.ref}
      className={cn(
        "rounded-3xl bg-background/40 p-4",
        fs.full && "flex flex-col justify-center bg-background p-8",
      )}
    >
      <Controls
        tl={tl}
        length={n}
        label={periodLabel(periods[Math.min(max, Math.round(p))], granularity)}
        sub={`Top ${slots} ${kind} · ${granularity === "week" ? "rolling 3-week" : "rolling 3-month"} rank`}
        full={fs.full}
        onFull={fs.toggle}
        startLabel={periods[0]!.slice(0, granularity === "week" ? 10 : 7)}
        endLabel={periods[max]!.slice(0, granularity === "week" ? 10 : 7)}
      />
      <div ref={box.ref} className="relative w-full" style={{ height: VH }}>
        <svg viewBox={`0 0 ${VW} ${VH}`} className="absolute inset-0 size-full overflow-visible">
          <defs>
            <clipPath id="rv-clip">
              <rect x={PAD.l - 6} y={PAD.t - 16} width={tipX - PAD.l + 8} height={CH + 32} />
            </clipPath>
            <filter id="rv-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {Array.from({ length: slots }, (_, k) => k + 1).map((r) => (
            <g key={r}>
              <line
                x1={PAD.l}
                x2={VW - PAD.r + 24}
                y1={y(r)}
                y2={y(r)}
                stroke={
                  r === 1 ? "color-mix(in oklab, var(--primary) 45%, transparent)" : "var(--border)"
                }
                strokeDasharray={r === 1 ? undefined : "4 6"}
              />
              <text
                x={PAD.l - 14}
                y={y(r) + 4}
                textAnchor="end"
                className={cn(
                  "font-mono text-[11px] font-bold",
                  r === 1 ? "fill-primary" : "fill-muted-foreground",
                )}
              >
                #{r}
              </text>
            </g>
          ))}
          {ticks.map((t) => {
            const tx = x(t.i);
            if (tx < PAD.l - 20 || tx > VW - PAD.r + 20) return null;
            return (
              <g key={t.i}>
                <line
                  x1={tx}
                  x2={tx}
                  y1={PAD.t - 12}
                  y2={VH - PAD.b + 6}
                  stroke={
                    t.year
                      ? "color-mix(in oklab, var(--primary) 40%, transparent)"
                      : "var(--border)"
                  }
                  strokeOpacity={t.year ? 1 : 0.6}
                />
                <text
                  x={tx}
                  y={VH - PAD.b + 24}
                  textAnchor="middle"
                  className={cn(
                    "font-mono text-[10px] font-bold",
                    t.year ? "fill-primary" : "fill-muted-foreground",
                  )}
                >
                  {t.label}
                </text>
              </g>
            );
          })}
          <line
            x1={tipX}
            x2={tipX}
            y1={PAD.t - 16}
            y2={VH - PAD.b + 6}
            stroke="var(--foreground)"
            strokeOpacity={0.15}
          />
          <g clipPath="url(#rv-clip)">
            {visible.map((it) => {
              const lead = Math.round(rankAt(it.ranks, p)) === 1;
              return (
                <path
                  key={it.k}
                  d={path(it.ranks)}
                  fill="none"
                  stroke={colors.get(it.k)}
                  strokeWidth={lead ? 4 : 2.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={lead ? 1 : 0.85}
                  filter={lead ? "url(#rv-glow)" : undefined}
                />
              );
            })}
          </g>
        </svg>
        {tips.map(({ it, r, label }) => {
          const rank = Math.max(1, Math.round(r));
          const fade = Math.max(0, Math.min(1, slots + 0.6 - r)) * (label ? 1 : 0.55);
          const color = colors.get(it.k);
          return (
            <div
              key={it.k}
              className="pointer-events-none absolute flex items-center gap-2"
              style={{
                left: `${(tipX / VW) * 100}%`,
                top: `${(y(r) / VH) * 100}%`,
                transform: `translate(-22px, -50%) scale(${label ? 1 : 0.78})`,
                transformOrigin: "22px 50%",
                opacity: fade,
                zIndex: 100 - rank,
              }}
            >
              <div className="relative">
                {rank === 1 && (
                  <span
                    className="absolute -inset-1 animate-ping rounded-full"
                    style={{ background: color, opacity: 0.35 }}
                  />
                )}
                <div className="relative rounded-full p-[2px]" style={{ background: color }}>
                  <Cover
                    src={it.image}
                    name={it.name}
                    round
                    className={compact ? "size-8" : "size-11"}
                  />
                </div>
                <span
                  className="absolute -right-2 -bottom-1 rounded-full border-2 bg-background px-1 font-mono text-[9px] leading-tight font-bold"
                  style={{ borderColor: color, color: rank === 1 ? "var(--primary)" : undefined }}
                >
                  #{rank}
                </span>
              </div>
              <div
                className={cn(compact ? "max-w-[6.5rem]" : "max-w-[13rem]", !label && "invisible")}
              >
                <div className="truncate text-xs font-bold drop-shadow md:text-sm">{it.name}</div>
                {kind !== "artists" && it.artist && (
                  <div className="truncate text-[10px] text-muted-foreground md:text-xs">
                    {it.artist}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {!tl.playing && p === 0 && (
          <button
            onClick={tl.toggle}
            className="absolute inset-0 grid place-items-center rounded-2xl bg-background/30 backdrop-blur-[2px] transition hover:bg-background/20"
            aria-label="Play"
          >
            <span className="grid size-16 place-items-center rounded-full bg-primary text-primary-foreground shadow-glow">
              <Play className="size-7 translate-x-0.5" />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

/* ================================================================== BAR RACE */

// Green shades from the app theme, light enough to read on both backgrounds.
const RACE_COLORS = [
  "oklch(0.8 0.2 150)",
  "oklch(0.72 0.19 150)",
  "oklch(0.76 0.17 155)",
  "oklch(0.64 0.18 150)",
  "oklch(0.7 0.18 146)",
  "oklch(0.78 0.16 152)",
  "oklch(0.6 0.16 150)",
  "oklch(0.74 0.19 148)",
];
const LEFT_PAD = 30; // rank-number gutter
const RIGHT_PAD = 120; // room for the value label
const AXIS_TOP = 18;
const GAP = 8;
const LANE = 44;
const ROW_SMOOTH_TIME = 0.3; // s — how quickly a row slides to its new rank

/** Cumulative-minutes bar race; the final frame is the leaderboard for the period. */
export function BarRace({
  periods,
  items,
  kind,
  granularity,
}: {
  periods: string[];
  items: AnyRow[];
  kind: string;
  granularity: string;
}) {
  const n = periods.length;
  const [top, setTop] = useState(10);
  const series = useMemo(() => items.map((it) => buildSeries(it.values as number[])), [items]);
  // Spring state per racer (index-aligned with `items`), mutated every frame.
  // Slots are in lanes; `top` means just below the board, where rows enter and leave.
  const motion = useRef({
    items: null as AnyRow[] | null,
    slot: [] as number[],
    vel: [] as number[],
    rank: [] as number[],
  });
  // Only a new data set restarts the rows from below; changing `top` just re-springs them.
  if (motion.current.items !== items) {
    motion.current = { items, slot: items.map(() => top), vel: items.map(() => 0), rank: [] };
  }

  const targetSlots = (progress: number) => {
    const { values, rank } = standings(series, progress, motion.current.rank);
    motion.current.rank = rank;
    return { values, target: rank.map((r, i) => ((values[i] ?? 0) > 0 ? Math.min(r, top) : top)) };
  };

  const tl = useTimeline(
    n,
    granularity === "week" ? 0.5 : 0.8, // seconds per period at 1×
    Math.max(0, n - 1),
    (dt, progress) => {
      const m = motion.current;
      const { target } = targetSlots(progress);
      let moving = false;
      m.slot.forEach((y, i) => {
        const t = target[i] ?? top;
        const [ny, nv] = smoothDamp(y, t, m.vel[i] ?? 0, ROW_SMOOTH_TIME, dt);
        m.slot[i] = ny;
        m.vel[i] = nv;
        if (Math.abs(ny - t) > 0.002 || Math.abs(nv) > 0.01) moving = true;
      });
      // The first frame has dt = 0, so keep the loop going until the rows have settled.
      return moving || dt === 0;
    },
  );
  const fs = useFullscreen();
  const { ref: boardRef, w: width } = useWidth<HTMLDivElement>();
  // Fetch every racer's picture up front so avatars are ready when their row arrives.
  useEffect(() => {
    for (const it of items) {
      const src = imgSrc(it.image as string | null);
      if (src) new Image().src = src;
    }
  }, [items]);
  const { kick, restart } = tl;
  useEffect(() => kick(), [top, items, kick]);

  // Like a race video, it starts by itself the first time it scrolls into view.
  const autoplayed = useRef(false);
  useEffect(() => {
    const el = boardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting || autoplayed.current) return;
        autoplayed.current = true;
        restart();
        io.disconnect();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [boardRef, restart, n]);

  const [viewportH, setViewportH] = useState(800);
  useEffect(() => {
    const onResize = () => setViewportH(window.innerHeight);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (!n || !items.length) return <Empty>Not enough listening in this period for a race.</Empty>;

  const { values, leader } = standings(series, tl.progress, motion.current.rank);
  // Rows grow in fullscreen so the race fills the screen.
  const lane = fs.full ? Math.max(LANE, Math.floor((viewportH - 260) / top)) : LANE;
  const barH = Math.round(lane * 0.6);
  const avatar = Math.round(lane * 0.78);
  const usable = Math.max(50, width - RIGHT_PAD - LEFT_PAD);
  const axisMax = Math.max(leader, 1);
  const ticks = gridTicks(axisMax, usable);
  const total = values.reduce((a, v) => a + v, 0);
  const current = periods[Math.min(n - 1, Math.max(0, Math.round(tl.progress)))];

  return (
    <div
      ref={fs.ref}
      className={cn(
        "rounded-3xl bg-background/40 p-4",
        fs.full && "flex flex-col justify-center bg-background p-8",
      )}
    >
      <Controls
        speeds={[0.5, 1, 2, 4]}
        tl={tl}
        length={n}
        label={periodLabel(periods[Math.min(n - 1, Math.floor(tl.progress))], granularity)}
        sub={`${total < 60 ? `${fmt(total)} minutes` : `${fmt(total / 60, 0)} hours`} listened among these ${kind} so far`}
        full={fs.full}
        onFull={fs.toggle}
        startLabel={periods[0]!.slice(0, 7)}
        endLabel={periods[n - 1]!.slice(0, 7)}
        extra={
          <div className="mr-1 flex rounded-full bg-secondary p-1">
            {[5, 10, 15].map((v) => (
              <button
                key={v}
                onClick={() => setTop(v)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-bold",
                  top === v
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Top {v}
              </button>
            ))}
          </div>
        }
      />
      <div
        ref={boardRef}
        className="relative w-full overflow-hidden select-none"
        style={{ height: top * lane + AXIS_TOP }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute right-3 bottom-1 z-0 font-mono leading-none font-extrabold text-primary/10"
          style={{ fontSize: fs.full ? 120 : 80 }}
        >
          {current?.slice(0, 4)}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0 z-[5]">
          <div
            className="absolute top-0 font-mono text-[10px] tracking-wider whitespace-nowrap text-muted-foreground/70 uppercase"
            style={{ left: LEFT_PAD }}
          >
            minutes
          </div>
          {ticks.map(({ value, opacity }) => {
            const x = LEFT_PAD + (value / axisMax) * usable;
            return (
              <div key={value} style={{ opacity }}>
                <div
                  className="absolute w-px bg-border"
                  style={{ left: x, top: AXIS_TOP, height: top * lane }}
                />
                <div
                  className="absolute top-0 -translate-x-1/2 font-mono text-[10px] whitespace-nowrap text-muted-foreground/70"
                  style={{ left: x }}
                >
                  {value.toLocaleString()}
                </div>
              </div>
            );
          })}
        </div>
        <ol className="relative z-10 size-full">
          {items.map((it, i) => {
            const slot = motion.current.slot[i] ?? top;
            // Fade with position: opaque on the board, gone one lane below it.
            const opacity = Math.max(0, Math.min(1, top - slot));
            if (opacity < 0.01) return null;
            const value = values[i] ?? 0;
            const barW = Math.max(2, (value / axisMax) * usable);
            const avatarLeft = Math.min(
              Math.max(LEFT_PAD + barW - avatar / 2, LEFT_PAD),
              width - avatar,
            );
            // Short bars (small screens, early frames) can't fit the name: it moves next to
            // the value instead of being cut down to a few letters.
            const nameInside = avatarLeft - GAP - LEFT_PAD >= 90;
            return (
              <li
                key={it.k}
                aria-hidden={opacity < 0.5}
                className="absolute inset-x-0 top-0 will-change-transform"
                style={{
                  height: lane,
                  transform: `translate3d(0, ${(AXIS_TOP + slot * lane).toFixed(2)}px, 0)`,
                  opacity,
                  zIndex: Math.round((top - slot) * 10),
                }}
              >
                <div
                  className="absolute top-0 left-0 flex items-center justify-end font-mono text-xs font-bold text-muted-foreground"
                  style={{ width: LEFT_PAD - 6, height: lane }}
                >
                  {Math.min(top, Math.round(slot) + 1)}
                </div>
                <div
                  className="absolute rounded-full"
                  style={{
                    left: LEFT_PAD,
                    top: (lane - barH) / 2,
                    height: barH,
                    width: barW,
                    background: RACE_COLORS[i % RACE_COLORS.length],
                    boxShadow: "0 2px 5px rgb(0 0 0 / 0.35)",
                  }}
                />
                {nameInside && (
                  <div
                    className="absolute top-0 flex items-center justify-end overflow-hidden pr-1.5 text-[13px] font-bold whitespace-nowrap text-foreground [text-shadow:0_1px_3px_var(--background)]"
                    style={{
                      left: LEFT_PAD,
                      height: lane,
                      width: Math.max(0, avatarLeft - GAP - LEFT_PAD),
                    }}
                  >
                    {it.name}
                    {kind !== "artists" && it.artist && (
                      <span className="font-normal opacity-70">&nbsp;· {it.artist}</span>
                    )}
                  </div>
                )}
                <div
                  className="absolute overflow-hidden rounded-full border-2 border-card shadow-md"
                  style={{
                    top: (lane - avatar) / 2,
                    left: avatarLeft,
                    width: avatar,
                    height: avatar,
                  }}
                >
                  <Cover src={it.image} name={it.name} round className="size-full" />
                </div>
                <div
                  className="absolute top-0 flex items-center font-mono text-xs font-bold whitespace-nowrap text-foreground tabular-nums"
                  style={{ left: avatarLeft + avatar + GAP, height: lane }}
                >
                  {Math.round(value).toLocaleString()} min
                  {!nameInside && (
                    <span className="ml-2 font-sans text-[13px] text-muted-foreground">
                      {it.name}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
