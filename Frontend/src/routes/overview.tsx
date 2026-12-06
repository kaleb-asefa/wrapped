import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarDays,
  Flame,
  Mountain,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell, PageTitle } from "@/components/app-shell";
import {
  Cover,
  EntityLink,
  EntityRow,
  ErrorBlock,
  MinutesBadge,
  Panel,
  SkeletonGrid,
  Stat,
} from "@/components/kit";
import { axis, CalendarHeatmap, tip } from "@/components/viz";
import { useApi, type AnyRow, type Entity, type Favourite, type Totals } from "@/lib/api";
import { date, duration, fmt, hours, monthLabel, pct } from "@/lib/format";
import { useLazyApi } from "@/lib/lazy";
import {
  daysCovered,
  habits,
  records,
  trend,
  type Marker,
  type MarkerKind,
  type Trend,
} from "@/lib/overview";
import { usePeriod } from "@/lib/session";

export const Route = createFileRoute("/overview")({
  head: () => ({ meta: [{ title: "Overview — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Overview />
    </AppShell>
  ),
});

interface OverviewData {
  period: { label: string; key: string };
  totals: Totals;
  changes: Record<string, number | null> | null;
  top: { artist: Entity | null; track: Entity | null; album: Entity | null; genre: AnyRow | null };
  favourite: Favourite | null;
  daily: AnyRow[];
  monthly: AnyRow[];
  hours: AnyRow[];
  weekdays: AnyRow[];
  best_day: AnyRow | null;
  streak: AnyRow | null;
  most_skipped_artist: AnyRow | null;
  most_skipped_track: AnyRow | null;
}

function Overview() {
  const { period, label, mode } = usePeriod();
  const { data, error, isLoading } = useApi<OverviewData>("/api/overview", { period, mode });
  // Below-the-fold sections load only when scrolled near.
  const artists = useLazyApi<{ items: Entity[] }>("/api/top/artists", { period, mode, limit: 5 });
  const tracks = useLazyApi<{ items: Entity[] }>("/api/top/tracks", { period, mode, limit: 5 });

  if (error) return <ErrorBlock error={error} />;
  if (isLoading || !data) return <SkeletonGrid n={8} />;
  const t = data.totals;
  const c = data.changes ?? {};
  const vs = data.changes ? "vs previous period" : undefined;
  const m = data.monthly;
  const series = (k: string) => m.map((r) => r[k] ?? 0);
  const perDay = m.map((r) => r.minutes / daysCovered(r.month, t.first_day, t.last_day));
  const over = trend(data.monthly, data.daily);
  const habitLines = habits(data.hours, data.weekdays, t.skip_rate, t.shuffle_rate);
  const weighted = mode === "weighted";

  return (
    <div className="space-y-6">
      <PageTitle
        title="Your listening"
        kicker={label}
        sub={`${date(t.first_day)} – ${date(t.last_day)}`}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label={weighted ? "Weighted hours" : "Hours"}
          value={hours(t.minutes)}
          change={c.minutes}
          trend={series("minutes")}
          sub={weighted ? `of ${hours(t.raw_minutes)} h played` : (vs ?? `${fmt(t.minutes)} min`)}
        />
        <Stat
          label={weighted ? "Weighted streams" : "Streams"}
          value={fmt(t.streams)}
          change={c.streams}
          trend={series("streams")}
          sub={vs ?? "played 30s+"}
        />
        <Stat
          label="Tracks"
          value={fmt(t.tracks)}
          change={c.tracks}
          trend={series("tracks")}
          sub={vs ?? "unique songs"}
        />
        <Stat
          label="Artists"
          value={fmt(t.artists)}
          change={c.artists}
          trend={series("artists")}
          sub={vs ?? "unique artists"}
        />
        <Stat
          label="Active days"
          value={fmt(t.active_days)}
          change={c.active_days}
          trend={series("active_days")}
          sub={`of ${fmt(t.span_days)} days`}
        />
        <Stat
          label="Per day"
          value={duration(t.minutes_per_day ?? 0)}
          trend={perDay}
          sub="average"
        />
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Lines show each number month by month, oldest on the left.
      </p>

      <OverTime t={over} bestDay={data.best_day} streak={data.streak} />

      <div ref={artists.ref} className="grid gap-6 lg:grid-cols-2">
        <TopList title="Top artists" kind="artists" items={artists.data?.items} />
        <TopList title="Top tracks" kind="tracks" items={tracks.data?.items} />
      </div>
      <div ref={tracks.ref} className="grid gap-4 md:grid-cols-2">
        <TopAlbum item={data.top.album} />
        <TopGenre genre={data.top.genre} total={t.minutes} />
      </div>

      <Panel title="Listening activity" sub="Minutes per day. Greener means more">
        <CalendarHeatmap days={data.daily} />
      </Panel>

      <Panel title="Habits" sub="How and when you listen. Each links to the full chapter">
        <div className="grid gap-8 md:grid-cols-2">
          <ul className="divide-y divide-border">
            {habitLines.map((h) => (
              <li key={h.text}>
                <Link
                  to="/explore"
                  hash={h.chapter}
                  className="group flex items-center justify-between gap-3 py-3"
                >
                  <span>
                    <span className="block font-bold">{h.text}</span>
                    <span className="text-xs text-muted-foreground">{h.sub}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="space-y-3">
            {data.most_skipped_artist && (
              <Skipped
                title="Most skipped artist"
                value={data.most_skipped_artist.name}
                sub={`Skipped ${pct(data.most_skipped_artist.skip_rate)} of ${fmt(data.most_skipped_artist.plays)} plays`}
                image={data.most_skipped_artist.image}
                round
              />
            )}
            {data.most_skipped_track && (
              <Skipped
                title="Most skipped track"
                value={data.most_skipped_track.name}
                sub={`${data.most_skipped_track.artist} · ${fmt(data.most_skipped_track.skips)} skips`}
                image={data.most_skipped_track.image}
              />
            )}
          </div>
        </div>
      </Panel>

      <div className="flex flex-wrap gap-3 pt-2">
        <Link
          to="/explore"
          className="rounded-full bg-primary px-6 py-3 text-sm font-bold text-primary-foreground"
        >
          Explore the full report →
        </Link>
        <Link
          to="/charts"
          className="rounded-full border border-border px-6 py-3 text-sm font-bold hover:bg-foreground/5"
        >
          See your charts →
        </Link>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ over time */

function OverTime({
  t,
  bestDay,
  streak,
}: {
  t: Trend;
  bestDay: AnyRow | null;
  streak: AnyRow | null;
}) {
  const { markers, streakRange } = records(t, bestDay, streak);
  const y = (x: string) => t.rows.find((r) => r.x === x)?.hours ?? 0;
  const tickLabel = (x: string) => (t.unit === "month" ? monthLabel(x) : date(x));
  return (
    <Panel title="Over time" sub={t.unit === "month" ? "Hours per month" : "Hours per day"}>
      <div className="h-72">
        <ResponsiveContainer>
          <AreaChart data={t.rows} margin={{ left: -20, right: 12, top: 28 }}>
            <defs>
              <linearGradient id="ov-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="x" {...axis} tickFormatter={tickLabel} minTickGap={20} />
            <YAxis {...axis} allowDecimals={false} />
            <Tooltip
              {...tip}
              labelFormatter={(x) =>
                t.unit === "month" ? monthLabel(String(x), true) : date(String(x))
              }
              formatter={(v) => [duration(Number(v) * 60), "Listening"]}
            />
            {streakRange && (
              <ReferenceArea
                x1={streakRange[0]}
                x2={streakRange[1]}
                fill="var(--foreground)"
                fillOpacity={0.06}
              />
            )}
            <Area
              type="monotone"
              dataKey="hours"
              stroke="var(--chart-1)"
              strokeWidth={2}
              fill="url(#ov-area)"
            />
            {markers.map((mk) => (
              <ReferenceDot
                key={mk.kind}
                x={mk.x}
                y={y(mk.x)}
                r={10}
                shape={(p: { cx?: number; cy?: number }) => <Pin {...p} marker={mk} />}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {markers.length > 0 && (
        <ol className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          {markers.map((mk) => (
            <li key={mk.kind} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground text-background">
                <MarkerIcon kind={mk.kind} className="size-3.5" />
              </span>
              <span>
                <span className="block font-bold">{mk.label}</span>
                <span className="text-xs text-muted-foreground">{mk.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

const MARKER_ICONS: Record<MarkerKind, LucideIcon> = {
  peak: Mountain,
  day: CalendarDays,
  streak: Flame,
};

function MarkerIcon({ kind, ...rest }: { kind: MarkerKind } & LucideProps) {
  const Icon = MARKER_ICONS[kind];
  return <Icon aria-hidden strokeWidth={2.5} {...rest} />;
}

/** A pin above a point of the line, showing its record's icon; pins on one point stack upward. */
function Pin({ cx = 0, cy = 0, marker }: { cx?: number; cy?: number; marker: Marker }) {
  const top = cy - 16 - marker.stack * 24;
  return (
    <g>
      <line x1={cx} x2={cx} y1={cy} y2={top} stroke="var(--foreground)" strokeOpacity={0.4} />
      <circle cx={cx} cy={cy} r={3} fill="var(--foreground)" />
      <circle cx={cx} cy={top} r={10} fill="var(--foreground)" />
      <MarkerIcon
        kind={marker.kind}
        x={cx - 6}
        y={top - 6}
        width={12}
        height={12}
        className="text-background"
      />
    </g>
  );
}

/* ------------------------------------------------------------------ top lists */

function TopList({
  title,
  kind,
  items,
}: {
  title: string;
  kind: "artists" | "tracks";
  items?: Entity[];
}) {
  const [first, ...rest] = items ?? [];
  return (
    <Panel
      title={title}
      action={
        <Link
          to="/charts"
          search={{ tab: kind }}
          className="text-xs font-semibold text-primary hover:underline"
        >
          Full chart →
        </Link>
      }
    >
      {first && (
        <div className="mb-2 flex items-center gap-4 rounded-2xl bg-background/40 p-3">
          <span className="w-6 text-right font-mono text-sm font-bold text-primary">1</span>
          <Cover
            src={first.image}
            name={first.name}
            round={kind === "artists"}
            className="size-20"
          />
          <div className="min-w-0 flex-1">
            <EntityLink
              kind={kind}
              id={first.id}
              className="line-clamp-2 text-lg leading-tight font-black"
            >
              {first.name}
            </EntityLink>
            {kind === "tracks" && (
              <div className="truncate text-sm text-muted-foreground">{first.artist}</div>
            )}
          </div>
          <MinutesBadge minutes={first.minutes} streams={first.streams} />
        </div>
      )}
      {rest.map((it) => (
        <EntityRow
          key={it.id}
          item={it}
          kind={kind}
          rank={it.rank}
          compact
          right={<MinutesBadge minutes={it.minutes} streams={it.streams} />}
        />
      ))}
    </Panel>
  );
}

function TopAlbum({ item }: { item: Entity | null }) {
  return (
    <div className="glass flex items-center gap-4 rounded-3xl p-4">
      {item && <Cover src={item.image} name={item.name} className="size-12" />}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Top album
        </div>
        {item ? (
          <EntityLink kind="albums" id={item.id} className="block truncate font-bold">
            {item.name}
          </EntityLink>
        ) : (
          <div className="text-sm text-muted-foreground">—</div>
        )}
        {item && (
          <div className="truncate text-xs text-muted-foreground">
            {item.artist} · {duration(item.minutes)} · {fmt(item.streams)} plays
          </div>
        )}
      </div>
    </div>
  );
}

function TopGenre({ genre, total }: { genre: AnyRow | null; total: number }) {
  return (
    <div className="glass flex items-center justify-between gap-4 rounded-3xl p-4">
      <div className="min-w-0">
        <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Top genre
        </div>
        {genre ? (
          <>
            <div className="truncate font-bold capitalize">{genre.name}</div>
            <div className="text-xs text-muted-foreground">
              ≈ {duration(genre.minutes)} · {pct(genre.minutes / total)} of listening
            </div>
          </>
        ) : (
          <div className="text-sm text-muted-foreground">
            Genres appear once enrichment finishes.
          </div>
        )}
      </div>
      {genre && (
        <Link
          to="/charts"
          search={{ tab: "genres" }}
          className="shrink-0 text-xs font-semibold text-primary hover:underline"
        >
          All genres →
        </Link>
      )}
    </div>
  );
}

function Skipped({
  title,
  value,
  sub,
  image,
  round,
}: {
  title: string;
  value: string;
  sub: string;
  image?: string;
  round?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-background/40 p-3">
      <Cover src={image} name={value} round={round} className="size-12" />
      <div className="min-w-0">
        <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          {title}
        </div>
        <div className="truncate font-bold">{value}</div>
        <div className="truncate text-xs text-muted-foreground">{sub}</div>
      </div>
    </div>
  );
}
