import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { BigWord, Cover, EntityLink, EntityRow, Panel } from "@/components/kit";
import { axis, tip } from "@/components/viz";
import type { PlayedData, PlayedEntity, PlayedStarts } from "@/lib/api";
import { fmt, monthLabel, pct } from "@/lib/format";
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

/* ------------------------------------------------------------------ how songs start */

const STARTS: { key: keyof Omit<PlayedStarts, "plays">; label: string; color: string }[] = [
  { key: "picked", label: "Started by you", color: "var(--chart-1)" },
  { key: "in_order", label: "Next in order", color: "var(--chart-2)" },
  { key: "shuffled", label: "Shuffle", color: "var(--chart-3)" },
  { key: "skipped", label: "Skipped", color: "var(--chart-4)" },
];

/** "1 in 8": how often a song that plays is one you started yourself. */
function oneIn(share: number) {
  return share > 0 ? `1 in ${fmt(Math.max(1, Math.round(1 / share)))}` : "None";
}

export function StartsCard({ starts }: { starts: NonNullable<PlayedData["starts"]> }) {
  return (
    <Panel title="How your songs start" sub="Share of plays each month, by what started them">
      <BigWord sub="songs that played were ones you started yourself">
        {oneIn(starts.picked)}
      </BigWord>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {STARTS.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
            {s.label} {pct(starts[s.key])}
          </span>
        ))}
      </div>
      <div className="mt-4 h-56">
        <ResponsiveContainer>
          <BarChart data={starts.monthly} margin={{ left: 0, right: 0 }}>
            <XAxis dataKey="month" {...axis} tickFormatter={(m) => monthLabel(String(m))} />
            <YAxis {...axis} hide domain={[0, 1]} />
            <Tooltip
              {...tip}
              labelFormatter={(m) => monthLabel(String(m), true)}
              formatter={(v, n) => [pct(Number(v)), STARTS.find((s) => s.key === n)?.label ?? n]}
            />
            {STARTS.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="s"
                fill={s.color}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
