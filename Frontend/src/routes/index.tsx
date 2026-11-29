import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  AudioLines,
  BarChart3,
  CalendarHeart,
  Clock,
  Compass,
  Download,
  GitCompareArrows,
  Lock,
  Mail,
  MousePointerClick,
  Play,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { motion } from "motion/react";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { Backdrop } from "@/components/backdrop";
import { Cover, Kicker } from "@/components/kit";
import { Logo, ThemeToggle } from "@/components/theme-toggle";
import { useScrolled } from "@/hooks/use-scrolled";
import { api, type AnyRow } from "@/lib/api";
import { fmt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Rewind — Your whole Spotify history, decoded" },
      {
        name: "description",
        content:
          "Upload your Spotify Extended Streaming History for charts, rank races, moods, genres, habits and your own Wrapped — any day of the year.",
      },
      { property: "og:title", content: "Rewind — Your whole Spotify history, decoded" },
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
  const scrolled = useScrolled(40);
  return (
    <div className="relative isolate min-h-screen overflow-x-hidden">
      <Backdrop photo={false} />
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-40 transition-[background-color,color,box-shadow] duration-300",
          scrolled
            ? "bg-background/80 text-foreground shadow-sm backdrop-blur-lg"
            : "dark text-foreground",
        )}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link to="/">
            <Logo />
          </Link>
          <nav className="flex items-center gap-2 text-sm sm:gap-6">
            <a href="#features" className="hidden opacity-75 transition hover:opacity-100 md:block">
              What you get
            </a>
            <a
              href="#get-your-data"
              className="hidden opacity-75 transition hover:opacity-100 md:block"
            >
              How it works
            </a>
            {loaded && (
              <Link
                to="/overview"
                className="hidden items-center gap-1.5 rounded-full border border-current/25 px-4 py-2 font-semibold transition hover:border-current/60 sm:flex"
              >
                Your dashboard <ArrowUpRight className="size-4" />
              </Link>
            )}
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main>
        <section className="relative">
          {/* The hero sits on a photo in both themes, so it always uses the dark tokens. */}
          <div className="dark relative flex min-h-[100svh] flex-col overflow-hidden bg-background text-foreground">
            <div aria-hidden className="absolute inset-0">
              <div className="bg-photo animate-ken-burns absolute inset-0" />
              <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/55 to-black/5" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-transparent" />
              <div className="absolute inset-0 bg-primary/15 mix-blend-soft-light" />
              <div className="grain absolute inset-0" />
            </div>

            <div className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-6 pt-28 pb-32">
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, ease: "easeOut" }}
              >
                <Kicker>A life in songs</Kicker>
                <h1 className="mt-6 font-display text-[clamp(5.5rem,15vw,12rem)] leading-[0.8] tracking-tight">
                  Rewind<span className="text-primary">.</span>
                </h1>
                <p className="mt-8 font-display text-4xl leading-[1.05] md:text-6xl">
                  Some songs take you
                  <br />
                  <em className="text-primary">right back.</em>
                </p>
                <p className="mt-6 max-w-md text-muted-foreground">
                  Your Spotify streaming history as charts, rank races, moods and habits. On your
                  own server.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-6">
                  <Link
                    to={loaded ? "/overview" : "/upload"}
                    className="group flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-bold text-primary-foreground shadow-glow transition hover:scale-[1.03]"
                  >
                    {loaded ? "Open your dashboard" : "Rewind my history"}
                    <ArrowUpRight className="size-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </Link>
                  <a
                    href="#get-your-data"
                    className="flex items-center gap-2 font-semibold transition hover:text-primary"
                  >
                    <Play className="size-4 fill-current" /> How to get your data
                  </a>
                </div>
                <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
                  <Lock className="size-3.5 text-primary" /> No Spotify login. Your files stay on
                  your own server.
                </div>
              </motion.div>
            </div>
            <HeroMemory />
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent"
          />
        </section>

        <Marquee />

        <section id="features" className="mx-auto max-w-7xl scroll-mt-24 px-6 py-20">
          <Kicker>What you get</Kicker>
          <h2 className="mt-3 font-display text-5xl leading-none tracking-tight md:text-6xl">
            Far beyond a <em className="text-primary">top-5 list.</em>
          </h2>
          <p className="mt-4 max-w-xl text-muted-foreground">
            11 Explore chapters, 8 superlatives, story-mode Wrapped and detail pages for every
            artist, album and track.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: I, t, d }, i) => (
              <motion.div
                key={t}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: (i % 4) * 0.08 }}
                className="glass group rounded-3xl p-6 transition hover:-translate-y-1"
              >
                <div className="grid size-11 place-items-center rounded-2xl bg-primary/15 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                  <I className="size-5" />
                </div>
                <h3 className="mt-4 font-bold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section id="get-your-data" className="mx-auto max-w-7xl scroll-mt-24 px-6 py-16">
          <div className="glass relative overflow-hidden rounded-[2rem] p-8 md:p-12">
            <div
              aria-hidden
              className="animate-drift-b absolute -right-24 -bottom-24 size-80 rounded-full bg-primary/15 blur-3xl"
            />
            <div className="relative">
              <Kicker>How it works</Kicker>
              <h2 className="mt-3 font-display text-5xl leading-none tracking-tight">
                Get your full history<span className="text-primary">.</span>
              </h2>
              <p className="mt-3 text-muted-foreground">
                It's free and takes two minutes to request.
              </p>
              <div className="mt-10 grid gap-8 md:grid-cols-4">
                {STEPS.map(({ icon: I, t, d }, i) => (
                  <div key={t}>
                    <div className="flex items-center gap-3">
                      <span className="font-display text-5xl leading-none text-primary italic">
                        {String(i + 1).padStart(2, "0")}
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
                className="mt-10 inline-flex items-center gap-2 font-semibold text-primary hover:underline"
              >
                Open Spotify privacy settings <ArrowUpRight className="size-4" />
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-6 text-xs text-muted-foreground sm:flex-row">
          <Logo />
          <span>Not affiliated with Spotify.</span>
        </div>
      </footer>
    </div>
  );
}

const MARQUEE = FEATURES.map((f) => f.t);

/** A slow ribbon of what Rewind covers, between the hero and the feature grid. */
function Marquee() {
  return (
    <div aria-hidden className="overflow-hidden border-y border-border py-5">
      <div className="animate-marquee flex w-max">
        {[0, 1].map((copy) => (
          <div key={copy} className="flex shrink-0">
            {MARQUEE.map((t) => (
              <span
                key={t}
                className="flex items-center gap-8 pr-8 font-display text-3xl whitespace-nowrap italic"
              >
                {t}
                <span className="size-2 rounded-full bg-primary" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Bottom-right of the hero: the visitor's most played track, once they have data. */
function HeroMemory() {
  const { data: session } = useSession();
  const mounted = useMounted();
  const { data } = useQuery({
    queryKey: ["/api/overview", { period: "all" }],
    queryFn: () => api<AnyRow>("/api/overview", { params: { period: "all" } }),
    enabled: mounted && !!session?.loaded,
    staleTime: 5 * 60 * 1000,
  });
  const track: AnyRow | undefined = data?.top?.track ?? undefined;
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: 0.4 }}
      className="absolute right-6 bottom-28 hidden max-w-sm flex-col items-end text-right md:flex lg:right-10"
    >
      {track ? (
        <>
          <div className="font-mono text-[11px] tracking-[0.25em] text-muted-foreground uppercase">
            Most played · all time
          </div>
          <div className="mt-3 flex items-center gap-3">
            <div className="min-w-0">
              <div className="truncate font-display text-3xl leading-tight italic">
                {track.name}
              </div>
              <div className="truncate text-sm text-muted-foreground">
                {track.artist} · {fmt(track.streams)} plays
              </div>
            </div>
            <Cover src={track.image} name={track.name} className="size-14 shrink-0 shadow-2xl" />
          </div>
        </>
      ) : (
        <div className="font-mono text-[11px] tracking-[0.25em] text-muted-foreground uppercase">
          Every stream since day one
        </div>
      )}
      <div className="mt-4 flex h-6 items-end gap-1">
        {[0, 0.25, 0.1, 0.4, 0.2].map((d, i) => (
          <span
            key={i}
            className="animate-eq w-1 rounded-full bg-primary"
            style={{ height: "100%", animationDelay: `${d}s` }}
          />
        ))}
      </div>
    </motion.div>
  );
}
