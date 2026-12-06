import { useContext, useState, type ReactNode } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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
import { axis, ListeningClock, MoodMap, peakCells, tip } from "@/components/viz";
import { BarRace, RankVelocity } from "@/components/animated";
import { type AnyRow, type Kind } from "@/lib/api";
import { LoadAllChapters } from "@/lib/hold-chapter";
import { useLazyApi } from "@/lib/lazy";
import { date, duration, fmt, hourLabel, pct } from "@/lib/format";
import { usePeriod } from "@/lib/session";
import { cn } from "@/lib/utils";

/** Lazily fetch a chapter once it scrolls near the viewport. */
export function useChapter<T = AnyRow>(path: string, extra?: Record<string, string>) {
  const { period, mode } = usePeriod();
  // A margin taller than any page makes every chapter count as "near" and load right away.
  const margin = useContext(LoadAllChapters) ? "100000px 0px" : "600px 0px";
  return useLazyApi<T>(path, { period, mode, ...extra }, margin);
}

export function ChapterBody({
  q,
  children,
  pending,
}: {
  q: { ref: React.Ref<HTMLDivElement>; data?: unknown; error: unknown };
  children: (d: AnyRow) => ReactNode;
  /** Height to hold while loading, so the content below doesn't jump when the data lands. */
  pending?: string;
}) {
  return (
    <div ref={q.ref} className={cn("min-h-40", !q.data && !q.error && pending)}>
      {q.error ? <ErrorBlock error={q.error} /> : q.data ? children(q.data as AnyRow) : <Loading />}
    </div>
  );
}

/* ================================================================== 01 Trending over time */

export function ClimbChapter() {
  const [kind, setKind] = useState<"artists" | "albums">("artists");
  const [raceKind, setRaceKind] = useState<Kind>("artists");
  const climb = useChapter("/api/explore/climb", { kind });
  const race = useChapter("/api/explore/race", { kind: raceKind });
  const unit = climb.data?.granularity === "week" ? "week" : "month";
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="climb"
        n="01"
        title="Trending Over Time"
        sub="How your favourites rose, fell and fought for the top spot."
      />
      <Panel
        title={`Your top ${kind} lately`}
        info={
          <>
            The lines show who led your recent listening as of each {unit}, not who won that {unit}:
            every {unit} counts half as much as the one after it. So in October, October counts
            fully, September half, August a quarter. Every {unit}, all your {kind} compete for the
            10 lines. A newcomer has to beat a line already on the chart by a clear margin to take
            its place, and then shows up that same {unit}; a line you stop playing drops off. The
            line under the date names who you actually played most that {unit}.
          </>
        }
        action={
          <Segmented
            size="sm"
            value={kind}
            onChange={setKind}
            options={[
              { value: "artists", label: "Artists" },
              { value: "albums", label: "Albums" },
            ]}
          />
        }
      >
        <ChapterBody q={climb} pending="min-h-[520px]">
          {(d) => (
            <RankVelocity
              periods={d.periods}
              items={d.items}
              slots={d.slots}
              coverage={d.coverage}
              periodTop={d.period_top}
              periodMinutes={d.period_minutes}
              granularity={d.granularity}
              kind={kind}
            />
          )}
        </ChapterBody>
      </Panel>
      <Panel
        title="Running totals"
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
        <ChapterBody q={race} pending="min-h-[520px]">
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
          <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
            <Panel
              title="Your daily clock"
              className="lg:col-span-2"
              info={
                <>
                  We shift the clock so your day starts at 5 AM, then take the minutes-weighted
                  average time you press play. Morning-leaning averages make you an{" "}
                  <b>early bird</b>, evening-leaning a <b>night owl</b>.
                </>
              }
            >
              <div className="grid items-center gap-8 md:grid-cols-2">
                <div>
                  <BigWord
                    sub={`Your average listening moment is around ${hourLabel(Math.round(d.chronotype.mean_hour) % 24)}`}
                  >
                    {d.chronotype.label}
                  </BigWord>
                  <div className="mt-6 max-w-md">
                    <Spectrum left="Early bird" right="Night owl" value={d.chronotype.score} />
                  </div>
                  <div className="mt-6 grid max-w-md grid-cols-3 gap-3 text-center">
                    <MiniStat label="Peak hour" value={hourLabel(d.peak_hour)} />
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
                </div>
                <div className="justify-self-center">
                  <ListeningClock hours={d.clock} size={300} />
                </div>
              </div>
            </Panel>
            <Panel title="Weekday rhythm" sub="Average minutes on days you listened">
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={d.weekday} margin={{ left: -24 }}>
                    <XAxis dataKey="label" {...axis} />
                    <YAxis {...axis} />
                    <Tooltip {...tip} formatter={(v) => [duration(Number(v)), "Avg per day"]} />
                    <Bar dataKey="avg_minutes" radius={[6, 6, 0, 0]}>
                      {peakCells(d.weekday, "avg_minutes")}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Across the year" sub="Total listening by calendar month">
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart
                    data={d.months.map((m: AnyRow) => ({ ...m, hours: m.minutes / 60 }))}
                    margin={{ left: -24 }}
                  >
                    <XAxis
                      dataKey="month"
                      {...axis}
                      tickFormatter={(m) => "JFMAMJJASOND"[m - 1] ?? ""}
                    />
                    <YAxis {...axis} allowDecimals={false} tickFormatter={(v) => `${v}h`} />
                    <Tooltip
                      {...tip}
                      labelFormatter={(m) =>
                        new Date(2000, Number(m) - 1).toLocaleDateString("en-US", { month: "long" })
                      }
                      formatter={(v) => [duration(Number(v) * 60), "Listening"]}
                    />
                    <Bar dataKey="hours" radius={[6, 6, 0, 0]}>
                      {peakCells(d.months, "minutes")}
                    </Bar>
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
  { k: "intense", label: "Intense", d: "darker & high-energy" },
  { k: "moody", label: "Moody", d: "calm & downbeat" },
  { k: "pumped", label: "Pumped", d: "positive & high-energy" },
  { k: "chill", label: "Chill", d: "calm & positive" },
];

const FEATURES = [
  { k: "danceability", label: "Danceability" },
  { k: "energy", label: "Energy" },
  { k: "valence", label: "Positivity" },
  { k: "acousticness", label: "Acousticness" },
  { k: "liveness", label: "Liveness" },
  { k: "speechiness", label: "Speechiness" },
  { k: "instrumentalness", label: "Instrumental" },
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
            <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
              <Panel
                title="Your music moods"
                sub="Each dot is a top track, sized by listening time"
                className="lg:col-span-2"
                info={`Tracks are placed by two audio features: positivity (valence, left → right) and energy (bottom → top). The midlines split four moods. Based on ${pct(d.coverage)} of your listening with audio data.`}
              >
                <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
                  <MoodMap points={d.points} headline={d.headline} />
                  <div>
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
                          <HBar
                            value={d.quadrants[x.k]}
                            max={1}
                            className={x.k === d.headline ? undefined : "bg-chart-context"}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Panel>
              <Panel
                title="Sound profile"
                sub="Average audio features, 0–100"
                className="lg:col-span-2"
              >
                <div className="grid gap-8 md:grid-cols-[1fr_2fr]">
                  <div>
                    <BigWord sub={`${fmt(d.averages.tempo)} BPM on average`}>{d.pace}</BigWord>
                    {d.vibe.length > 0 && (
                      <div className="mt-5 flex flex-wrap gap-2">
                        {d.vibe.map((v: string) => (
                          <span
                            key={v}
                            className="rounded-full bg-primary/15 px-3 py-1.5 text-sm font-bold text-primary"
                          >
                            {v}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <FeatureMeters averages={d.averages} />
                </div>
              </Panel>
            </div>
          </NeedsMeta>
        )}
      </ChapterBody>
    </section>
  );
}

/** One bar per audio feature; the strongest trait in green. */
function FeatureMeters({ averages }: { averages: AnyRow }) {
  const top = Math.max(...FEATURES.map((f) => averages[f.k] ?? 0));
  return (
    <div className="space-y-3">
      {FEATURES.map((f) => {
        const v = averages[f.k] ?? 0;
        return (
          <div key={f.k} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-sm">
            <span>{f.label}</span>
            <HBar value={v} max={1} className={v === top ? undefined : "bg-chart-context"} />
            <span className="text-right font-semibold tabular-nums">{Math.round(v * 100)}</span>
          </div>
        );
      })}
    </div>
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
          <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
            <Panel title="Your top genres" sub="Share of your genre-tagged listening">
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
            <div className="grid content-start gap-6 2xl:gap-8">
              <Panel
                title="How mainstream"
                info="Every track has a popularity score from 0 to 100. We average it across everything you played, weighted by time. Under 40 is underground, 65+ is mainstream. Taste range is how many genres cover 80% of your genre-tagged listening: fewer than 4 is a loyalist, 7+ an explorer."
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
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <MiniStat label="Taste range" value={d.taste_range.label ?? "—"} />
                  <MiniStat
                    label="Genres in 80%"
                    value={d.taste_range.count ? fmt(d.taste_range.count) : "—"}
                  />
                </div>
              </Panel>
              <Panel title="When your music was made" sub="Listening time by release decade">
                <NeedsMeta coverage={d.decades.length ? 1 : 0}>
                  <div className="h-56">
                    <ResponsiveContainer>
                      <BarChart data={d.decades} margin={{ left: 0 }}>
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
                        <Bar dataKey="minutes" radius={[6, 6, 0, 0]}>
                          {peakCells(d.decades, "minutes")}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </NeedsMeta>
              </Panel>
            </div>
            <Panel title="Hidden gems" sub="Low-popularity tracks you play a lot">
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
            <Panel title="Certified hits" sub="Hugely popular tracks in your rotation">
              {d.big_hits.map((t: AnyRow) => (
                <EntityRow
                  key={t.k}
                  item={{ ...t, id: t.k }}
                  kind="tracks"
                  compact
                  right={<Pop v={t.popularity} />}
                />
              ))}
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
