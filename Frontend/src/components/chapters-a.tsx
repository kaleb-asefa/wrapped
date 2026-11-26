import { useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  CalendarRange,
  Clock,
  Gauge,
  Gem,
  Sparkles,
  Star,
  Sun,
  Tags,
  TrendingUp,
} from "lucide-react";

import {
  BigWord,
  ChapterHeader,
  EntityRow,
  ErrorBlock,
  HBar,
  Loading,
  NeedsMeta,
  Panel,
  Segmented,
  Spectrum,
} from "@/components/kit";
import { axis, ListeningClock, MoodMap, tip, WeekHourMatrix } from "@/components/viz";
import { BarRace, RankVelocity } from "@/components/animated";
import { type AnyRow, type Kind } from "@/lib/api";
import { useLazyApi } from "@/lib/lazy";
import { date, duration, fmt, hourLabel, pct } from "@/lib/format";
import { usePeriod } from "@/lib/session";

/** Lazily fetch a chapter once it scrolls near the viewport. */
export function useChapter<T = AnyRow>(path: string, extra?: Record<string, string>) {
  const { period } = usePeriod();
  return useLazyApi<T>(path, { period, ...extra }, "600px 0px");
}

export function ChapterBody({
  q,
  children,
}: {
  q: { ref: React.Ref<HTMLDivElement>; data?: unknown; error: unknown };
  children: (d: AnyRow) => ReactNode;
}) {
  return (
    <div ref={q.ref} className="min-h-40">
      {q.error ? <ErrorBlock error={q.error} /> : q.data ? children(q.data as AnyRow) : <Loading />}
    </div>
  );
}

/* ================================================================== 01 The Climb */

export function ClimbChapter() {
  const [kind, setKind] = useState<Kind>("tracks");
  const [raceKind, setRaceKind] = useState<Kind>("artists");
  const climb = useChapter("/api/explore/climb", { kind });
  const race = useChapter("/api/explore/race", { kind: raceKind });
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="climb"
        n="01"
        title="The Climb"
        sub="How your favourites rose, fell and fought for the top spot."
      />
      <Panel
        title="Rank velocity"
        sub="Press play and watch your top 8 battle for the #1 spot over time"
        icon={<TrendingUp className="size-4" />}
        action={
          <Segmented
            size="sm"
            value={kind}
            onChange={setKind}
            options={[
              { value: "tracks", label: "Tracks" },
              { value: "artists", label: "Artists" },
              { value: "albums", label: "Albums" },
            ]}
          />
        }
      >
        <ChapterBody q={climb}>
          {(d) => (
            <RankVelocity
              periods={d.periods}
              items={d.items}
              slots={d.slots}
              granularity={d.granularity}
              kind={kind}
            />
          )}
        </ChapterBody>
      </Panel>
      <Panel
        title="All-time bar race"
        sub="Cumulative listening time. Press play to watch it build; the final frame is your #1"
        icon={<Activity className="size-4" />}
        action={
          <Segmented
            size="sm"
            value={raceKind}
            onChange={setRaceKind}
            options={[
              { value: "artists", label: "Artists" },
              { value: "tracks", label: "Tracks" },
              { value: "albums", label: "Albums" },
            ]}
          />
        }
      >
        <ChapterBody q={race}>
          {(d) => (
            <BarRace
              periods={d.periods}
              items={d.items}
              kind={raceKind}
              granularity={d.granularity}
            />
          )}
        </ChapterBody>
      </Panel>
    </section>
  );
}

/* ================================================================== 02 When you listen */

export function RhythmChapter() {
  const q = useChapter("/api/explore/rhythm");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="rhythm"
        n="02"
        title="When You Listen"
        sub="Your daily clock, your week and your streaks."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-5 lg:grid-cols-3 2xl:gap-7">
            <Panel title="Your listening clock" icon={<Clock className="size-4" />}>
              <ListeningClock hours={d.clock} size={320} />
              <div className="mt-4 text-center">
                <div className="text-xs text-muted-foreground">Peak hour</div>
                <div className="text-2xl font-black">{hourLabel(d.peak_hour)}</div>
              </div>
            </Panel>
            <Panel
              title="Chronotype"
              icon={<Sun className="size-4" />}
              info={
                <>
                  We shift the clock so your day starts at 5 AM, then take the minutes-weighted
                  average time you press play. Morning-leaning averages make you an{" "}
                  <b>early bird</b>, evening-leaning a <b>night owl</b>.
                </>
              }
            >
              <BigWord
                sub={`Your average listening moment is around ${hourLabel(Math.round(d.chronotype.mean_hour) % 24)}`}
              >
                {d.chronotype.label}
              </BigWord>
              <div className="mt-6">
                <Spectrum left="Early bird" right="Night owl" value={d.chronotype.score} />
              </div>
              <div className="mt-6 grid grid-cols-3 gap-3 text-center">
                <MiniStat label="Busiest day" value={d.busiest_weekday ?? "—"} />
                <MiniStat
                  label="Longest streak"
                  value={d.longest_streak ? `${d.longest_streak.days}d` : "—"}
                />
                <MiniStat
                  label="Active days"
                  value={`${fmt(d.active_days)}`}
                  sub={`of ${fmt(d.span_days)}`}
                />
              </div>
            </Panel>
            <Panel title="Weekday rhythm" sub="Average minutes on days you listened">
              <div className="h-72">
                <ResponsiveContainer>
                  <BarChart data={d.weekday} margin={{ left: -24 }}>
                    <XAxis dataKey="label" {...axis} />
                    <YAxis {...axis} />
                    <Tooltip {...tip} formatter={(v) => [duration(Number(v)), "Avg per day"]} />
                    <Bar dataKey="avg_minutes" radius={[8, 8, 0, 0]} fill="var(--chart-2)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Week × hour" sub="Your listening fingerprint" className="lg:col-span-2">
              <WeekHourMatrix cells={d.matrix} />
            </Panel>
            <Panel
              title="Across the year"
              sub="Total listening by month"
              icon={<CalendarRange className="size-4" />}
            >
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={d.months} margin={{ left: -24 }}>
                    <XAxis
                      dataKey="month"
                      {...axis}
                      tickFormatter={(m) => "JFMAMJJASOND"[m - 1] ?? ""}
                    />
                    <YAxis {...axis} hide />
                    <Tooltip
                      {...tip}
                      labelFormatter={(m) =>
                        new Date(2000, Number(m) - 1).toLocaleDateString("en-US", { month: "long" })
                      }
                      formatter={(v) => [duration(Number(v)), "Listening"]}
                    />
                    <Bar dataKey="minutes" radius={[6, 6, 0, 0]} fill="var(--chart-5)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {d.latest_streak && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Latest streak: {d.latest_streak.days} day(s), ending {date(d.latest_streak.end)}
                </p>
              )}
            </Panel>
          </div>
        )}
      </ChapterBody>
    </section>
  );
}

export function MiniStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-background/40 p-3">
      <div className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </div>
      <div className="mt-1 truncate text-lg font-black">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

/* ================================================================== 03 Your sound */

const QUAD = [
  { k: "pumped", label: "Pumped", d: "positive & high-energy", c: "var(--chart-3)" },
  { k: "intense", label: "Intense", d: "darker & high-energy", c: "var(--chart-4)" },
  { k: "chill", label: "Chill", d: "calm & positive", c: "var(--chart-1)" },
  { k: "moody", label: "Moody", d: "calm & downbeat", c: "var(--chart-5)" },
];

export function SoundChapter() {
  const q = useChapter("/api/explore/sound");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="sound"
        n="03"
        title="Your Sound"
        sub="The moods, energy and pace of what you play."
      />
      <ChapterBody q={q}>
        {(d) => (
          <NeedsMeta coverage={d.coverage}>
            <div className="grid gap-5 lg:grid-cols-3 2xl:gap-7">
              <Panel
                title="Your music moods"
                sub="Each dot is a top track, sized by listening time"
                className="lg:col-span-2"
                info="Tracks are placed by two audio features: positivity (valence, left → right) and energy (bottom → top). The midlines split four moods."
              >
                <MoodMap points={d.points} />
              </Panel>
              <Panel title="Your music in a word" icon={<Sparkles className="size-4" />}>
                <BigWord sub={d.headline ? `Mostly ${d.headline} listening` : undefined}>
                  {d.word}
                </BigWord>
                <div className="mt-6 space-y-3">
                  {QUAD.map((x) => (
                    <div key={x.k}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>
                          <b>{x.label}</b> <span className="text-muted-foreground">{x.d}</span>
                        </span>
                        <b>{pct(d.quadrants[x.k])}</b>
                      </div>
                      <HBar value={d.quadrants[x.k]} max={1} />
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-xs text-muted-foreground">
                  Based on {pct(d.coverage)} of your listening with audio data.
                </p>
              </Panel>
              <Panel title="Your pace" icon={<Gauge className="size-4" />}>
                <BigWord sub={`${fmt(d.averages.tempo)} BPM on average`}>{d.pace}</BigWord>
              </Panel>
              <Panel title="Your vibe" icon={<Star className="size-4" />}>
                <div className="flex flex-wrap gap-2">
                  {d.vibe.map((v: string) => (
                    <span
                      key={v}
                      className="rounded-full bg-primary/15 px-3 py-1.5 text-sm font-bold text-primary"
                    >
                      {v}
                    </span>
                  ))}
                </div>
              </Panel>
              <Panel title="Sound profile">
                <div className="h-72">
                  <ResponsiveContainer>
                    <RadarChart
                      data={[
                        "energy",
                        "valence",
                        "danceability",
                        "acousticness",
                        "speechiness",
                        "instrumentalness",
                      ].map((k) => ({
                        k: k === "valence" ? "positivity" : k,
                        v: d.averages[k] ?? 0,
                      }))}
                    >
                      <PolarGrid stroke="var(--border)" />
                      <PolarAngleAxis
                        dataKey="k"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                      />
                      <Radar
                        dataKey="v"
                        stroke="var(--chart-1)"
                        fill="var(--chart-1)"
                        fillOpacity={0.35}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </NeedsMeta>
        )}
      </ChapterBody>
    </section>
  );
}

/* ================================================================== 04 Your taste */

export function TasteChapter() {
  const q = useChapter("/api/explore/taste");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="taste"
        n="04"
        title="Your Taste"
        sub="Genres, eras and how mainstream you really are."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-5 lg:grid-cols-3 2xl:gap-7">
            <Panel
              title="Your top genres"
              icon={<Tags className="size-4" />}
              className="lg:row-span-2"
            >
              <NeedsMeta coverage={d.genre_coverage}>
                <div className="space-y-3">
                  {d.genres.slice(0, 12).map((g: AnyRow, i: number) => (
                    <div key={g.name}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="font-semibold">
                          <span className="mr-2 font-mono text-xs text-muted-foreground">
                            {i + 1}
                          </span>
                          <span className="capitalize">{g.name}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">{pct(g.share, 1)}</span>
                      </div>
                      <HBar value={g.share} max={d.genres[0].share} />
                    </div>
                  ))}
                </div>
              </NeedsMeta>
            </Panel>
            <Panel
              title="How mainstream"
              info="Every track has a popularity score from 0 to 100. We average it across everything you played, weighted by time. Under 40 is underground, 65+ is mainstream."
            >
              <BigWord
                sub={
                  d.mainstream.score != null
                    ? `Average popularity ${fmt(d.mainstream.score)}/100`
                    : undefined
                }
              >
                {d.mainstream.label ?? "—"}
              </BigWord>
              <div className="mt-5">
                <Spectrum left="Underground" right="Mainstream" value={d.mainstream.score} />
              </div>
            </Panel>
            <Panel
              title="Taste range"
              info="How many genres it takes to cover 80% of your genre-tagged listening. Fewer than 4 is a loyalist, 7+ an explorer."
            >
              <BigWord
                sub={
                  d.taste_range.count
                    ? `${d.taste_range.count} genres make up 80% of your listening`
                    : undefined
                }
              >
                {d.taste_range.label ?? "—"}
              </BigWord>
            </Panel>
            <Panel
              title="When your music was made"
              sub="Listening time by release decade"
              className="lg:col-span-2"
            >
              <NeedsMeta coverage={d.decades.length ? 1 : 0}>
                <div className="h-72">
                  <ResponsiveContainer>
                    <BarChart data={d.decades} margin={{ left: -24 }}>
                      <XAxis
                        dataKey="decade"
                        {...axis}
                        tickFormatter={(v) => `${String(v).slice(2)}s`}
                      />
                      <YAxis {...axis} hide />
                      <Tooltip
                        {...tip}
                        labelFormatter={(v) => `${v}s`}
                        formatter={(v) => [duration(Number(v)), "Listening"]}
                      />
                      <Bar dataKey="minutes" radius={[8, 8, 0, 0]} fill="var(--chart-3)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </NeedsMeta>
            </Panel>
            <Panel
              title="Hidden gems"
              sub="Low-popularity tracks you play a lot"
              icon={<Gem className="size-4" />}
            >
              {d.hidden_gems.length ? (
                d.hidden_gems.map((t: AnyRow) => (
                  <EntityRow
                    key={t.k}
                    item={{ ...t, id: t.k }}
                    kind="tracks"
                    compact
                    right={<Pop v={t.popularity} />}
                  />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No hidden gems found yet.</p>
              )}
            </Panel>
            <Panel
              title="Certified hits"
              sub="Hugely popular tracks in your rotation"
              className="lg:col-span-2"
            >
              <div className="grid gap-1 sm:grid-cols-2">
                {d.big_hits.map((t: AnyRow) => (
                  <EntityRow
                    key={t.k}
                    item={{ ...t, id: t.k }}
                    kind="tracks"
                    compact
                    right={<Pop v={t.popularity} />}
                  />
                ))}
              </div>
            </Panel>
          </div>
        )}
      </ChapterBody>
    </section>
  );
}

export function Pop({ v }: { v: number }) {
  return (
    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold tabular-nums">
      {v}
    </span>
  );
}
