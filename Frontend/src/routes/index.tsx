import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarHeart,
  Heart,
  Lock,
  Mail,
  MousePointerClick,
  Send,
  Upload,
} from "lucide-react";
import { motion } from "motion/react";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { BuiltBy } from "@/components/contact";
import { Cover } from "@/components/kit";
import { ExportReminder } from "@/components/reminder";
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
  component: Landing,
});

// Captured from a real Wrapped deck (no sample numbers). Later images stack on top, so the
// front card goes last.
const DECK = [
  {
    src: "/landing/wrapped-top-artist.webp",
    alt: "Wrapped card: top artist",
    tilt: "-translate-x-[34%] -rotate-6 sm:-translate-x-[58%] sm:-rotate-12",
  },
  {
    src: "/landing/wrapped-top-albums.webp",
    alt: "Wrapped card: top albums",
    tilt: "translate-x-[34%] rotate-6 sm:translate-x-[58%] sm:rotate-12",
  },
  { src: "/landing/wrapped-top-song.webp", alt: "Wrapped card: top song", tilt: "-translate-y-3" },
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
  {
    icon: Mail,
    t: "Wait for the email",
    d: "It usually takes 2–4 days.",
    extra: <ExportReminder />,
  },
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

            <div className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-6 pt-32 pb-12">
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, ease: "easeOut" }}
              >
                <h1 className="font-display text-[clamp(5.5rem,min(15vw,24svh),12rem)] leading-[0.8] tracking-tight">
                  Rewind<span className="text-primary">.</span>
                </h1>
                <p className="mt-10 max-w-xl font-display text-3xl leading-tight md:text-4xl">
                  Charts, moods, habits and your own Wrapped from your Spotify history.
                </p>
                <div className="mt-10">
                  <Link
                    to={loaded ? "/overview" : "/upload"}
                    className="group inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3.5 font-bold text-primary-foreground shadow-glow transition hover:scale-[1.03]"
                  >
                    {loaded ? "Open your dashboard" : "Rewind my history"}
                    <ArrowUpRight className="size-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </Link>
                </div>
                <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
                  <Lock className="size-3.5 text-primary" /> No Spotify login. Your history stays on
                  this server.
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

        <section
          id="wrapped"
          className="mx-auto grid max-w-7xl scroll-mt-24 items-center gap-12 px-6 py-16 md:grid-cols-[2fr_3fr]"
        >
          <div>
            <h2 className="text-3xl font-black tracking-tight md:text-4xl">Your own Wrapped</h2>
            <p className="mt-3 max-w-sm text-muted-foreground">
              Top artist, songs, albums and your vibe as story cards, for any year or range. Save
              each one as an image.
            </p>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="relative mx-auto grid h-[20rem] w-full max-w-md place-items-center sm:h-[28rem]"
          >
            {DECK.map(({ src, alt, tilt }) => (
              <img
                key={src}
                src={src}
                alt={alt}
                width={540}
                height={958}
                loading="lazy"
                className={cn(
                  "absolute h-full w-auto rounded-[1.25rem] shadow-2xl ring-1 ring-white/10",
                  tilt,
                )}
              />
            ))}
          </motion.div>
        </section>

        <section id="get-your-data" className="mx-auto max-w-7xl scroll-mt-10 px-6 py-16">
          <div className="glass rounded-[2rem] p-8 md:p-12">
            <h2 className="text-3xl font-black tracking-tight">Get your full history</h2>
            <p className="mt-1 text-muted-foreground">
              It's free and takes two minutes to request.
            </p>
            <div className="mt-8 grid gap-6 md:grid-cols-4">
              {STEPS.map(({ icon: I, t, d, extra }, i) => (
                <div key={t}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 place-items-center rounded-full bg-brand-gradient font-black text-primary-foreground">
                      {i + 1}
                    </span>
                    <I className="size-5 text-muted-foreground" />
                  </div>
                  <h3 className="mt-4 font-bold">{t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                  {extra}
                </div>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3">
              <a
                href="https://www.spotify.com/account/privacy/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 font-semibold text-primary hover:underline"
              >
                Open Spotify privacy settings <ArrowRight className="size-4" />
              </a>
              <a
                href="https://t.me/data_science_ethiopia"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
              >
                <Send className="size-4" /> Updates on Telegram
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60 px-6 py-8 text-center text-xs text-muted-foreground">
        <p className="mb-3 text-sm">
          <BuiltBy />
        </p>
        <Heart className="mr-1 inline size-3 text-primary" /> Rewind. Not affiliated with Spotify.{" "}
        <Link to="/privacy" className="underline underline-offset-4 hover:text-foreground">
          Privacy
        </Link>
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
      className="absolute right-6 bottom-12 hidden max-w-sm flex-col items-end text-right md:flex lg:right-10"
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
