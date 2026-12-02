import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Heart, Lock, Play } from "lucide-react";
import { motion } from "motion/react";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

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
  { t: "Charts", d: "Top artists, tracks, albums and genres for any period, with rank moves." },
  { t: "Bar races", d: "Your top artists, month by month." },
  { t: "Mood and sound", d: "Energy, tempo and mood across your library." },
  { t: "Habits", d: "When you listen, streaks, skips and new discoveries." },
  { t: "Your own Wrapped", d: "A shareable story for any year or range." },
  { t: "Compare", d: "Two periods side by side." },
];

const STEPS = [
  { t: "Open privacy settings", d: "Spotify account → Security & privacy → Account privacy." },
  { t: "Request your history", d: "Tick “Extended streaming history”." },
  { t: "Wait for the email", d: "Usually a few days, up to 30." },
  { t: "Upload it here", d: "The .zip or the Streaming_History_Audio_*.json files." },
];

function Landing() {
  const { data } = useSession();
  // The server can't know about this browser's session, so only switch to the
  // "you have data" variant after hydration (avoids a server/client mismatch).
  const mounted = useMounted();
  const loaded = mounted && data?.loaded;
  const scrolled = useScrolled(40);
  return (
    <div className="min-h-screen overflow-x-hidden bg-app">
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
          <nav className="flex items-center gap-2 text-sm sm:gap-4">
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
                  Your Spotify streaming history as charts, moods and habits.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-6">
                  <Link
                    to={loaded ? "/overview" : "/upload"}
                    className="group flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-bold text-primary-foreground shadow-glow transition hover:scale-[1.03]"
                  >
                    {loaded ? "Open your dashboard" : "Rewind my history"}
                    <ArrowUpRight className="size-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </Link>
                  {!loaded && (
                    <a
                      href="#get-your-data"
                      className="flex items-center gap-2 font-semibold transition hover:text-primary"
                    >
                      <Play className="size-4 fill-current" /> How to get your data
                    </a>
                  )}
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

        <section className="mx-auto max-w-5xl px-6 py-16">
          <Kicker>What's inside</Kicker>
          <ul className="mt-8 grid gap-x-12 gap-y-8 sm:grid-cols-2">
            {FEATURES.map(({ t, d }) => (
              <li key={t} className="border-t border-border/60 pt-4">
                <h3 className="font-bold">{t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{d}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="get-your-data" className="mx-auto max-w-5xl scroll-mt-10 px-6 py-16">
          <div className="glass rounded-[2rem] p-8 md:p-12">
            <h2 className="font-display text-3xl tracking-tight md:text-4xl">
              Get your full history
            </h2>
            <p className="mt-1 text-muted-foreground">Free, and two minutes to request.</p>
            <ol className="mt-8 grid gap-6 md:grid-cols-4">
              {STEPS.map(({ t, d }, i) => (
                <li key={t}>
                  <span className="grid size-9 place-items-center rounded-full bg-primary/15 font-bold text-primary">
                    {i + 1}
                  </span>
                  <h3 className="mt-3 font-bold">{t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                </li>
              ))}
            </ol>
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
        <Heart className="mr-1 inline size-3 text-primary" /> Rewind. Not affiliated with Spotify.
      </footer>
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
