import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  AudioLines,
  BarChart3,
  CalendarHeart,
  Clock,
  Compass,
  Download,
  GitCompareArrows,
  Heart,
  Lock,
  Mail,
  MousePointerClick,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { motion } from "motion/react";

import { Logo, ThemeToggle } from "@/components/theme-toggle";
import { useQuery } from "@tanstack/react-query";

import { api, type AnyRow } from "@/lib/api";
import { fmt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useEffect, useState } from "react";

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "WrappedLab — Your whole Spotify history, decoded" },
      {
        name: "description",
        content:
          "Upload your Spotify Extended Streaming History for charts, rank races, moods, genres, habits and your own Wrapped — any day of the year.",
      },
      { property: "og:title", content: "WrappedLab — Your whole Spotify history, decoded" },
      { property: "og:description", content: "Way more than Wrapped. Every stream since day one." },
    ],
  }),
  component: Landing,
});

const FEATURES = [
  {
    icon: BarChart3,
    t: "Charts with rank movement",
    d: "Top artists, tracks, albums and genres for any period — with ▲▼ moves versus the period before.",
  },
  {
    icon: Zap,
    t: "Animated bar races",
    d: "Watch your all-time favourites battle month by month, plus a rank-climb chart for your top 8.",
  },
  {
    icon: AudioLines,
    t: "Mood & sound analysis",
    d: "Energy, positivity, tempo, keys and danceability for your library, on a mood map you can explore.",
  },
  {
    icon: Clock,
    t: "Listening rhythm",
    d: "A 24h listening clock, chronotype, weekday×hour heatmap, streaks and a calendar of every day.",
  },
  {
    icon: Compass,
    t: "Discovery & loyalty",
    d: "New artists per month, comebacks, artists gaining momentum and your ride-or-dies.",
  },
  {
    icon: Sparkles,
    t: "Your own Wrapped",
    d: "A story-mode recap with a listening personality — for any year, any range, any day.",
  },
  {
    icon: GitCompareArrows,
    t: "Compare periods",
    d: "Put two years side by side: totals, top artists, habits and what changed.",
  },
  {
    icon: Download,
    t: "Share & export",
    d: "Download share cards as images and export everything to CSV.",
  },
];

const STEPS = [
  {
    icon: MousePointerClick,
    t: "Open Spotify privacy settings",
    d: "spotify.com → Account → Security & privacy → Account privacy.",
  },
  {
    icon: CalendarHeart,
    t: "Request Extended streaming history",
    d: "Tick “Extended streaming history” — that's your full lifetime data.",
  },
  { icon: Mail, t: "Wait for the email", d: "Spotify says up to 30 days; it's often just a few." },
  {
    icon: Upload,
    t: "Drop the files here",
    d: "Upload the .zip or the Streaming_History_Audio_*.json files.",
  },
];

function Landing() {
  const { data } = useSession();
  // The server can't know about this browser's session, so only switch to the
  // "you have data" variant after hydration (avoids a server/client mismatch).
  const mounted = useMounted();
  const loaded = mounted && data?.loaded;
  return (
    <div className="min-h-screen overflow-x-hidden bg-app">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
        <Logo />
        <div className="flex items-center gap-2">
          {loaded && (
            <Link
              to="/overview"
              className="hidden rounded-full bg-secondary px-4 py-2 text-sm font-semibold sm:block"
            >
              Your dashboard
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 pt-10 pb-20 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
              <Sparkles className="size-3" /> Every stream since day one
            </span>
            <h1 className="mt-6 text-5xl leading-[1.02] font-black tracking-tight md:text-7xl">
              Wrapped,
              <br />
              <span className="text-brand-gradient">any day you want.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-muted-foreground">
              Upload your Spotify Extended Streaming History and get years of charts, rank races,
              moods, genres, habits and a listening personality, all on a server you control.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to={loaded ? "/overview" : "/upload"}
                className="group flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-bold text-primary-foreground shadow-glow transition hover:scale-[1.03]"
              >
                {loaded ? "Open your dashboard" : "Upload your data"}
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </Link>
              <a
                href="#get-your-data"
                className="rounded-full bg-secondary px-7 py-3.5 font-bold transition hover:bg-elevated"
              >
                How to get your data
              </a>
            </div>
            <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <Lock className="size-4 text-primary" /> No Spotify login. Your files are processed by
              your own backend.
            </div>
          </motion.div>
          <HeroVisual />
        </section>

        <section className="mx-auto max-w-7xl px-6 py-16">
          <h2 className="text-center text-3xl font-black tracking-tight md:text-4xl">
            Far beyond a top-5 list
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-muted-foreground">
            11 Explore chapters, 8 superlatives, story-mode Wrapped and detail pages for every
            artist, album and track.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: I, t, d }, i) => (
              <motion.div
                key={t}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: (i % 3) * 0.08 }}
                className="glass rounded-3xl p-6 transition hover:-translate-y-1"
              >
                <div className="grid size-11 place-items-center rounded-2xl bg-primary/15 text-primary">
                  <I className="size-5" />
                </div>
                <h3 className="mt-4 font-bold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section id="get-your-data" className="mx-auto max-w-7xl scroll-mt-10 px-6 py-16">
          <div className="glass rounded-[2rem] p-8 md:p-12">
            <h2 className="text-3xl font-black tracking-tight">Get your full history</h2>
            <p className="mt-1 text-muted-foreground">
              It's free and takes two minutes to request.
            </p>
            <div className="mt-8 grid gap-6 md:grid-cols-4">
              {STEPS.map(({ icon: I, t, d }, i) => (
                <div key={t}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-full bg-brand-gradient font-black text-primary-foreground">
                      {i + 1}
                    </span>
                    <I className="size-5 text-muted-foreground" />
                  </div>
                  <h3 className="mt-4 font-bold">{t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                </div>
              ))}
            </div>
            <a
              href="https://www.spotify.com/account/privacy/"
              target="_blank"
              rel="noreferrer"
              className="mt-8 inline-flex items-center gap-2 font-semibold text-primary hover:underline"
            >
              Open Spotify privacy settings <ArrowRight className="size-4" />
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 py-8 text-center text-xs text-muted-foreground">
        <Heart className="mr-1 inline size-3 text-primary" /> WrappedLab. Not affiliated with
        Spotify.
      </footer>
    </div>
  );
}

function HeroVisual() {
  const { data: session } = useSession();
  const mounted = useMounted();
  const { data } = useQuery({
    queryKey: ["/api/overview", { period: "all" }],
    queryFn: () => api<AnyRow>("/api/overview", { params: { period: "all" } }),
    enabled: mounted && !!session?.loaded,
    staleTime: 5 * 60 * 1000,
  });
  const months: AnyRow[] = data?.monthly?.slice(-12) ?? [];
  const maxM = Math.max(1, ...months.map((m) => m.minutes));
  const bars = months.length
    ? months.map((m) => (m.minutes / maxM) * 100)
    : Array.from({ length: 16 }, () => 0);
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.7, delay: 0.1 }}
      className="relative"
    >
      <div className="absolute -inset-10 -z-10 rounded-full bg-primary/20 blur-3xl" />
      <div className="glass rounded-[2rem] p-6 shadow-2xl">
        {data ? (
          <>
            <div className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
              Your listening so far
            </div>
            <div className="mt-1 text-4xl font-black tabular-nums">
              {fmt(data.totals.minutes / 60)}
              <span className="text-lg text-muted-foreground"> hours</span>
            </div>
          </>
        ) : (
          <>
            <div className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
              Your history, visualised
            </div>
            <div className="mt-1 text-3xl font-black">Every play since day one</div>
          </>
        )}
        <div className="mt-6 flex h-36 items-end gap-1.5">
          {bars.map((h, i) =>
            months.length ? (
              <motion.div
                key={i}
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(3, h)}%` }}
                transition={{ delay: 0.3 + i * 0.04, type: "spring", stiffness: 80 }}
                className="flex-1 rounded-t-lg bg-brand-gradient"
                title={months[i]?.month}
              />
            ) : (
              <span
                key={i}
                className="animate-eq flex-1 rounded-t-lg bg-brand-gradient opacity-70"
                style={{
                  height: "100%",
                  animationDelay: `${(i % 5) * 0.15}s`,
                  animationDuration: `${0.9 + (i % 4) * 0.2}s`,
                }}
              />
            ),
          )}
        </div>
        {data ? (
          <div className="mt-6 space-y-2">
            {[
              ["Top artist", data.top.artist?.name, "var(--chart-1)"],
              ["Top track", data.top.track?.name, "var(--chart-2)"],
              ["Top genre", data.top.genre?.name, "var(--chart-3)"],
            ]
              .filter(([, v]) => v)
              .map(([t, v, c]) => (
                <div key={t} className="flex items-center gap-3 rounded-2xl bg-background/50 p-3">
                  <span className="size-2.5 rounded-full" style={{ background: c }} />
                  <span className="text-sm text-muted-foreground">{t}</span>
                  <span className="truncate font-bold capitalize">{v}</span>
                </div>
              ))}
          </div>
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">
            Upload your export to see your own charts, rank races and listening personality here.
          </p>
        )}
      </div>
    </motion.div>
  );
}
