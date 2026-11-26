import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { Empty } from "@/components/kit";
import { imgSrc, type AnyRow } from "@/lib/api";
import { DOW, date, duration, hourLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export const C = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
export const SERIES = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "oklch(0.75 0.14 30)",
  "oklch(0.78 0.12 120)",
  "oklch(0.72 0.12 300)",
];
export const tip = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 14,
    color: "var(--popover-foreground)",
    fontSize: 12,
    boxShadow: "0 10px 30px -10px rgb(0 0 0 / 0.4)",
  },
  labelStyle: { color: "var(--muted-foreground)", fontWeight: 600 },
  cursor: { fill: "var(--foreground)", opacity: 0.05 },
};
export const axis = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

/* ------------------------------------------------------------------ calendar heatmap */

export function CalendarHeatmap({ days, metric = "minutes" }: { days: AnyRow[]; metric?: string }) {
  const years = useMemo(
    () => [...new Set(days.map((d) => String(d.date).slice(0, 4)))].sort().reverse(),
    [days],
  );
  const [year, setYear] = useState(years[0]);
  useEffect(() => setYear(years[0]), [years]);
  const map = useMemo(
    () => new Map(days.map((d) => [String(d.date), d[metric] as number])),
    [days, metric],
  );
  if (!year) return <Empty />;
  const start = new Date(Number(year), 0, 1);
  const offset = (start.getDay() + 6) % 7;
  const cells: { key: string; v: number; d: Date }[] = [];
  for (let i = 0; i < 371; i++) {
    const d = new Date(Number(year), 0, 1 - offset + i);
    if (d.getFullYear() > Number(year) && d.getDay() === 1) break;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    cells.push({ key, v: d.getFullYear() === Number(year) ? (map.get(key) ?? 0) : -1, d });
  }
  const vals = cells
    .map((c) => c.v)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const q = (p: number) => vals[Math.floor((vals.length - 1) * p)] ?? 0;
  const thresholds = [q(0.25), q(0.5), q(0.75), q(0.92)];
  const level = (v: number) => (v <= 0 ? 0 : 1 + thresholds.filter((t) => v > t).length);
  const weeks = Math.ceil(cells.length / 7);
  const active = cells.filter((c) => c.v > 0).length;
  const total = cells.reduce((a, c) => a + Math.max(0, c.v), 0);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {years.map((y) => (
            <button
              key={y}
              onClick={() => setYear(y)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold transition",
                y === year
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              {y}
            </button>
          ))}
        </div>
        <div className="text-xs text-muted-foreground">
          <b className="text-foreground">{active}</b> active days ·{" "}
          <b className="text-foreground">{duration(total)}</b>
        </div>
      </div>
      <div className="no-scrollbar overflow-x-auto">
        <div className="flex gap-1.5" style={{ minWidth: weeks * 15 + 30 }}>
          <div className="grid grid-rows-7 gap-[3px] pt-5 text-[9px] text-muted-foreground">
            {DOW.map((d, i) => (
              <span key={d} className="h-[12px] leading-[12px]">
                {i % 2 === 0 ? d : ""}
              </span>
            ))}
          </div>
          <div className="flex-1">
            <div className="relative mb-1 h-4 text-[10px] text-muted-foreground">
              {Array.from({ length: 12 }).map((_, m) => {
                const idx = cells.findIndex(
                  (c) => c.d.getMonth() === m && c.d.getFullYear() === Number(year),
                );
                return (
                  <span
                    key={m}
                    className="absolute"
                    style={{ left: `${(Math.floor(idx / 7) / weeks) * 100}%` }}
                  >
                    {new Date(2000, m, 1).toLocaleDateString("en-US", { month: "short" })}
                  </span>
                );
              })}
            </div>
            <div
              className="grid grid-flow-col grid-rows-7 gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
            >
              {cells.map((c) => (
                <div
                  key={c.key}
                  title={c.v >= 0 ? `${date(c.key)} — ${duration(c.v)}` : ""}
                  className={cn("aspect-square w-full rounded-[3px]", c.v < 0 && "opacity-0")}
                  style={{
                    background:
                      level(c.v) === 0
                        ? "var(--muted)"
                        : `color-mix(in oklab, var(--chart-1) ${[0, 30, 52, 76, 100][level(c.v)]}%, var(--muted))`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
        Less
        {[0, 1, 2, 3, 4].map((l) => (
          <span
            key={l}
            className="size-2.5 rounded-[3px]"
            style={{
              background:
                l === 0
                  ? "var(--muted)"
                  : `color-mix(in oklab, var(--chart-1) ${[0, 30, 52, 76, 100][l]}%, var(--muted))`,
            }}
          />
        ))}
        More
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ listening clock */

export function ListeningClock({ hours, size = 260 }: { hours: AnyRow[]; size?: number }) {
  const max = Math.max(1, ...hours.map((h) => h.minutes));
  const r0 = size * 0.2;
  const r1 = size * 0.4;
  const cx = size / 2;
  const [hover, setHover] = useState<AnyRow | null>(null);
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="size-full">
        <circle cx={cx} cy={cx} r={r1} fill="none" stroke="var(--border)" strokeDasharray="2 4" />
        <circle cx={cx} cy={cx} r={r0} fill="none" stroke="var(--border)" />
        {hours.map((h) => {
          const a0 = ((h.hour - 6) / 24) * Math.PI * 2 + 0.03;
          const a1 = ((h.hour + 1 - 6) / 24) * Math.PI * 2 - 0.03;
          const r = r0 + ((r1 - r0) * h.minutes) / max;
          const p = (a: number, rr: number) => `${cx + Math.cos(a) * rr},${cx + Math.sin(a) * rr}`;
          return (
            <motion.path
              key={h.hour}
              initial={{ opacity: 0, scale: 0.6 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: h.hour * 0.02 }}
              style={{ transformOrigin: "center" }}
              d={`M ${p(a0, r0)} L ${p(a0, r)} A ${r} ${r} 0 0 1 ${p(a1, r)} L ${p(a1, r0)} A ${r0} ${r0} 0 0 0 ${p(a0, r0)}`}
              fill={
                hover?.hour === h.hour
                  ? "var(--chart-3)"
                  : h.hour >= 6 && h.hour < 18
                    ? "var(--chart-1)"
                    : "var(--chart-5)"
              }
              opacity={h.minutes ? 0.9 : 0.15}
              onMouseEnter={() => setHover(h)}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
        {[0, 6, 12, 18].map((h) => {
          const a = ((h - 6) / 24) * Math.PI * 2;
          return (
            <text
              key={h}
              x={cx + Math.cos(a) * (r1 + 10)}
              y={cx + Math.sin(a) * (r1 + 10) + 3}
              textAnchor="middle"
              className="fill-muted-foreground text-[9px] font-semibold"
            >
              {hourLabel(h)}
            </text>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        {hover ? (
          <div>
            <div className="text-xs text-muted-foreground">{hourLabel(hover.hour)}</div>
            <div className="text-sm font-bold">{duration(hover.minutes)}</div>
          </div>
        ) : (
          <div className="text-[10px] font-semibold tracking-widest text-muted-foreground">24H</div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ weekday × hour matrix */

export function WeekHourMatrix({ cells }: { cells: AnyRow[] }) {
  const map = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.minutes as number]));
  const max = Math.max(1, ...cells.map((c) => c.minutes));
  return (
    <div className="no-scrollbar overflow-x-auto">
      <div className="min-w-[520px]">
        {DOW.map((d, i) => (
          <div key={d} className="flex items-center gap-1">
            <span className="w-8 text-[10px] text-muted-foreground">{d}</span>
            {Array.from({ length: 24 }).map((_, h) => {
              const v = map.get(`${i + 1}-${h}`) ?? 0;
              return (
                <div
                  key={h}
                  title={`${d} ${hourLabel(h)} — ${duration(v)}`}
                  className="m-[1px] aspect-square flex-1 rounded-[4px]"
                  style={{
                    background: v
                      ? `color-mix(in oklab, var(--chart-2) ${15 + (v / max) * 85}%, var(--muted))`
                      : "var(--muted)",
                  }}
                />
              );
            })}
          </div>
        ))}
        <div className="mt-1 flex pl-9 text-[9px] text-muted-foreground">
          {Array.from({ length: 24 }).map((_, h) => (
            <span key={h} className="flex-1 text-center">
              {h % 6 === 0 ? hourLabel(h) : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ mood map */

export function MoodMap({ points }: { points: AnyRow[] }) {
  if (!points.length) return <Empty />;
  return (
    <div className="relative h-96">
      <div className="pointer-events-none absolute inset-0 z-10 grid grid-cols-2 grid-rows-2 p-8 text-[11px] font-bold tracking-widest text-muted-foreground/70 uppercase">
        <span>Intense</span>
        <span className="text-right">Pumped</span>
        <span className="self-end">Moody</span>
        <span className="self-end text-right">Chill</span>
      </div>
      <ResponsiveContainer>
        <ScatterChart margin={{ top: 10, right: 10, bottom: 10, left: -20 }}>
          <CartesianGrid stroke="var(--border)" />
          <XAxis
            type="number"
            dataKey="valence"
            domain={[0, 1]}
            {...axis}
            tickFormatter={(v) => `${v * 100}`}
            name="Positivity"
          />
          <YAxis
            type="number"
            dataKey="energy"
            domain={[0, 1]}
            {...axis}
            tickFormatter={(v) => `${v * 100}`}
            name="Energy"
          />
          <ZAxis type="number" dataKey="minutes" range={[30, 400]} />
          <ReferenceLine x={0.5} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
          <ReferenceLine y={0.5} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
          <Tooltip
            {...tip}
            content={({ payload }) => {
              const p = payload?.[0]?.payload as AnyRow | undefined;
              if (!p) return null;
              return (
                <div className="flex items-center gap-2 rounded-xl border bg-popover p-2 text-xs shadow-lg">
                  {p.image && <img src={imgSrc(p.image)} alt="" className="size-9 rounded" />}
                  <div>
                    <div className="font-bold">{p.name}</div>
                    <div className="text-muted-foreground">{p.artist}</div>
                    <div className="mt-0.5">
                      Positivity {(p.valence * 100).toFixed(0)} · Energy{" "}
                      {(p.energy * 100).toFixed(0)}
                    </div>
                  </div>
                </div>
              );
            }}
          />
          <Scatter data={points} fill="var(--chart-1)" fillOpacity={0.65} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
