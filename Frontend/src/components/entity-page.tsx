import { useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  Headphones,
  Pause,
  Play,
  Repeat,
  SkipForward,
  Trophy,
} from "lucide-react";
import { useEffect } from "react";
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

import { MiniStat } from "@/components/chapters-a";
import { TopFansPanel } from "@/components/fans";
import {
  Cover,
  EntityLink,
  EntityRow,
  ErrorBlock,
  Loading,
  MinutesBadge,
  Panel,
  Stat,
} from "@/components/kit";
import { axis, peakCells, tip } from "@/components/viz";
import { useApi, type AnyRow } from "@/lib/api";
import { albumPreview, trackPreview, usePreview, warm } from "@/lib/preview";
import {
  date,
  dateTime,
  DOW,
  duration,
  fmt,
  hourLabel,
  hours,
  monthLabel,
  pct,
} from "@/lib/format";
import { usePeriod } from "@/lib/session";

const KEYS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

export function EntityPage({ kind, id }: { kind: "artist" | "track" | "album"; id: string }) {
  const { period, label, mode } = usePeriod();
  const router = useRouter();
  const { data, error, isLoading } = useApi<AnyRow>(`/api/entity/${kind}`, { id, period, mode });
  if (error) return <ErrorBlock error={error} />;
  if (isLoading || !data) return <Loading className="min-h-[50vh]" />;
  const info = data.info;
  const meta = data.meta;
  return (
    <div className="space-y-6">
      <button
        onClick={() => router.history.back()}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back
      </button>

      <section className="glass relative overflow-hidden rounded-[2rem] p-6 md:p-8">
        <div className="absolute -top-20 -left-20 size-72 rounded-full bg-primary/25 blur-3xl" />
        <div className="relative flex flex-col items-center gap-6 md:flex-row md:items-end">
          <Cover
            src={info.image}
            name={info.name}
            round={kind === "artist"}
            className="size-44 shadow-2xl md:size-52"
          />
          <div className="min-w-0 text-center md:text-left">
            <div className="text-xs font-bold tracking-widest text-primary uppercase">
              {kind} · #{info.rank ?? "—"} {label !== "All time" ? `in ${label}` : "all time"}
            </div>
            <h1 className="mt-2 text-4xl leading-tight font-black tracking-tight md:text-6xl">
              {info.name}
            </h1>
            {kind !== "artist" && (
              <EntityLink
                kind="artists"
                id={info.artist}
                className="mt-1 block text-lg text-muted-foreground"
              >
                {info.artist}
              </EntityLink>
            )}
            {kind === "track" && info.album && (
              <div className="text-sm text-muted-foreground">{info.album}</div>
            )}
            {kind === "artist" && meta?.genres?.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-1.5 md:justify-start">
                {meta.genres.map((g: string) => (
                  <span
                    key={g}
                    className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold capitalize"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}
            {kind === "track" && info.track_id && (
              <Preview src={trackPreview(info.track_id)} label="30s preview" />
            )}
            {kind === "album" && info.artist && info.name && (
              <Preview src={albumPreview(info.artist, info.name)} label="Play the top song" />
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Listening"
          value={`${hours(info.minutes)} h`}
          sub={`${pct(info.share, 1)} of everything`}
        />
        <Stat
          label="Streams"
          value={fmt(info.streams)}
          sub={`${fmt(info.plays)} plays incl. skips`}
        />
        <Stat label="Days" value={fmt(info.days)} sub="different days" />
        <Stat
          label="Skip rate"
          value={pct(info.skip_rate)}
          sub={kind === "artist" ? `${fmt(info.track_count)} different tracks` : undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Listening over time" sub="Minutes per month" className="lg:col-span-2">
          <div className="h-60">
            <ResponsiveContainer>
              <AreaChart data={data.monthly} margin={{ left: -20 }}>
                <defs>
                  <linearGradient id="ent" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.4} />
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
                  formatter={(v) => [duration(Number(v)), "Listening"]}
                />
                <Area
                  dataKey="minutes"
                  type="monotone"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  fill="url(#ent)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="The story">
          <div className="space-y-3 text-sm">
            {data.first_play && (
              <MiniStat
                label="First play"
                value={dateTime(data.first_play.at)}
                sub={kind !== "track" ? `with “${data.first_play.track}”` : undefined}
              />
            )}
            <MiniStat label="Last play" value={dateTime(info.last_played)} />
            {data.best_day && (
              <MiniStat
                label="Biggest day"
                value={date(data.best_day.date)}
                sub={`${fmt(data.best_day.streams)} plays · ${duration(data.best_day.minutes)}`}
              />
            )}
            {data.binge > 1 && <MiniStat label="Longest loop" value={`${data.binge}× in a row`} />}
          </div>
        </Panel>
        {kind === "track" && meta ? (
          <Panel title="Sound">
            <div className="grid grid-cols-2 gap-2">
              {meta.tempo != null && <MiniStat label="Tempo" value={`${fmt(meta.tempo)} BPM`} />}
              {meta.key != null && meta.key >= 0 && (
                <MiniStat
                  label="Key"
                  value={`${KEYS[meta.key]} ${meta.mode === 1 ? "major" : "minor"}`}
                />
              )}
              {meta.energy != null && <MiniStat label="Energy" value={fmt(meta.energy * 100)} />}
              {meta.valence != null && (
                <MiniStat label="Positivity" value={fmt(meta.valence * 100)} />
              )}
              {meta.danceability != null && (
                <MiniStat label="Danceability" value={fmt(meta.danceability * 100)} />
              )}
              {meta.popularity != null && (
                <MiniStat label="Popularity" value={`${meta.popularity}/100`} />
              )}
              {meta.release_date && <MiniStat label="Released" value={date(meta.release_date)} />}
            </div>
          </Panel>
        ) : kind === "artist" && meta ? (
          <Panel title="About">
            <div className="grid grid-cols-2 gap-2">
              {meta.fans != null && <MiniStat label="Deezer fans" value={fmt(meta.fans)} />}
              {meta.country && <MiniStat label="Origin" value={meta.country} />}
              <MiniStat label="Albums played" value={fmt(data.albums?.length)} />
            </div>
          </Panel>
        ) : (
          <Panel title="Ending">
            <div className="space-y-2 text-sm">
              {(data.reason_end ?? []).slice(0, 4).map((r: AnyRow) => (
                <div key={r.reason} className="flex justify-between">
                  <span className="capitalize">{r.reason}</span>
                  <span className="text-muted-foreground">{fmt(r.plays)}</span>
                </div>
              ))}
            </div>
          </Panel>
        )}
        <Panel title="By hour" sub="When you play it">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={data.hours} margin={{ left: 0 }}>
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
                <Bar dataKey="minutes" radius={[4, 4, 0, 0]}>
                  {peakCells(data.hours, "minutes")}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="By weekday" sub="Total listening per day of the week">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={data.weekdays} margin={{ left: 0 }}>
                <XAxis dataKey="dow" {...axis} tickFormatter={(d) => DOW[d - 1] ?? ""} />
                <YAxis {...axis} hide />
                <Tooltip
                  {...tip}
                  labelFormatter={(d) => DOW[Number(d) - 1]}
                  formatter={(v) => [duration(Number(v)), "Listening"]}
                />
                <Bar dataKey="minutes" radius={[4, 4, 0, 0]}>
                  {peakCells(data.weekdays, "minutes")}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        {kind === "artist" && <TopFansPanel artist={info.name ?? id} />}
      </div>

      {data.tracks?.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Panel title={kind === "album" ? "Tracks you played" : "Top tracks"}>
            {data.tracks.slice(0, 25).map((t: AnyRow, i: number) => (
              <EntityRow
                key={t.id}
                item={t}
                kind="tracks"
                rank={i + 1}
                sub={kind === "artist" ? t.album : undefined}
                right={<MinutesBadge minutes={t.minutes} streams={t.streams} />}
              />
            ))}
          </Panel>
          {data.albums?.length > 0 && (
            <Panel title="Albums">
              {data.albums.map((a: AnyRow, i: number) => (
                <EntityRow
                  key={a.id}
                  item={a}
                  kind="albums"
                  rank={i + 1}
                  sub={`${a.track_count} tracks played`}
                  right={<MinutesBadge minutes={a.minutes} />}
                />
              ))}
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}

function Preview({ src, label }: { src: string; label: string }) {
  const { state, toggle } = usePreview(src);
  // Opening the page is a good sign the button will be pressed.
  useEffect(() => warm(src), [src]);
  if (state === "missing") {
    return <div className="mt-4 text-sm text-muted-foreground">No preview available</div>;
  }
  return (
    <button
      onClick={toggle}
      className="mt-4 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
    >
      {state === "idle" ? <Play className="size-4" /> : <Pause className="size-4" />} {label}
    </button>
  );
}
