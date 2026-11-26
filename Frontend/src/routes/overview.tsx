import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarCheck,
  Clock,
  Disc3,
  Flame,
  Headphones,
  Library,
  Lightbulb,
  Mic2,
  Music2,
  Podcast,
  SkipForward,
  Tags,
  ThumbsDown,
  Users,
} from "lucide-react";
import { motion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
import { useApi, type AnyRow, type Entity, type Totals } from "@/lib/api";
import { useLazyApi } from "@/lib/lazy";
import { date, DOW, duration, fmt, hourLabel, hours, monthLabel, pct } from "@/lib/format";
import { usePeriod } from "@/lib/session";

export const Route = createFileRoute("/overview")({
  head: () => ({ meta: [{ title: "Overview — WrappedLab" }] }),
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
  daily: AnyRow[];
  monthly: AnyRow[];
  hours: AnyRow[];
  weekdays: AnyRow[];
  best_day: AnyRow | null;
  streak: AnyRow | null;
  most_skipped_artist: AnyRow | null;
  most_skipped_track: AnyRow | null;
  fun_facts: string[];
}

function Overview() {
  const { period, label } = usePeriod();
  const { data, error, isLoading } = useApi<OverviewData>("/api/overview", { period });
  // Below-the-fold sections load only when scrolled near.
  const artists = useLazyApi<{ items: Entity[] }>("/api/top/artists", { period, limit: 5 });
  const tracks = useLazyApi<{ items: Entity[] }>("/api/top/tracks", { period, limit: 5 });
  const pods = useLazyApi<{ totals: AnyRow; shows: AnyRow[] }>("/api/podcasts", { period });

  if (error) return <ErrorBlock error={error} />;
  if (isLoading || !data) return <SkeletonGrid n={8} />;
  const t = data.totals;
  const c = data.changes ?? {};
  const vs = data.changes ? "vs previous period" : undefined;

  return (
    <div className="space-y-6">
      <PageTitle
        title="Your listening"
        sub={`${label} · ${date(t.first_day)} – ${date(t.last_day)}`}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Hours"
          value={hours(t.minutes)}
          icon={<Clock className="size-4" />}
          change={c.minutes}
          sub={vs ?? `${fmt(t.minutes)} min`}
          className="col-span-2 lg:col-span-1"
        />
        <Stat
          label="Streams"
          value={fmt(t.streams)}
          icon={<Headphones className="size-4" />}
          change={c.streams}
          sub={vs ?? "played 30s+"}
        />
        <Stat
          label="Tracks"
          value={fmt(t.tracks)}
          icon={<Music2 className="size-4" />}
          change={c.tracks}
          sub={vs ?? "unique songs"}
        />
        <Stat
          label="Artists"
          value={fmt(t.artists)}
          icon={<Users className="size-4" />}
          change={c.artists}
          sub={vs ?? "unique artists"}
        />
        <Stat
          label="Active days"
          value={fmt(t.active_days)}
          icon={<CalendarCheck className="size-4" />}
          change={c.active_days}
          sub={`of ${fmt(t.span_days)} days`}
        />
        <Stat
          label="Per day"
          value={duration(t.minutes_per_day ?? 0)}
          icon={<Flame className="size-4" />}
          sub="average"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <TopCard
          label="Top artist"
          icon={<Mic2 className="size-4" />}
          item={data.top.artist}
          kind="artists"
        />
        <TopCard
          label="Top track"
          icon={<Music2 className="size-4" />}
          item={data.top.track}
          kind="tracks"
        />
        <TopCard
          label="Top album"
          icon={<Disc3 className="size-4" />}
          item={data.top.album}
          kind="albums"
        />
        <GenreCard genre={data.top.genre} total={t.minutes} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Panel
          title="Listening activity"
          sub="Minutes per day. Darker means more"
          icon={<CalendarCheck className="size-4" />}
        >
          <CalendarHeatmap days={data.daily} />
        </Panel>
        <Panel title="Highlights" icon={<Lightbulb className="size-4" />}>
          <div className="space-y-3">
            {data.best_day && (
              <Highlight
                icon={<Flame className="size-4" />}
                title="Biggest day"
                value={`${date(data.best_day.date)} · ${duration(data.best_day.minutes)}`}
                sub={`${fmt(data.best_day.streams)} plays, mostly “${data.best_day.top_track}”`}
              />
            )}
            {data.streak && (
              <Highlight
                icon={<CalendarCheck className="size-4" />}
                title="Longest streak"
                value={`${data.streak.days} days in a row`}
                sub={`${date(data.streak.start)} → ${date(data.streak.end)}`}
              />
            )}
            {data.most_skipped_artist && (
              <Highlight
                icon={<ThumbsDown className="size-4" />}
                title="Most skipped artist"
                value={data.most_skipped_artist.name}
                sub={`Skipped ${pct(data.most_skipped_artist.skip_rate)} of ${fmt(data.most_skipped_artist.plays)} plays`}
                image={data.most_skipped_artist.image}
                round
              />
            )}
            {data.most_skipped_track && (
              <Highlight
                icon={<SkipForward className="size-4" />}
                title="Most skipped track"
                value={data.most_skipped_track.name}
                sub={`${data.most_skipped_track.artist} · ${fmt(data.most_skipped_track.skips)} skips`}
                image={data.most_skipped_track.image}
              />
            )}
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Over time" sub="Hours per month" className="xl:col-span-2">
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart
                data={data.monthly.map((m) => ({ ...m, hours: m.minutes / 60 }))}
                margin={{ left: -20, right: 6, top: 6 }}
              >
                <defs>
                  <linearGradient id="ov-area" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="month"
                  {...axis}
                  tickFormatter={(m) => monthLabel(m)}
                  minTickGap={20}
                />
                <YAxis {...axis} />
                <Tooltip
                  {...tip}
                  labelFormatter={(m) => monthLabel(String(m), true)}
                  formatter={(v) => [`${fmt(Number(v), 1)} h`, "Listening"]}
                />
                <Area
                  type="monotone"
                  dataKey="hours"
                  stroke="var(--chart-1)"
                  strokeWidth={2.5}
                  fill="url(#ov-area)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Did you know?" icon={<Lightbulb className="size-4" />}>
          <ul className="space-y-3">
            {data.fun_facts.map((f, i) => (
              <motion.li
                key={f}
                initial={{ opacity: 0, x: -10 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className="flex gap-3 text-sm"
              >
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                {f}
              </motion.li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="By hour" sub="When your music plays">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={data.hours} margin={{ left: -20 }}>
                <XAxis
                  dataKey="hour"
                  {...axis}
                  tickFormatter={(h) => (h % 6 === 0 ? hourLabel(h) : "")}
                  interval={0}
                />
                <YAxis {...axis} hide />
                <Tooltip
                  {...tip}
                  labelFormatter={(h) => hourLabel(Number(h))}
                  formatter={(v) => [duration(Number(v)), "Listening"]}
                />
                <Bar dataKey="minutes" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="By weekday">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={data.weekdays} margin={{ left: -20 }}>
                <XAxis dataKey="dow" {...axis} tickFormatter={(d) => DOW[d - 1] ?? ""} />
                <YAxis {...axis} hide />
                <Tooltip
                  {...tip}
                  labelFormatter={(d) => DOW[Number(d) - 1]}
                  formatter={(v) => [duration(Number(v)), "Listening"]}
                />
                <Bar dataKey="minutes" fill="var(--chart-5)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div ref={artists.ref} className="grid gap-4 lg:grid-cols-2">
        <QuickList title="Top artists" kind="artists" items={artists.data?.items} />
        <QuickList title="Top tracks" kind="tracks" items={tracks.data?.items} />
      </div>
      <div ref={tracks.ref} />
      <div ref={pods.ref} />

      {pods.data && pods.data.totals.plays > 0 && (
        <Panel
          title="Podcasts & audiobooks"
          icon={<Podcast className="size-4" />}
          sub={`${hours(pods.data.totals.minutes)} hours across ${pods.data.totals.shows} shows`}
        >
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {pods.data.shows.slice(0, 6).map((s) => (
              <div
                key={s.name}
                className="flex items-center gap-3 rounded-2xl bg-background/40 p-3"
              >
                <Cover name={s.name} className="size-10" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{s.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {fmt(s.episodes)} episodes · {duration(s.minutes)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

function TopCard({
  label,
  icon,
  item,
  kind,
}: {
  label: string;
  icon: React.ReactNode;
  item: Entity | null;
  kind: string;
}) {
  if (!item)
    return <div className="glass rounded-3xl p-5 text-sm text-muted-foreground">{label}: —</div>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass group relative overflow-hidden rounded-3xl p-5"
    >
      <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <span className="text-primary">{icon}</span>
        {label}
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Cover
          src={item.image}
          name={item.name}
          round={kind === "artists"}
          className="size-20 shadow-lg transition group-hover:scale-105"
        />
        <div className="min-w-0">
          <EntityLink
            kind={kind}
            id={item.id}
            className="line-clamp-2 text-lg leading-tight font-black"
          >
            {item.name}
          </EntityLink>
          {kind !== "artists" && (
            <div className="truncate text-sm text-muted-foreground">{item.artist}</div>
          )}
          <div className="mt-1 text-xs text-muted-foreground">
            {duration(item.minutes)} · {fmt(item.streams)} plays
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function GenreCard({ genre, total }: { genre: AnyRow | null; total: number }) {
  return (
    <div className="glass relative overflow-hidden rounded-3xl p-5">
      <div className="absolute -top-10 -right-10 size-40 rounded-full bg-chart-5/25 blur-2xl" />
      <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <Tags className="size-4 text-primary" /> Top genre
      </div>
      {genre ? (
        <>
          <div className="mt-4 text-2xl font-black capitalize">{genre.name}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            ≈ {duration(genre.minutes)} · {pct(genre.minutes / total)} of listening
          </div>
          <Link
            to="/charts"
            search={{ tab: "genres" }}
            className="mt-3 inline-block text-xs font-semibold text-primary hover:underline"
          >
            All genres →
          </Link>
        </>
      ) : (
        <div className="mt-4 text-sm text-muted-foreground">
          Genres appear once enrichment finishes.
        </div>
      )}
    </div>
  );
}

function Highlight({
  icon,
  title,
  value,
  sub,
  image,
  round,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  sub: string;
  image?: string;
  round?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-background/40 p-3">
      {image ? (
        <Cover src={image} name={value} round={round} className="size-11" />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          {icon}
        </span>
      )}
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

function QuickList({
  title,
  kind,
  items,
}: {
  title: string;
  kind: "artists" | "tracks";
  items?: Entity[];
}) {
  return (
    <Panel
      title={title}
      icon={<Library className="size-4" />}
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
      {items?.map((it) => (
        <EntityRow
          key={it.id}
          item={it}
          kind={kind}
          rank={it.rank}
          right={<MinutesBadge minutes={it.minutes} streams={it.streams} />}
        />
      ))}
    </Panel>
  );
}
