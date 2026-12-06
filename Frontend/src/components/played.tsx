import type { ReactNode } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Cover, EntityLink, EntityRow, Panel } from "@/components/kit";
import { axis, tip } from "@/components/viz";
import type { PlayedData, PlayedEntity, PlayedTaste, RawWeighted } from "@/lib/api";
import { fmt, hourLabel, pct } from "@/lib/format";
import { FEATURE_LABEL, type TasteVerdicts, type Verdict } from "@/lib/played";
import { cn } from "@/lib/utils";

export const WEIGHTS =
  "Each play counts by how it started: a song you started yourself 1, the next song in an album or playlist you started ½, a shuffle pick ¼, a skip or anything under 30 s 0. Raw counts every play the same.";

const pickedOf = (e: Pick<PlayedEntity, "picked" | "plays">) =>
  `${fmt(e.picked)} of ${fmt(e.plays)} picked by you`;

/* ------------------------------------------------------------------ headline */

function Side({
  label,
  e,
  kind,
  chosen,
}: {
  label: string;
  e: PlayedEntity;
  kind: string;
  chosen?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-4">
      <Cover
        src={e.image}
        name={e.name}
        round={kind === "artists"}
        className={cn("size-20 shrink-0 md:size-24", !chosen && "opacity-80")}
      />
      <div className="min-w-0">
        <div
          className={cn(
            "text-xs font-bold tracking-widest uppercase",
            chosen ? "text-primary" : "text-muted-foreground",
          )}
        >
          {label}
        </div>
        <EntityLink kind={kind} id={e.id} className="mt-1 line-clamp-2 text-xl font-black">
          {e.name}
        </EntityLink>
        {kind !== "artists" && (
          <div className="truncate text-sm text-muted-foreground">{e.artist}</div>
        )}
        <div className="mt-1 text-sm">{pickedOf(e)}</div>
      </div>
    </div>
  );
}

export function Headline({ fav, kind }: { fav: PlayedData["favourite"]; kind: string }) {
  if (!fav) return null;
  const { most_played: most, chosen } = fav;
  const noun = kind === "artists" ? "artist" : "song";
  return (
    <Panel>
      {chosen ? (
        <div className="grid items-center gap-6 md:grid-cols-2">
          <Side label="Most played" e={most} kind={kind} />
          <Side label="Most chosen" e={chosen} kind={kind} chosen />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <Side label={`Most played and most chosen`} e={most} kind={kind} chosen />
          <p className="text-sm text-muted-foreground sm:ml-auto sm:max-w-xs">
            The {noun} you play most is also the one you start yourself most.
          </p>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ slope chart */

const ROW = 32;
const GAP = 16;
const TOP = 10;

const moveColor = (e: PlayedEntity) => {
  const move = e.raw_rank - e.weighted_rank;
  return move > 0 ? "var(--chart-1)" : move < 0 ? "var(--chart-4)" : "var(--muted-foreground)";
};

/** Each column lists every entry by its own ranking (past the top 10 dimmed, under a rule); a
 *  line joins an entry's two places: green when weighting lifts it, red when it drops. Labels
 *  are HTML and only the lines are a stretched SVG, so text keeps its size on a phone. */
export function SlopeChart({ rows }: { rows: PlayedEntity[] }) {
  const left = [...rows].sort((a, b) => a.raw_rank - b.raw_rank);
  const right = [...rows].sort((a, b) => a.weighted_rank - b.weighted_rank);
  const y = (i: number) => i * ROW + ROW / 2 + (i >= TOP ? GAP : 0);
  const height = y(rows.length - 1) + ROW / 2;

  const column = (list: PlayedEntity[], side: "raw" | "weighted") =>
    list.map((e, i) => (
      <div
        key={e.k}
        className={cn(
          "absolute inset-x-0 flex items-center gap-2 text-sm",
          side === "raw" && "flex-row-reverse",
          i >= TOP && "text-muted-foreground",
        )}
        style={{ top: y(i) - ROW / 2, height: ROW }}
        title={`${e.name}: #${e.raw_rank} raw, #${e.weighted_rank} weighted · ${pickedOf(e)}`}
      >
        <span className="size-2 shrink-0 rounded-full" style={{ background: moveColor(e) }} />
        <span className="w-6 shrink-0 text-center font-mono text-xs text-muted-foreground tabular-nums">
          {side === "raw" ? e.raw_rank : e.weighted_rank}
        </span>
        <span className="min-w-0 truncate">{e.name}</span>
      </div>
    ));

  return (
    <div>
      <div className="mb-2 grid grid-cols-[1fr_3rem_1fr] sm:grid-cols-[1fr_10rem_1fr] text-[11px] tracking-widest uppercase">
        <span className="text-right text-muted-foreground">Raw</span>
        <span />
        <span className="font-bold text-primary">Weighted</span>
      </div>
      <div
        className="relative grid grid-cols-[1fr_3rem_1fr] sm:grid-cols-[1fr_10rem_1fr]"
        style={{ height }}
      >
        {rows.length > TOP && (
          <div
            className="absolute inset-x-0 border-t border-dashed border-border"
            style={{ top: y(TOP) - ROW / 2 - GAP / 2 }}
          />
        )}
        <div className="relative min-w-0">{column(left, "raw")}</div>
        <svg
          className="h-full w-full"
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          {rows.map((e) => {
            const flat = e.raw_rank === e.weighted_rank;
            return (
              <line
                key={e.k}
                x1={0}
                x2={100}
                y1={y(left.indexOf(e))}
                y2={y(right.indexOf(e))}
                stroke={moveColor(e)}
                strokeWidth={flat ? 1.5 : 2.5}
                strokeOpacity={flat ? 0.5 : 0.9}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        <div className="relative min-w-0">{column(right, "weighted")}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ lists */

export function PickedList({
  title,
  sub,
  rows,
  kind,
}: {
  title: string;
  sub: string;
  rows: PlayedEntity[];
  kind: string;
}) {
  if (!rows.length) return null;
  return (
    <Panel title={title} sub={sub}>
      {rows.map((e) => (
        <EntityRow
          key={e.k}
          item={e}
          kind={kind}
          compact
          right={
            <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              <b className="text-sm text-foreground">{fmt(e.picked)}</b> of {fmt(e.plays)}
              <br />
              picked
            </span>
          }
        />
      ))}
    </Panel>
  );
}

/* ------------------------------------------------------------------ taste, both ways */

const RAW = "var(--chart-5)";
const WEIGHTED = "var(--chart-1)";

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full" style={{ background: RAW }} />
        Raw: every play
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full" style={{ background: WEIGHTED }} />
        Weighted: by how it started
      </span>
    </div>
  );
}

/** A card whose subtitle is its verdict; without data it says what is still missing. */
function TasteCard({
  title,
  verdict,
  missing,
  className,
  children,
}: {
  title: string;
  verdict: Verdict | null;
  missing: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Panel
      title={title}
      sub={
        verdict ? (
          <span className={cn(!verdict.same && "text-foreground")}>{verdict.line}</span>
        ) : null
      }
      className={className}
    >
      {verdict ? children : <p className="text-sm text-muted-foreground">{missing}</p>}
    </Panel>
  );
}

/** Two thin bars per row, raw above weighted, scaled to the largest share in the card. */
function PairedBars({ rows }: { rows: (RawWeighted & { label: string })[] }) {
  const max = Math.max(...rows.flatMap((r) => [r.raw ?? 0, r.weighted ?? 0]), 0.0001);
  const bar = (v: number | null, color: string) => (
    <div className="flex items-center gap-2">
      <div className="h-1.5 flex-1 rounded-full bg-foreground/5">
        <div
          className="h-full rounded-full"
          style={{ width: `${((v ?? 0) / max) * 100}%`, background: color }}
        />
      </div>
      <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{pct(v)}</span>
    </div>
  );
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[7rem_1fr] items-center gap-3">
          <span className="truncate text-sm capitalize">{r.label}</span>
          <div className="space-y-1">
            {bar(r.raw, RAW)}
            {bar(r.weighted, WEIGHTED)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** One line per value: a grey dot for raw and a green dot for weighted on the same scale. */
function Dumbbells({
  rows,
}: {
  rows: (RawWeighted & { label: string; min: number; max: number; show: (v: number) => string })[];
}) {
  const at = (v: number, min: number, max: number) =>
    `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`;
  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[7rem_1fr_5.5rem] items-center gap-3">
          <span className="text-sm">{r.label}</span>
          <div className="relative h-3">
            <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
            {r.raw != null && r.weighted != null && (
              <>
                <span
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
                  style={{ left: at(r.raw, r.min, r.max), background: RAW }}
                />
                <span
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
                  style={{ left: at(r.weighted, r.min, r.max), background: WEIGHTED }}
                />
              </>
            )}
          </div>
          <span className="text-right text-xs text-muted-foreground tabular-nums">
            {r.raw != null && r.weighted != null ? `${r.show(r.raw)} → ${r.show(r.weighted)}` : "—"}
          </span>
        </div>
      ))}
    </div>
  );
}

const score = (v: number) => fmt(v * 100);

export function TasteSection({ taste, verdicts }: { taste: PlayedTaste; verdicts: TasteVerdicts }) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Your taste, both ways</h2>
          <p className="text-sm text-muted-foreground">The same plays, counted raw and weighted.</p>
        </div>
        <Legend />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <TasteCard title="Genres" verdict={verdicts.genres} missing="Genres are still loading.">
          <PairedBars rows={taste.genres.map((g) => ({ ...g, label: g.name }))} />
        </TasteCard>
        <TasteCard
          title="Sound"
          verdict={verdicts.sound}
          missing="Audio features are still loading."
        >
          <Dumbbells
            rows={taste.sound.map((f) =>
              f.key === "tempo"
                ? {
                    ...f,
                    label: "Tempo, BPM",
                    min: 60,
                    max: 180,
                    show: (v) => fmt(v),
                  }
                : { ...f, label: FEATURE_LABEL[f.key], min: 0, max: 1, show: score },
            )}
          />
        </TasteCard>
        <TasteCard title="Era" verdict={verdicts.era} missing="Release dates are still loading.">
          <PairedBars
            rows={taste.era.decades
              .filter((d) => (d.raw ?? 0) >= 0.005 || (d.weighted ?? 0) >= 0.005)
              .map((d) => ({ ...d, label: `${d.decade}s` }))}
          />
        </TasteCard>
        <TasteCard
          title="Mainstream"
          verdict={verdicts.mainstream}
          missing="Popularity data is still loading."
        >
          <Dumbbells
            rows={[
              { ...taste.mainstream, label: "Popularity", min: 0, max: 100, show: (v) => fmt(v) },
            ]}
          />
          <p className="mt-4 text-xs text-muted-foreground">
            Spotify's popularity score of the songs you play, 0 to 100.
          </p>
        </TasteCard>
        <TasteCard
          title="When"
          verdict={verdicts.hours}
          missing="Nothing played in this period."
          className="lg:col-span-2"
        >
          <div className="h-56">
            <ResponsiveContainer>
              <LineChart data={taste.hours} margin={{ left: 16, right: 16 }}>
                <XAxis
                  dataKey="hour"
                  {...axis}
                  tickFormatter={(h) => hourLabel(Number(h))}
                  interval={2}
                />
                <YAxis {...axis} hide />
                <Tooltip
                  {...tip}
                  labelFormatter={(h) => hourLabel(Number(h))}
                  formatter={(v, n) => [pct(Number(v), 1), n === "raw" ? "Raw" : "Weighted"]}
                />
                <Line
                  dataKey="raw"
                  stroke={RAW}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="weighted"
                  stroke={WEIGHTED}
                  strokeWidth={2.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </TasteCard>
      </div>
    </section>
  );
}
