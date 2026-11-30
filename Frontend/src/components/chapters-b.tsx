import { Link } from "@tanstack/react-router";
import { Check, Copy, Flag, Moon, Sparkles, Sun } from "lucide-react";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChapterBody, MiniStat, Pop, useChapter } from "@/components/chapters-a";
import {
  BigWord,
  ChapterHeader,
  Cover,
  EntityLink,
  EntityRow,
  HBar,
  NeedsMeta,
  Panel,
  Spectrum,
  SplitBar,
} from "@/components/kit";
import {
  Tooltip as HoverTip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { axis, GREEN, peakCells, SERIES, tip } from "@/components/viz";
import type { AnyRow } from "@/lib/api";
import { date, dateTime, duration, fmt, monthLabel, pct } from "@/lib/format";

const tr = (t: AnyRow) => ({ ...t, id: t.k ?? t.id });

/* ================================================================== 05 How you listen */

export function BehaviorChapter() {
  const q = useChapter("/api/explore/behavior");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="behavior"
        n="05"
        title="How You Listen"
        sub="Shuffle or hand-picked, restless or locked in."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
            <Panel
              title="How you press play"
              info="The share of plays that started in shuffle mode. 60%+ makes you a shuffler, under 35% a curator."
            >
              <BigWord>{d.shuffle.label}</BigWord>
              <div className="mt-5">
                <SplitBar a={d.shuffle.rate} aLabel="shuffle" bLabel="in order" />
              </div>
            </Panel>
            <Panel
              title="Restless or locked in?"
              info="Your skip rate: tracks you skipped (or bailed on within 30s) out of everything you started. Under 20% is locked in, 40%+ restless."
            >
              <BigWord sub={`You skip ${pct(d.skip.rate)} of tracks`}>{d.skip.label}</BigWord>
              <div className="mt-5">
                <Spectrum left="Locked in" right="Restless" value={(d.skip.rate ?? 0) * 166} />
              </div>
            </Panel>
            <Panel
              title="Sessions"
              sub="A gap of 30+ minutes starts a new session"
              className="lg:col-span-2"
            >
              <div className="grid gap-8 md:grid-cols-[1fr_2fr]">
                <div>
                  <div className="grid grid-cols-3 gap-3">
                    <MiniStat label="Typical length" value={duration(d.sessions.median_minutes)} />
                    <MiniStat label="Sessions" value={fmt(d.sessions.count)} />
                    <MiniStat label="Tracks per session" value={fmt(d.sessions.avg_tracks, 1)} />
                  </div>
                  {d.longest_session && (
                    <div className="mt-3 rounded-2xl bg-primary/10 p-3 text-sm">
                      <div className="text-xs font-semibold text-primary">Longest binge</div>
                      <div className="font-bold">
                        {duration(d.longest_session.wall_minutes, "long")} ·{" "}
                        {fmt(d.longest_session.plays)} tracks
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {dateTime(d.longest_session.started)}, mostly {d.longest_session.top_artist}
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <div className="mb-2 text-xs text-muted-foreground">Sessions by length</div>
                  <div className="h-56">
                    <ResponsiveContainer>
                      <BarChart data={d.session_buckets} margin={{ left: -24 }}>
                        <XAxis dataKey="label" {...axis} />
                        <YAxis {...axis} />
                        <Tooltip {...tip} formatter={(v) => [fmt(Number(v)), "Sessions"]} />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                          {peakCells(d.session_buckets, "count")}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </Panel>
            <Panel title="Why tracks start">
              <ReasonBars rows={d.reason_start} />
              {d.hand_picked_rate != null && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {pct(d.hand_picked_rate)} of plays were picked by hand.
                </p>
              )}
            </Panel>
            <Panel title="Why tracks end">
              <ReasonBars rows={d.reason_end} />
              <p className="mt-3 text-xs text-muted-foreground">
                Completion rate {pct(d.completion_rate)}
              </p>
            </Panel>
            <Panel
              title="On repeat"
              sub="Songs you looped back-to-back"
              className="lg:col-span-2"
              info={
                <>
                  A streak is a song played two or more times in a row with nothing in between.{" "}
                  <b>4× · best 3</b> means four separate streaks, the longest three plays in a row.
                  Replays from repeat-one count too.
                </>
              }
            >
              <TooltipProvider delayDuration={150}>
                <div className="grid gap-1 sm:grid-cols-2">
                  {d.on_repeat.slice(0, 6).map((t: AnyRow) => (
                    <EntityRow
                      key={t.k}
                      item={tr(t)}
                      kind="tracks"
                      compact
                      right={<RepeatBadge loops={t.loops} best={t.best} />}
                    />
                  ))}
                </div>
              </TooltipProvider>
            </Panel>
          </div>
        )}
      </ChapterBody>
    </section>
  );
}

/** "12× · best 13" reads as noise at a glance, so hovering spells it out for that song. */
export function RepeatBadge({ loops, best }: { loops: number; best: number }) {
  return (
    <HoverTip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-help text-xs font-bold whitespace-nowrap text-primary">
          {loops}× · best {best}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Played back-to-back {loops} separate times. Longest streak: {best} in a row.
      </TooltipContent>
    </HoverTip>
  );
}

function ReasonBars({ rows }: { rows: AnyRow[] }) {
  const total = rows.reduce((a, r) => a + r.plays, 0) || 1;
  return (
    <div className="space-y-2.5">
      {rows.slice(0, 5).map((r) => (
        <div key={r.reason}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-semibold">{r.label}</span>
            <span className="text-muted-foreground">{pct(r.plays / total)}</span>
          </div>
          <HBar value={r.plays} max={rows[0]?.plays ?? 1} />
        </div>
      ))}
    </div>
  );
}

/* ================================================================== 06 Discovery & loyalty */

export function DiscoveryChapter() {
  const q = useChapter("/api/explore/discovery");
  const forgotten = useChapter("/api/explore/forgotten");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="discovery"
        n="06"
        title="Discovery & Loyalty"
        sub="New finds, comebacks and the artists who never left."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
            <Panel
              title="Your listening mix"
              className="lg:col-span-2"
              info="The share of your plays that went to artists you'd first heard within the previous 30 days. 45%+ is an explorer, under 25% a loyalist."
            >
              <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
                <div>
                  <BigWord>{d.label ?? "—"}</BigWord>
                  <div className="mt-5">
                    <SplitBar a={d.new_artist_share} aLabel="new artists" bLabel="familiar" />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <MiniStat
                      label="New artists"
                      value={fmt(d.avg_new_artists_per_month, 1)}
                      sub="per month"
                    />
                    <MiniStat
                      label="One-off plays"
                      value={fmt(d.one_offs.count)}
                      sub={`${pct(d.one_offs.count / (d.one_offs.total || 1))} of tracks`}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-2 text-xs text-muted-foreground">New artists per month</div>
                  <div className="h-64">
                    <ResponsiveContainer>
                      <BarChart data={d.new_artists_per_month} margin={{ left: -24 }}>
                        <XAxis
                          dataKey="month"
                          {...axis}
                          tickFormatter={(m) => monthLabel(m)}
                          minTickGap={18}
                        />
                        <YAxis {...axis} />
                        <Tooltip
                          {...tip}
                          labelFormatter={(m) => monthLabel(String(m), true)}
                          formatter={(v) => [fmt(Number(v)), "New artists"]}
                        />
                        <Bar dataKey="artists" radius={[4, 4, 0, 0]} fill={GREEN} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </Panel>
            <ArtistList
              title="Best discoveries"
              sub="New-to-you artists you played most"
              rows={d.best_discoveries}
              right={(r) => `since ${date(r.first_played, { year: "2-digit" })}`}
            />
            <ArtistList
              title="Back in rotation"
              sub="Old favourites you returned to after 6+ months"
              rows={d.back_in_rotation}
              right={(r) => `${Math.round(r.gap_days / 30)} mo gap`}
            />
            <ArtistList
              title="Gaining momentum"
              sub="Biggest growth over the last 90 days"
              rows={d.gaining_momentum}
              right={(r) => `×${fmt(r.growth, 1)}`}
            />
            <ArtistList
              title="Ride or die"
              sub="Artists you played in the most different months"
              rows={d.ride_or_die}
              right={(r) => `${r.months}/${d.total_months} mo`}
            />
          </div>
        )}
      </ChapterBody>
      <ChapterBody q={forgotten}>{(d) => <ForgottenFavourites d={d} />}</ChapterBody>
    </section>
  );
}

export function ForgottenFavourites({ d }: { d: AnyRow }) {
  const tracks: AnyRow[] = d.tracks;
  const rec = d.track_record;
  const links = tracks.filter((t) => t.track_id).map((t) => spotifyTrackUrl(t.track_id));
  return (
    <Panel
      title="Songs you forgot you loved"
      sub={
        rec
          ? `Tested on your past: ${pct(rec.list_rate)} of songs on lists like this came back within 6 months, vs ${pct(rec.any_rate)} of all quiet songs.`
          : undefined
      }
      info={
        <>
          Songs you played at least 5 times in this period that haven't played at all in the{" "}
          {d.quiet_days} days before your history ends, most played first. The track record replays
          this rule at the start of each past month, using only earlier plays, and checks which
          songs you played again within 6 months. Ranking by plain play count did as well as scores
          built from skips, finished plays and songs you picked yourself, so the simplest rule is
          used.
        </>
      }
      action={links.length > 0 && <CopyLinks links={links} />}
    >
      {tracks.length ? (
        <>
          <BigWord
            sub={`played 5+ times and not heard in ${d.quiet_days}+ days${d.total > tracks.length ? `. Your top ${tracks.length}:` : ""}`}
          >
            {fmt(d.total)} {d.total === 1 ? "song" : "songs"}
          </BigWord>
          <div className="mt-5 grid gap-x-6 sm:grid-cols-2">
            {tracks.map((t) => (
              <EntityRow
                key={t.k}
                item={t}
                kind="tracks"
                compact
                right={
                  <span className="text-right text-xs whitespace-nowrap text-muted-foreground">
                    <span className="font-bold text-primary">{fmt(t.plays)} plays</span>
                    <br />
                    last {date(t.last_played, { day: undefined })}
                  </span>
                }
              />
            ))}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Every song you played 5+ times here was heard in the last {d.quiet_days} days.
        </p>
      )}
    </Panel>
  );
}

const spotifyTrackUrl = (id: string) => `https://open.spotify.com/track/${id}`;

/** Spotify desktop adds every track when a list of track links is pasted into a playlist, so
 *  this gets the songs back without asking for a Spotify login. */
function CopyLinks({ links }: { links: string[] }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(links.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={copy}
      title="Paste into a Spotify desktop playlist to add them all"
      className="flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-semibold transition hover:bg-primary/15 hover:text-primary"
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copied" : "Copy Spotify links"}
    </button>
  );
}

function ArtistList({
  title,
  sub,
  rows,
  right,
}: {
  title: string;
  sub: string;
  rows: AnyRow[];
  right: (r: AnyRow) => string;
}) {
  return (
    <Panel title={title} sub={sub}>
      {rows.length ? (
        rows
          .slice(0, 5)
          .map((r) => (
            <EntityRow
              key={r.name}
              item={{ ...r, id: r.artist }}
              kind="artists"
              compact
              sub={`${fmt(r.streams ?? r.recent)} plays`}
              right={
                <span className="text-xs font-bold whitespace-nowrap text-primary">{right(r)}</span>
              }
            />
          ))
      ) : (
        <p className="text-sm text-muted-foreground">Nothing to show for this period.</p>
      )}
    </Panel>
  );
}

/* ================================================================== 07 Your listening life */

export function LifeChapter() {
  const q = useChapter("/api/explore/life");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="life"
        n="07"
        title="Your Listening Life"
        sub="The big days, the marathons and the milestones."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-6 2xl:gap-8">
            <Panel title="Biggest moments" sub="Your heaviest listening days">
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {d.biggest_days.map((m: AnyRow, i: number) => (
                  <div
                    key={m.d}
                    className="flex items-center gap-3 rounded-2xl bg-background/40 p-3"
                  >
                    <span className="font-mono text-sm font-bold text-muted-foreground">
                      {i + 1}
                    </span>
                    <Cover src={m.image} name={m.track} className="size-11" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{date(m.d, { weekday: "short" })}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {duration(m.minutes)} · on repeat: {m.track}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel
              title="Milestones"
              sub="Your first play, every big count, and the song that hit it"
            >
              <div className="no-scrollbar -mx-2 flex gap-3 overflow-x-auto px-2 pb-2">
                {[
                  ...(d.first_ever ? [{ ...d.first_ever, label: "First play" }] : []),
                  ...d.milestones.map((m: AnyRow) => ({ ...m, label: `Stream #${fmt(m.n)}` })),
                  ...d.hour_milestones.map((m: AnyRow) => ({
                    ...m,
                    label: `${fmt(m.hours)} hours`,
                  })),
                ]
                  .sort((a: AnyRow, b: AnyRow) => String(a.at).localeCompare(String(b.at)))
                  .map((m: AnyRow) => (
                    <div key={m.label} className="w-48 shrink-0 rounded-2xl bg-background/40 p-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                        <Flag className="size-3" /> {m.label}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <Cover src={m.image} name={m.track} className="size-10" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{m.track}</div>
                          <div className="truncate text-xs text-muted-foreground">{m.artist}</div>
                        </div>
                      </div>
                      <div className="mt-2 text-[11px] text-muted-foreground">{date(m.at)}</div>
                    </div>
                  ))}
              </div>
            </Panel>
          </div>
        )}
      </ChapterBody>
    </section>
  );
}

/* ================================================================== 08 Your music, over time */

export function OverTimeChapter() {
  const q = useChapter("/api/explore/over-time");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="over-time"
        n="08"
        title="Your Music, Over Time"
        sub="Year by year, and how old your music really is."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-6 2xl:gap-8">
            <Panel title="Your years">
              <div className="no-scrollbar -mx-2 flex gap-3 overflow-x-auto px-2 pb-2">
                {d.years.map((y: AnyRow) => (
                  <div key={y.year} className="w-60 shrink-0 rounded-3xl bg-background/40 p-4">
                    <div className="text-brand-gradient text-3xl font-black">{y.year}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {duration(y.minutes)} · {fmt(y.artists)} artists · {fmt(y.tracks)} tracks
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <Cover
                        src={y.top_artist_image}
                        name={y.top_artist ?? "?"}
                        round
                        className="size-10"
                      />
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase">
                          Top artist
                        </div>
                        <EntityLink
                          kind="artists"
                          id={y.top_artist}
                          className="block truncate text-sm font-bold"
                        >
                          {y.top_artist}
                        </EntityLink>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Cover
                        src={y.top_track_image}
                        name={y.top_track ?? "?"}
                        className="size-10"
                      />
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase">
                          Top track
                        </div>
                        <div className="truncate text-sm font-bold">{y.top_track}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel
              title="Music age"
              info="Release years come from Deezer. A play counts as a new release if the song came out in the same or previous year you played it."
            >
              <NeedsMeta coverage={d.music_age.coverage}>
                <div className="grid gap-8 lg:grid-cols-3">
                  <div>
                    <BigWord
                      sub={`Songs are ~${fmt(d.music_age.avg_age, 1)} years old when you play them`}
                    >
                      {d.music_age.label}
                    </BigWord>
                    <div className="mt-5">
                      <SplitBar
                        a={d.music_age.new_share}
                        aLabel="new releases"
                        bLabel="catalogue"
                      />
                    </div>
                    <div className="mt-4">
                      <MiniStat
                        label="Average release year"
                        value={
                          d.music_age.avg_release_year
                            ? String(Math.round(d.music_age.avg_release_year))
                            : "—"
                        }
                      />
                    </div>
                  </div>
                  <TimeMachine title="Oldest songs you play" rows={d.time_machine.oldest} />
                  <TimeMachine title="Newest songs you play" rows={d.time_machine.newest} />
                </div>
              </NeedsMeta>
            </Panel>
          </div>
        )}
      </ChapterBody>
    </section>
  );
}

function TimeMachine({ title, rows }: { title: string; rows: AnyRow[] }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-sm font-semibold text-muted-foreground">{title}</h4>
      {rows.length ? (
        rows.map((t) => (
          <EntityRow
            key={t.k}
            item={tr(t)}
            kind="tracks"
            compact
            right={<Pop v={t.release_year} />}
          />
        ))
      ) : (
        <p className="text-sm text-muted-foreground">Release dates are still loading.</p>
      )}
    </div>
  );
}

/* ================================================================== 09 How your taste changes */

export function EvolutionChapter() {
  const q = useChapter("/api/explore/evolution");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="evolution"
        n="09"
        title="How Your Taste Changes"
        sub="Genre shifts, mood drift and day-versus-night you."
      />
      <ChapterBody q={q}>
        {(d) => {
          const years = [...new Set(d.genre_mix.map((r: AnyRow) => r.year))] as number[];
          const mix = years.map((y) => {
            const row: AnyRow = { year: y };
            d.genre_mix
              .filter((r: AnyRow) => r.year === y)
              .forEach((r: AnyRow) => (row[r.genre] = r.share));
            const shown = d.genres.reduce((a: number, g: string) => a + (row[g] ?? 0), 0);
            row.other = Math.max(0, 1 - shown);
            return row;
          });
          const day = d.day_night.find((x: AnyRow) => x.part === "day");
          const night = d.day_night.find((x: AnyRow) => x.part === "night");
          return (
            <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
              <Panel
                title="Genre mix"
                sub="Share of your top genres, per year"
                className="lg:col-span-2"
              >
                <NeedsMeta coverage={mix.length ? 1 : 0}>
                  <div className="h-80">
                    <ResponsiveContainer>
                      <BarChart data={mix} margin={{ left: -20 }}>
                        <XAxis dataKey="year" {...axis} />
                        <YAxis {...axis} tickFormatter={(v) => pct(v)} />
                        <Tooltip {...tip} formatter={(v, n) => [pct(Number(v)), String(n)]} />
                        {d.genres.map((g: string, i: number) => (
                          <Bar
                            key={g}
                            dataKey={g}
                            stackId="g"
                            fill={SERIES[i % SERIES.length]}
                            radius={0}
                          />
                        ))}
                        <Bar
                          dataKey="other"
                          stackId="g"
                          fill="var(--muted)"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {d.genres.map((g: string, i: number) => (
                      <span key={g} className="flex items-center gap-1.5 capitalize">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ background: SERIES[i % SERIES.length] }}
                        />{" "}
                        {g}
                      </span>
                    ))}
                  </div>
                </NeedsMeta>
              </Panel>
              <Panel title="Day vs night" sub="How your sound changes after dark">
                <NeedsMeta coverage={day?.valence != null ? 1 : 0}>
                  <div className="mb-4 flex gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Sun className="size-3.5 text-primary" /> Day
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Moon className="size-3.5 text-chart-2" /> Night
                    </span>
                  </div>
                  <div className="space-y-5">
                    {(["energy", "valence", "danceability", "acousticness"] as const).map((k) => (
                      <div key={k}>
                        <div className="mb-1 text-xs font-semibold capitalize">
                          {k === "valence" ? "positivity" : k}
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <Sun className="size-3.5 text-primary" aria-label="Day" />
                          <HBar value={day?.[k] ?? 0} max={1} />
                          <span className="w-8 text-right tabular-nums">
                            {fmt((day?.[k] ?? 0) * 100)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-xs">
                          <Moon className="size-3.5 text-chart-2" aria-label="Night" />
                          <HBar value={night?.[k] ?? 0} max={1} className="bg-chart-2" />
                          <span className="w-8 text-right tabular-nums">
                            {fmt((night?.[k] ?? 0) * 100)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </NeedsMeta>
              </Panel>
              <Panel title="Mainstream & variety" sub="Per year">
                <div className="space-y-4">
                  <MiniChart
                    label="Artists played"
                    data={d.diversity}
                    dataKey="artists"
                    format={(v) => fmt(v)}
                  />
                  <MiniChart
                    label="Average popularity, 0–100"
                    data={d.mainstream_trend}
                    dataKey="popularity"
                    format={(v) => fmt(v)}
                  />
                </div>
              </Panel>
              <Panel
                title="Mood drift"
                sub={`Positivity and energy by ${d.mood_granularity}`}
                className="lg:col-span-2"
              >
                <NeedsMeta coverage={d.mood_drift.length ? 1 : 0}>
                  <div className="mb-2 flex gap-4 text-xs">
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-4 rounded bg-chart-1" /> Positivity
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-4 rounded bg-chart-2" /> Energy
                    </span>
                  </div>
                  <div className="h-72">
                    <ResponsiveContainer>
                      <LineChart data={d.mood_drift} margin={{ left: -20 }}>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis
                          dataKey="period"
                          {...axis}
                          tickFormatter={(m) => monthLabel(m)}
                          minTickGap={20}
                        />
                        <YAxis
                          {...axis}
                          domain={[0, 1]}
                          tickFormatter={(v) => `${Math.round(v * 100)}`}
                        />
                        <Tooltip
                          {...tip}
                          labelFormatter={(m) => monthLabel(String(m), true)}
                          formatter={(v, n) => [
                            fmt(Number(v) * 100),
                            n === "valence" ? "Positivity" : "Energy",
                          ]}
                        />
                        <Line
                          dataKey="valence"
                          stroke="var(--chart-1)"
                          strokeWidth={2}
                          dot={false}
                          type="monotone"
                        />
                        <Line
                          dataKey="energy"
                          stroke="var(--chart-2)"
                          strokeWidth={2}
                          dot={false}
                          type="monotone"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </NeedsMeta>
              </Panel>
            </div>
          );
        }}
      </ChapterBody>
    </section>
  );
}

/** A short single-series chart; two of these replace one chart with two y-scales. */
function MiniChart({
  label,
  data,
  dataKey,
  format,
}: {
  label: string;
  data: AnyRow[];
  dataKey: string;
  format: (v: number) => string;
}) {
  return (
    <div>
      <div className="mb-1 text-xs text-muted-foreground">{label}</div>
      <div className="h-32">
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ left: 0, top: 4 }}>
            <XAxis dataKey="year" {...axis} />
            <YAxis {...axis} width={36} />
            <Tooltip {...tip} formatter={(v) => [format(Number(v)), label]} />
            <Area
              dataKey={dataKey}
              stroke="var(--chart-1)"
              strokeWidth={2}
              fill="var(--chart-1)"
              fillOpacity={0.15}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ================================================================== 10 The detail in your sound */

export function SoundDetailChapter() {
  const q = useChapter("/api/explore/sound-detail");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="sound-detail"
        n="10"
        title="The Detail In Your Sound"
        sub="Tempo, keys and what gets you moving."
      />
      <ChapterBody q={q}>
        {(d) => (
          <NeedsMeta coverage={d.tempo_histogram.length ? 1 : 0}>
            <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
              <Panel
                title="How fast you listen"
                sub="Listening time by tempo"
                className="lg:col-span-2"
              >
                <BigWord sub={`${fmt(d.avg_tempo)} BPM on average`}>{d.pace}</BigWord>
                <div className="mt-4 h-64">
                  <ResponsiveContainer>
                    <BarChart data={d.tempo_histogram} margin={{ left: 0 }}>
                      <XAxis dataKey="bpm" {...axis} tickFormatter={(v) => `${v}`} />
                      <YAxis {...axis} hide />
                      <Tooltip
                        {...tip}
                        labelFormatter={(v) => `${v}–${Number(v) + 9} BPM`}
                        formatter={(v) => [duration(Number(v)), "Listening"]}
                      />
                      <Bar dataKey="minutes" radius={[4, 4, 0, 0]}>
                        {peakCells(d.tempo_histogram, "minutes")}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
              <Panel
                title="Major or minor"
                info="Major keys tend to sound brighter, minor keys darker. 55%+ major is mostly major."
              >
                <BigWord>{d.mode_label}</BigWord>
                <div className="mt-5">
                  <SplitBar a={d.major_share} aLabel="major" bLabel="minor" />
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {d.keys.slice(0, 6).map((k: AnyRow) => (
                    <span
                      key={k.label}
                      className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold"
                    >
                      {k.label}
                    </span>
                  ))}
                </div>
              </Panel>
              <Panel title="Workout or wind-down" sub="Share of your listening">
                <div className="space-y-4">
                  {[
                    {
                      label: "Workout-ready",
                      d: "high energy, 118+ BPM",
                      v: d.workout_split.workout,
                    },
                    { label: "Wind-down", d: "low energy", v: d.workout_split.wind_down },
                  ].map((r) => (
                    <div key={r.label}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>
                          <b>{r.label}</b> <span className="text-muted-foreground">{r.d}</span>
                        </span>
                        <b className="tabular-nums">{pct(r.v)}</b>
                      </div>
                      <HBar value={r.v ?? 0} max={1} />
                    </div>
                  ))}
                </div>
              </Panel>
              <TrackList title="Most danceable" rows={d.most_danceable} />
              <TrackList title="Highest energy" rows={d.most_energetic} />
              <TrackList title="Happiest songs" rows={d.happiest} />
              <TrackList title="Saddest songs" rows={d.saddest} />
            </div>
          </NeedsMeta>
        )}
      </ChapterBody>
    </section>
  );
}

function TrackList({ title, rows }: { title: string; rows: AnyRow[] }) {
  return (
    <Panel title={title}>
      {rows.slice(0, 5).map((t) => (
        <EntityRow
          key={t.k}
          item={tr(t)}
          kind="tracks"
          compact
          right={<Pop v={Math.round(t.value * 100)} />}
        />
      ))}
    </Panel>
  );
}

/* ================================================================== 11 Your deep cuts */

export function DeepCutsChapter() {
  const q = useChapter("/api/explore/deep-cuts");
  return (
    <section className="space-y-6">
      <ChapterHeader
        id="deep-cuts"
        n="11"
        title="Your Deep Cuts"
        sub="Your inner circle, your album habits and your true obsessions."
      />
      <ChapterBody q={q}>
        {(d) => (
          <div className="grid gap-6 lg:grid-cols-2 2xl:gap-8">
            <Panel title="Your inner circle">
              <BigWord sub="of all plays go to your top 10 artists">
                {pct(d.inner_circle.top10_share)}
              </BigWord>
              <div className="mt-5">
                <SplitBar a={d.inner_circle.top10_share} aLabel="top 10" bLabel="everyone else" />
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {(d.inner_circle.artists ?? []).map((a: string) => (
                  <EntityLink
                    key={a}
                    kind="artists"
                    id={a}
                    className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold"
                  >
                    {a}
                  </EntityLink>
                ))}
              </div>
            </Panel>
            <Panel
              title="Album commitment"
              info="A full-album session is a run of 5+ different tracks from one album, back to back."
            >
              <BigWord sub={`${fmt(d.album_commitment.full_album_runs)} full-album sessions`}>
                {d.album_commitment.label}
              </BigWord>
              <div className="mt-5">
                <SplitBar
                  a={d.album_commitment.full_album_share}
                  aLabel="in full albums"
                  bLabel="singles & mixes"
                />
              </div>
            </Panel>
            <Panel title="Albums you sit through">
              {d.most_committed_albums.length ? (
                d.most_committed_albums.map((a: AnyRow) => (
                  <EntityRow
                    key={a.k}
                    item={a}
                    kind="albums"
                    compact
                    right={<span className="text-xs font-bold text-primary">{a.value}×</span>}
                  />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No full-album sessions yet.</p>
              )}
            </Panel>
            {d.most_in_one_day && (
              <Panel title="Most in one day">
                <div className="flex items-center gap-4">
                  <Cover
                    src={d.most_in_one_day.image}
                    name={d.most_in_one_day.name}
                    className="size-20"
                  />
                  <div className="min-w-0">
                    <div className="text-brand-gradient text-4xl font-black">
                      {d.most_in_one_day.streams}×
                    </div>
                    <EntityLink
                      kind="tracks"
                      id={d.most_in_one_day.k}
                      className="block truncate font-bold"
                    >
                      {d.most_in_one_day.name}
                    </EntityLink>
                    <div className="text-xs text-muted-foreground">
                      {date(d.most_in_one_day.date)}
                    </div>
                  </div>
                </div>
                {d.most_in_one_day_artist && (
                  <p className="mt-4 text-sm text-muted-foreground">
                    Biggest artist day:{" "}
                    <b className="text-foreground">{d.most_in_one_day_artist.name}</b> for{" "}
                    {duration(d.most_in_one_day_artist.minutes)} on{" "}
                    {date(d.most_in_one_day_artist.date)}.
                  </p>
                )}
              </Panel>
            )}
            <Panel title="Couldn't skip" sub="5+ plays, zero skips">
              {d.couldnt_skip.map((t: AnyRow) => (
                <EntityRow
                  key={t.k}
                  item={tr(t)}
                  kind="tracks"
                  compact
                  right={<span className="text-xs font-bold">{t.plays}×</span>}
                />
              ))}
            </Panel>
            <Panel title="Deepest cuts" sub="Your least-popular favourites">
              {d.deepest_cuts.length ? (
                d.deepest_cuts.map((t: AnyRow) => (
                  <EntityRow
                    key={t.k}
                    item={tr(t)}
                    kind="tracks"
                    compact
                    right={<Pop v={t.popularity} />}
                  />
                ))
              ) : (
                <p className="text-sm text-muted-foreground">Popularity data is still loading.</p>
              )}
            </Panel>
          </div>
        )}
      </ChapterBody>
      <div className="glass mt-8 flex flex-col items-center rounded-[2rem] p-10 text-center">
        <Sparkles className="size-8 text-primary" />
        <h3 className="mt-3 text-2xl font-black">That's your story, so far.</h3>
        <p className="mt-1 text-muted-foreground">
          See it all as a story, with your listening personality.
        </p>
        <Link
          to="/wrapped"
          className="mt-5 rounded-full bg-primary px-7 py-3 font-bold text-primary-foreground shadow-glow"
        >
          Play my Wrapped
        </Link>
      </div>
    </section>
  );
}
