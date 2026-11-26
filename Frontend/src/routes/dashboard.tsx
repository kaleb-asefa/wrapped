import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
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
  ArrowLeft,
  Clock,
  Compass,
  Disc3,
  Flame,
  Heart,
  Moon,
  Music2,
  Repeat,
  Shuffle,
  SkipForward,
  Users,
  WifiOff,
} from "lucide-react";
import { Logo, ThemeToggle } from "@/components/theme-toggle";
import type { Stats } from "@/lib/mock-data";

const statsQuery = queryOptions({
  queryKey: ["stats"],
  queryFn: async (): Promise<Stats> => {
    const res = await fetch("/api/stats");
    if (!res.ok) throw new Error("Failed to load stats");
    return res.json();
  },
});

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Your listening dashboard — WrappedLab" },
      {
        name: "description",
        content:
          "Top artists, tracks, albums, habits and charts from your Spotify streaming history.",
      },
      { property: "og:title", content: "Your listening dashboard — WrappedLab" },
      {
        property: "og:description",
        content: "Deep insights from your Spotify extended streaming history.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  ssr: false,
  loader: ({ context }) => context.queryClient.ensureQueryData(statsQuery),
  pendingComponent: () => (
    <div className="grid min-h-screen place-items-center">
      <Disc3 className="size-12 animate-spin text-primary" />
    </div>
  ),
  component: Dashboard,
});

const C = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const tip = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    color: "var(--popover-foreground)",
  },
  cursor: { fill: "var(--muted)", opacity: 0.4 },
};
const axis = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;
const fmt = (n: number) => n.toLocaleString("en-US");
const hue = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;

function Panel({
  title,
  sub,
  children,
  className = "",
}: {
  title: string;
  sub?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl bg-card p-5 ${className}`}>
      <h3 className="font-bold">{title}</h3>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Art({ name, round }: { name: string; round?: boolean }) {
  const h = hue(name);
  return (
    <div
      className={`grid size-11 shrink-0 place-items-center text-sm font-black ${round ? "rounded-full" : "rounded-md"}`}
      style={{
        background: `linear-gradient(135deg, oklch(0.65 0.17 ${h}), oklch(0.4 0.12 ${(h + 60) % 360}))`,
        color: "oklch(0.98 0 0)",
      }}
    >
      {name.slice(0, 1)}
    </div>
  );
}

function Dashboard() {
  const { data: s } = useSuspenseQuery(statsQuery);
  const [tab, setTab] = useState<"artists" | "tracks" | "albums">("artists");
  const sum = s.summary;
  const maxHeat = 1;

  const kpis = [
    {
      icon: Clock,
      label: "Hours listened",
      value: fmt(sum.totalHours),
      sub: `${sum.totalDays} full days`,
    },
    {
      icon: Music2,
      label: "Total streams",
      value: fmt(sum.totalStreams),
      sub: `${sum.avgSessionMinutes} min avg session`,
    },
    {
      icon: Users,
      label: "Unique artists",
      value: fmt(sum.uniqueArtists),
      sub: `${fmt(sum.uniqueAlbums)} albums`,
    },
    { icon: Disc3, label: "Unique tracks", value: fmt(sum.uniqueTracks), sub: "across all years" },
    {
      icon: Flame,
      label: "Longest streak",
      value: `${sum.longestStreakDays}d`,
      sub: "days in a row",
    },
    {
      icon: SkipForward,
      label: "Skip rate",
      value: `${Math.round(sum.skipRate * 100)}%`,
      sub: "tracks skipped",
    },
    {
      icon: Shuffle,
      label: "Shuffle",
      value: `${Math.round(sum.shuffleRate * 100)}%`,
      sub: "on shuffle",
    },
    {
      icon: WifiOff,
      label: "Offline",
      value: `${Math.round(sum.offlineRate * 100)}%`,
      sub: "played offline",
    },
  ];
  const pIcons = { moon: Moon, heart: Heart, compass: Compass, repeat: Repeat } as const;
  const top = s.topArtists[0]!;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-4">
            <Link to="/" className="grid size-9 place-items-center rounded-full bg-secondary">
              <ArrowLeft className="size-4" />
            </Link>
            <Logo />
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl bg-hero bg-card p-8 md:p-10">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">
            Your all-time story
          </p>
          <h1 className="mt-2 text-4xl font-black tracking-tight md:text-6xl">
            {fmt(sum.totalMinutes)} <span className="text-brand-gradient">minutes</span>
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Since {sum.firstStream.date}, starting with “{sum.firstStream.track}” by{" "}
            {sum.firstStream.artist}. Your #1 artist is{" "}
            <b className="text-foreground">{top.name}</b> with {fmt(top.minutes)} minutes. Your
            biggest day was {sum.biggestDay.date} — {sum.biggestDay.minutes} minutes straight.
          </p>
        </section>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {kpis.map(({ icon: I, label, value, sub }) => (
            <div key={label} className="rounded-2xl bg-card p-5 transition hover:bg-elevated">
              <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                <I className="size-4 text-primary" />
                {label}
              </div>
              <div className="mt-2 text-3xl font-black tracking-tight">{value}</div>
              <div className="text-xs text-muted-foreground">{sub}</div>
            </div>
          ))}
        </div>

        {/* Personality */}
        <div className="grid gap-4 md:grid-cols-4">
          {s.personality.map((p) => {
            const I = pIcons[p.icon as keyof typeof pIcons];
            return (
              <div
                key={p.title}
                className="rounded-2xl bg-brand-gradient p-5 text-primary-foreground"
              >
                <I className="size-6" />
                <div className="mt-3 text-lg font-black">{p.title}</div>
                <div className="text-sm opacity-80">{p.desc}</div>
              </div>
            );
          })}
        </div>

        {/* Monthly */}
        <Panel title="Listening over time" sub="Minutes per month">
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={s.monthly}>
              <defs>
                <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="month" {...axis} interval={3} />
              <YAxis {...axis} />
              <Tooltip {...tip} />
              <Area
                type="monotone"
                dataKey="minutes"
                stroke="var(--chart-1)"
                strokeWidth={2.5}
                fill="url(#g1)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>

        {/* Top lists + genres */}
        <div className="grid gap-6 lg:grid-cols-3">
          <Panel title="Your top charts" className="lg:col-span-2">
            <div className="mb-4 flex gap-2">
              {(["artists", "tracks", "albums"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-full px-4 py-1.5 text-sm font-semibold capitalize transition ${tab === t ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-elevated"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            <ol className="grid gap-1 md:grid-cols-2">
              {(tab === "artists" ? s.topArtists : tab === "tracks" ? s.topTracks : s.topAlbums)
                .slice(0, 12)
                .map((it) => (
                  <li
                    key={it.name}
                    className="flex items-center gap-3 rounded-lg p-2 transition hover:bg-elevated"
                  >
                    <span className="w-5 text-right text-sm font-bold text-muted-foreground">
                      {it.rank}
                    </span>
                    <Art name={it.name} round={tab === "artists"} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{it.name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {"genre" in it
                          ? `${it.genre} · ${fmt(it.streams)} streams`
                          : "streams" in it
                            ? `${it.artist} · ${fmt(it.streams as number)} plays`
                            : it.artist}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {fmt(it.minutes)}m
                    </span>
                  </li>
                ))}
            </ol>
          </Panel>
          <Panel title="Genre DNA" sub="Relative share of listening">
            <ResponsiveContainer width="100%" height={320}>
              <RadarChart data={s.genres}>
                <PolarGrid stroke="var(--border)" />
                <PolarAngleAxis
                  dataKey="genre"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <Radar
                  dataKey="value"
                  stroke="var(--chart-1)"
                  fill="var(--chart-1)"
                  fillOpacity={0.35}
                />
              </RadarChart>
            </ResponsiveContainer>
          </Panel>
        </div>

        {/* Top artists bar */}
        <Panel title="Top 10 artists by minutes">
          <ResponsiveContainer width="100%" height={340}>
            <BarChart data={s.topArtists.slice(0, 10)} layout="vertical" margin={{ left: 40 }}>
              <XAxis type="number" {...axis} />
              <YAxis type="category" dataKey="name" {...axis} width={110} />
              <Tooltip {...tip} />
              <Bar dataKey="minutes" radius={[0, 8, 8, 0]}>
                {s.topArtists.slice(0, 10).map((_, i) => (
                  <Cell key={i} fill={C[i % 5]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        {/* Heatmap */}
        <Panel title="When you listen" sub="Intensity by day of week and hour">
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              {s.heatmap.map((row) => (
                <div key={row.day} className="flex items-center gap-1 py-0.5">
                  <span className="w-10 text-xs text-muted-foreground">{row.day}</span>
                  {row.hours.map((v, h) => (
                    <div
                      key={h}
                      title={`${row.day} ${h}:00`}
                      className="h-6 flex-1 rounded-sm bg-primary"
                      style={{ opacity: 0.08 + (v / maxHeat) * 0.92 }}
                    />
                  ))}
                </div>
              ))}
              <div className="flex gap-1 pl-11 pt-1 text-[10px] text-muted-foreground">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="flex-1 text-center">
                    {h % 3 === 0 ? h : ""}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Hour of day" sub="Total minutes per hour">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={s.hourly}>
                <XAxis dataKey="hour" {...axis} interval={2} />
                <YAxis {...axis} />
                <Tooltip {...tip} />
                <Bar dataKey="minutes" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>
          <Panel title="Day of week" sub="Total minutes per weekday">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={s.weekday}>
                <XAxis dataKey="day" {...axis} />
                <YAxis {...axis} />
                <Tooltip {...tip} />
                <Bar dataKey="minutes" fill="var(--chart-3)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>
          <Panel title="Hours per year">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={s.yearly}>
                <XAxis dataKey="year" {...axis} />
                <YAxis {...axis} />
                <Tooltip {...tip} />
                <Bar dataKey="hours" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Panel>
          <Panel title="New artists discovered" sub="First-time artists per month">
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={s.monthly}>
                <XAxis dataKey="month" {...axis} interval={5} />
                <YAxis {...axis} />
                <Tooltip {...tip} />
                <Area
                  type="step"
                  dataKey="newArtists"
                  stroke="var(--chart-4)"
                  fill="var(--chart-4)"
                  fillOpacity={0.25}
                />
              </AreaChart>
            </ResponsiveContainer>
          </Panel>
          {[
            { t: "Platforms", d: s.platforms, k: "name" },
            { t: "Why tracks ended", d: s.endReasons, k: "reason" },
          ].map(({ t, d, k }) => (
            <Panel key={t} title={t} sub="Share of streams">
              <div className="flex items-center gap-4">
                <ResponsiveContainer width="55%" height={220}>
                  <PieChart>
                    <Pie
                      data={d}
                      dataKey="value"
                      nameKey={k}
                      innerRadius={55}
                      outerRadius={90}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {d.map((_, i) => (
                        <Cell key={i} fill={C[i % 5]} />
                      ))}
                    </Pie>
                    <Tooltip {...tip} />
                  </PieChart>
                </ResponsiveContainer>
                <ul className="flex-1 space-y-2 text-sm">
                  {d.map((x, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className="size-3 rounded-full" style={{ background: C[i % 5] }} />
                      <span className="flex-1 truncate">
                        {(x as Record<string, string | number>)[k]}
                      </span>
                      <b>{x.value}%</b>
                    </li>
                  ))}
                </ul>
              </div>
            </Panel>
          ))}
        </div>

        {/* Track table */}
        <Panel title="Most replayed tracks" sub="With skip rate">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">#</th>
                  <th>Track</th>
                  <th>Artist</th>
                  <th className="text-right">Plays</th>
                  <th className="text-right">Minutes</th>
                  <th className="w-40 pl-4">Skip rate</th>
                </tr>
              </thead>
              <tbody>
                {s.topTracks.map((t) => (
                  <tr key={t.name} className="border-t transition hover:bg-elevated">
                    <td className="py-2.5 text-muted-foreground">{t.rank}</td>
                    <td className="font-semibold">{t.name}</td>
                    <td className="text-muted-foreground">{t.artist}</td>
                    <td className="text-right">{fmt(t.streams)}</td>
                    <td className="text-right">{fmt(t.minutes)}</td>
                    <td className="pl-4">
                      <div className="h-1.5 rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${t.skipRate * 400}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </main>
    </div>
  );
}
