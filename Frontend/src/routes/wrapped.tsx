import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { Cover, ErrorBlock, Loading, Spectrum, useStill } from "@/components/kit";
import { ShareActions, ShareSlides } from "@/components/share";
import { Logo } from "@/components/theme-toggle";
import { useApi, type AnyRow } from "@/lib/api";
import { date, duration, fmt, hourLabel } from "@/lib/format";
import { usePeriod } from "@/lib/session";
import { fitScale, SLIDE } from "@/lib/share-files";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/wrapped")({
  head: () => ({ meta: [{ title: "Your Wrapped — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Wrapped />
    </AppShell>
  ),
});

const BG = [
  "from-[oklch(0.45_0.18_150)] to-[oklch(0.22_0.08_200)]",
  "from-[oklch(0.5_0.2_350)] to-[oklch(0.25_0.1_300)]",
  "from-[oklch(0.55_0.17_80)] to-[oklch(0.3_0.1_30)]",
  "from-[oklch(0.45_0.17_270)] to-[oklch(0.2_0.08_240)]",
  "from-[oklch(0.5_0.16_200)] to-[oklch(0.22_0.07_160)]",
  "from-[oklch(0.48_0.2_25)] to-[oklch(0.22_0.08_350)]",
];
const DURATION = 6500;

function Wrapped() {
  const { period, label } = usePeriod();
  const { data, error, isLoading } = useApi<AnyRow>("/api/wrapped", { period });
  if (error) return <ErrorBlock error={error} />;
  if (isLoading || !data)
    return <Loading className="min-h-[60vh]" label="Wrapping up your listening…" />;
  return <Story d={data} label={label} />;
}

function Story({ d, label }: { d: AnyRow; label: string }) {
  const slides = buildSlides(d, label);
  const { outer, below, scale } = useFitScale();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [t0, setT0] = useState(() => Date.now());
  const [progress, setProgress] = useState(0);
  const go = useCallback(
    (n: number) => {
      setI(Math.max(0, Math.min(slides.length - 1, n)));
      setT0(Date.now());
      setProgress(0);
    },
    [slides.length],
  );
  useEffect(() => {
    if (paused || i === slides.length - 1) return;
    const start = Date.now() - progress * DURATION;
    const id = setInterval(() => {
      const p = (Date.now() - start) / DURATION;
      if (p >= 1) go(i + 1);
      else setProgress(p);
    }, 50);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, paused, t0, go, slides.length]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
      if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [i, go]);

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center">
      <div ref={outer} className="flex w-full justify-center">
        <div className="relative" style={{ width: SLIDE.w * scale, height: SLIDE.h * scale }}>
          <div
            style={{ width: SLIDE.w, height: SLIDE.h, transform: `scale(${scale})` }}
            className={cn(
              "relative origin-top-left overflow-hidden rounded-[2rem] bg-gradient-to-br text-white shadow-2xl",
              BG[i % BG.length],
            )}
          >
            <div className="absolute inset-x-3 top-3 z-20 flex gap-1">
              {slides.map((_, j) => (
                <div key={j} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                  <div
                    className="h-full bg-white"
                    style={{ width: j < i ? "100%" : j === i ? `${progress * 100}%` : "0%" }}
                  />
                </div>
              ))}
            </div>
            <div className="absolute top-7 right-3 left-3 z-20 flex items-center justify-between">
              <div className="scale-90 [&_*]:!text-white">
                <Logo />
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => setPaused((p) => !p)}
                  className="grid size-8 place-items-center rounded-full bg-black/20"
                  aria-label="Pause"
                >
                  {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                </button>
                <Link
                  to="/overview"
                  className="grid size-8 place-items-center rounded-full bg-black/20"
                  aria-label="Close"
                >
                  <X className="size-4" />
                </Link>
              </div>
            </div>
            <button
              className="absolute inset-y-0 left-0 z-10 w-1/3"
              onClick={() => go(i - 1)}
              aria-label="Previous"
            />
            <button
              className="absolute inset-y-0 right-0 z-10 w-2/3"
              onClick={() => go(i + 1)}
              aria-label="Next"
            />
            <AnimatePresence mode="wait">
              <motion.div
                key={i}
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.45 }}
                className={cn(
                  "absolute inset-0 flex flex-col justify-center px-7 pt-16 pb-10",
                  i === slides.length - 1 && "z-20",
                )}
              >
                {slides[i]}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
      <div ref={below} className="flex flex-col items-center">
        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={() => go(i - 1)}
            className="grid size-10 place-items-center rounded-full bg-secondary"
            aria-label="Previous slide"
          >
            <ChevronLeft className="size-5" />
          </button>
          <span className="text-sm text-muted-foreground tabular-nums">
            {i + 1} / {slides.length}
          </span>
          <button
            onClick={() => go(i + 1)}
            className="grid size-10 place-items-center rounded-full bg-secondary"
            aria-label="Next slide"
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Tap or use ← → · space to pause · change the period in the header
        </p>
        <div className="mt-4">
          <ShareSlides slides={slides} backgrounds={BG} label={label} />
        </div>
      </div>
    </div>
  );
}

/** Scale for the slide frame so it and the controls under it fit the window without scrolling,
 *  like a phone story. Tracks window and layout (sidebar) size changes. */
function useFitScale() {
  const outer = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      const el = outer.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const room = window.innerHeight - top - (below.current?.offsetHeight ?? 0) - 24;
      setScale(fitScale(el.clientWidth, room));
    };
    fit();
    window.addEventListener("resize", fit);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    if (outer.current) ro?.observe(outer.current);
    return () => {
      window.removeEventListener("resize", fit);
      ro?.disconnect();
    };
  }, []);
  return { outer, below, scale };
}

function Rise({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const still = useStill();
  if (still) return <div className={className}>{children}</div>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.5 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return (
    <div className="text-xs font-bold tracking-[0.25em] text-white/70 uppercase">{children}</div>
  );
}

function List({ items, kind }: { items: AnyRow[]; kind: string }) {
  return (
    <ol className="mt-6 space-y-3">
      {items.map((it, j) => (
        <Rise key={it.id} delay={0.25 + j * 0.12}>
          <li className="flex items-center gap-3">
            <span className="w-5 text-lg font-black text-white/60">{j + 1}</span>
            <Cover
              raw
              src={it.image}
              name={it.name}
              round={kind === "artists"}
              className="size-12"
            />
            <div className="min-w-0">
              <div className="truncate font-bold">{it.name}</div>
              <div className="truncate text-xs text-white/65">
                {kind === "artists" ? duration(it.minutes) : it.artist}
              </div>
            </div>
          </li>
        </Rise>
      ))}
    </ol>
  );
}

function buildSlides(d: AnyRow, label: string): ReactNode[] {
  const t = d.totals;
  const s: ReactNode[] = [];
  s.push(
    <div className="text-center">
      <Rise>
        <Kicker>{label}</Kicker>
      </Rise>
      <Rise delay={0.2}>
        <h2 className="mt-4 text-5xl leading-none font-black">
          {/^\d{4}$/.test(label) ? `Your ${label} in sound.` : "Your listening, wrapped."}
        </h2>
      </Rise>
      <Rise delay={0.5}>
        <p className="mt-4 text-white/75">
          {fmt(t.streams)} streams, from {date(t.first_day)} to {date(t.last_day)}. Let's unwrap it.
        </p>
      </Rise>
    </div>,
  );
  s.push(
    <div>
      <Rise>
        <Kicker>You listened for</Kicker>
      </Rise>
      <Rise delay={0.2}>
        <div className="mt-3 text-7xl font-black tabular-nums">{fmt(t.minutes)}</div>
        <div className="text-2xl font-bold">minutes</div>
      </Rise>
      <Rise delay={0.5}>
        <p className="mt-6 text-lg text-white/80">
          That's {fmt(t.minutes / 1440, 1)} days. You pressed play on {fmt(t.active_days)} different
          days and met {fmt(t.artists)} artists.
        </p>
      </Rise>
    </div>,
  );
  if (d.top_genre)
    s.push(
      <div>
        <Rise>
          <Kicker>Your top genre</Kicker>
        </Rise>
        <Rise delay={0.2}>
          <div className="mt-4 text-6xl leading-none font-black capitalize">{d.top_genre.name}</div>
        </Rise>
        <Rise delay={0.5}>
          <p className="mt-6 text-white/80">About {duration(d.top_genre.minutes)} of it.</p>
        </Rise>
      </div>,
    );
  if (d.top_artist)
    s.push(
      <div className="text-center">
        <Rise>
          <Kicker>Your top artist</Kicker>
        </Rise>
        <Rise delay={0.15} className="mt-6 flex justify-center">
          <Cover
            raw
            src={d.top_artist.image}
            name={d.top_artist.name}
            round
            className="size-52 shadow-2xl ring-4 ring-white/20"
          />
        </Rise>
        <Rise delay={0.4}>
          <div className="mt-6 text-4xl font-black">{d.top_artist.name}</div>
          <p className="mt-2 text-white/80">
            {duration(d.top_artist.minutes)} · {fmt(d.top_artist.streams)} plays
          </p>
        </Rise>
      </div>,
    );
  if (d.top_artists?.length > 1)
    s.push(
      <div>
        <Rise>
          <Kicker>Your top artists</Kicker>
        </Rise>
        <List items={d.top_artists} kind="artists" />
      </div>,
    );
  if (d.top_track)
    s.push(
      <div className="text-center">
        <Rise>
          <Kicker>Your song of the period</Kicker>
        </Rise>
        <Rise delay={0.15} className="mt-6 flex justify-center">
          <Cover
            raw
            src={d.top_track.image}
            name={d.top_track.name}
            className="size-52 shadow-2xl"
          />
        </Rise>
        <Rise delay={0.4}>
          <div className="mt-6 text-3xl leading-tight font-black">{d.top_track.name}</div>
          <div className="text-white/75">{d.top_track.artist}</div>
          <p className="mt-3 text-white/80">Played {fmt(d.top_track.streams)} times.</p>
        </Rise>
      </div>,
    );
  if (d.top_tracks?.length > 1)
    s.push(
      <div>
        <Rise>
          <Kicker>Your top songs</Kicker>
        </Rise>
        <List items={d.top_tracks} kind="tracks" />
      </div>,
    );
  s.push(
    <div>
      <Rise>
        <Kicker>Your rhythm</Kicker>
      </Rise>
      <Rise delay={0.2}>
        <div className="mt-4 text-5xl font-black">{d.chronotype?.label ?? "—"}</div>
      </Rise>
      <Rise delay={0.4} className="mt-6 space-y-3 text-lg text-white/85">
        <p>
          Peak hour: <b>{hourLabel(d.peak_hour)}</b>
        </p>
        {d.peak_month && (
          <p>
            Biggest month: <b>{d.peak_month.label}</b> ({duration(d.peak_month.minutes)})
          </p>
        )}
        {d.longest_streak && (
          <p>
            Longest streak: <b>{d.longest_streak.days} days</b> in a row
          </p>
        )}
        <p>
          New artists discovered: <b>{fmt(d.new_artists)}</b>
        </p>
      </Rise>
    </div>,
  );
  s.push(
    <div>
      <Rise>
        <Kicker>Your listening personality</Kicker>
      </Rise>
      <Rise delay={0.2}>
        <div className="mt-3 text-3xl leading-tight font-black">{d.personality.archetype}</div>
        <p className="mt-2 text-white/80">{d.personality.blurb}</p>
      </Rise>
      <Rise delay={0.5} className="mt-5 space-y-3 [&_*]:text-white">
        {d.personality.spectrums.map((sp: AnyRow) => (
          <Spectrum key={sp.id} left={sp.left} right={sp.right} value={sp.value} />
        ))}
      </Rise>
    </div>,
  );
  s.push(<SummarySlide d={d} label={label} />);
  return s;
}

function SummarySlide({ d, label }: { d: AnyRow; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const still = useStill();
  return (
    <div className="flex h-full flex-col justify-center gap-4">
      <div ref={ref} className="rounded-3xl bg-black/35 p-5 backdrop-blur">
        <div className="text-xs font-bold tracking-[0.25em] text-white/70 uppercase">
          {label} · Rewind
        </div>
        <div className="mt-3 flex items-center gap-3">
          {d.top_artist && (
            <Cover
              raw
              src={d.top_artist.image}
              name={d.top_artist.name}
              round
              className="size-16"
            />
          )}
          <div className="min-w-0">
            <div className="text-2xl font-black">{d.personality.archetype}</div>
            <div className="text-sm text-white/70">{fmt(d.totals.minutes)} minutes</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-[10px] font-bold tracking-widest text-white/60 uppercase">
              Top artists
            </div>
            {d.top_artists.map((a: AnyRow, j: number) => (
              <div key={a.id} className="truncate">
                {j + 1}. {a.name}
              </div>
            ))}
          </div>
          <div>
            <div className="text-[10px] font-bold tracking-widest text-white/60 uppercase">
              Top songs
            </div>
            {d.top_tracks.map((a: AnyRow, j: number) => (
              <div key={a.id} className="truncate">
                {j + 1}. {a.name}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-xl bg-white/10 p-2">
            <div className="text-white/60">Genre</div>
            <div className="truncate font-bold capitalize">{d.top_genre?.name ?? "—"}</div>
          </div>
          <div className="rounded-xl bg-white/10 p-2">
            <div className="text-white/60">Peak</div>
            <div className="font-bold">{hourLabel(d.peak_hour)}</div>
          </div>
          <div className="rounded-xl bg-white/10 p-2">
            <div className="text-white/60">Type</div>
            <div className="truncate font-bold">{d.chronotype?.label}</div>
          </div>
        </div>
      </div>
      {!still && <ShareActions target={ref} filename="my-rewind.png" />}
    </div>
  );
}
