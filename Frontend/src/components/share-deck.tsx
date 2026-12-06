import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Images,
  Loader2,
  Pause,
  Play,
  Share2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Mode } from "@/lib/api";
import { buildDeck, cardLoading, PORTRAIT } from "@/lib/deck/cards";
import { attachCovers, loadDeckData } from "@/lib/deck/data";
import type { Card } from "@/lib/deck/types";
import { loaded, pause, play, prime, stateOf, stop, usePreview } from "@/lib/preview";
import { canShareImages, deliver, slug } from "@/lib/share-files";
import { cn } from "@/lib/utils";

const COVER_WAIT_MS = 12_000;
/** How long each card shows before the story moves on (the old Wrapped story's pace). */
const STORY_MS = 6500;
/** Exports draw each card at 2× its design size: 2160×3840 stories, 3840×2160 recaps. */
const EXPORT_SCALE = 2;
const SOUND_KEY = "rewind_story_sound";

/** Canvas text only uses a web font once that weight has loaded, so load every weight the
 *  cards draw with before the first paint. */
async function loadFonts() {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all(
    [
      ...["400", "600", "700", "800"].map((w) => `${w} 40px 'Plus Jakarta Sans'`),
      "400 40px 'Instrument Serif'", // the "Rewind." logo
    ].map((f) => document.fonts.load(f).catch(() => undefined)),
  );
}

function cardToFile(card: Card, name: string): Promise<File> {
  const el = document.createElement("canvas");
  el.width = card.w * EXPORT_SCALE;
  el.height = card.h * EXPORT_SCALE;
  const ctx = el.getContext("2d");
  if (!ctx) return Promise.reject(new Error("no canvas"));
  ctx.scale(EXPORT_SCALE, EXPORT_SCALE);
  card.render(ctx);
  return new Promise((resolve, reject) =>
    el.toBlob(
      (b) => (b ? resolve(new File([b], name, { type: "image/png" })) : reject(new Error("empty"))),
      "image/png",
    ),
  );
}

/**
 * Wrapped-style share deck, ported from rewind-v2: a carousel of canvas cards, exported as
 * PNGs. The preview canvas is the exported image, scaled to fit the window.
 */
export function ShareDeck({
  period,
  mode,
  label,
  years,
}: {
  period: string;
  mode: Mode;
  label: string;
  years: readonly number[];
}) {
  const queryClient = useQueryClient();
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const [deck, setDeck] = useState<Card[] | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const covers = useRef<Promise<void> | null>(null);
  const paintRef = useRef(() => {});
  const [canShare] = useState(canShareImages);
  const [sound, setSound] = useState(
    () => typeof localStorage === "undefined" || localStorage.getItem(SOUND_KEY) !== "off",
  );
  // The browser refused to start audio before any click on the page.
  const [blocked, setBlocked] = useState(false);
  const yearsKey = years.join(",");

  // Build on load and on period change: wait for fonts, load the data, then attach covers in
  // the background, repainting as they arrive.
  useEffect(() => {
    let cancelled = false;
    setDeck(null);
    setIndex(0);
    setProgress(0);
    (async () => {
      await loadFonts();
      const ys = yearsKey ? yearsKey.split(",").map(Number) : [];
      const data = await loadDeckData(queryClient, period, mode, label, ys);
      if (cancelled) return;
      setDeck(buildDeck(data));
      covers.current = data
        ? attachCovers(data, () => !cancelled && paintRef.current())
        : Promise.resolve();
    })();
    return () => {
      cancelled = true;
    };
  }, [queryClient, period, mode, label, yearsKey]);

  const n = deck?.length ?? 0;
  // A story: it stops at the first and last card instead of wrapping around.
  const current = Math.max(0, Math.min(n - 1, index));
  const card = deck?.[current] ?? null;

  const go = useCallback(
    (i: number) => {
      setIndex(Math.max(0, Math.min(n - 1, i)));
      setProgress(0);
    },
    [n],
  );

  // Auto-advance like the old story. Progress is only read when (re)starting, so resuming
  // after a pause carries on from where the bar stopped.
  useEffect(() => {
    if (!deck || paused || busy || current >= n - 1) return;
    const start = Date.now() - progress * STORY_MS;
    const id = setInterval(() => {
      const p = (Date.now() - start) / STORY_MS;
      if (p >= 1) go(current + 1);
      else setProgress(p);
    }, 50);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, paused, busy, current, n, go]);

  // The card's song plays while it shows. Cards sharing a song keep it going instead of
  // restarting it; pausing the story or exporting pauses it too.
  const audio = card?.audio ?? null;
  useEffect(() => {
    if (!audio) return stop();
    if (!sound || paused || busy) return pause();
    if (loaded() === audio && stateOf(audio) !== "idle") return;
    let live = true;
    void play(audio).then((r) => live && setBlocked(r === "blocked"));
    return () => {
      live = false;
    };
  }, [audio, sound, paused, busy]);

  useEffect(() => stop, []);

  // A song's first lookup and download take several seconds, longer than a card shows, so
  // load every song in the deck as soon as it's built: the top song's card is ~30 s away.
  useEffect(() => {
    if (!deck || !sound) return;
    for (const src of new Set(deck.map((c) => c.audio))) if (src) prime(src);
  }, [deck, sound]);
  const { state: songState } = usePreview(audio);

  const toggleSound = () => {
    const on = !sound || blocked;
    setSound(on);
    setBlocked(false);
    if (on) localStorage.removeItem(SOUND_KEY);
    else localStorage.setItem(SOUND_KEY, "off");
    // Start from inside the click, which is what lets a blocked browser play.
    if (on && audio && !paused && !busy) void play(audio);
  };

  const paint = useCallback((c: Card | null) => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const w = c?.w ?? PORTRAIT.w;
    const h = c?.h ?? PORTRAIT.h;
    if (el.width !== w || el.height !== h) {
      el.width = w; // resizing also clears
      el.height = h;
    }
    if (c) c.render(ctx);
    else cardLoading(ctx);
  }, []);

  // Fit the preview to the room left in the window under the header and above the controls,
  // honouring the card's aspect.
  const fit = useCallback(() => {
    const el = canvas.current;
    const box = frame.current;
    if (!el || !box) return;
    const top = box.getBoundingClientRect().top + window.scrollY;
    const avail = window.innerHeight - top - (below.current?.offsetHeight ?? 0) - 40;
    const aspect = el.width / el.height;
    let height = Math.max(240, Math.min(720, avail));
    let width = height * aspect;
    const maxW = box.parentElement?.clientWidth ?? width;
    if (width > maxW) {
      width = maxW;
      height = width / aspect;
    }
    el.style.height = `${Math.round(height)}px`;
    el.style.width = `${Math.round(width)}px`;
  }, []);

  useLayoutEffect(() => {
    paint(card);
    fit();
  }, [card, paint, fit]);

  // Covers arrive after the deck is built: repaint whichever card is showing.
  useEffect(() => {
    paintRef.current = () => paint(card);
  }, [card, paint]);

  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "ArrowLeft") go(current - 1);
      else if (e.key === "ArrowRight") go(current + 1);
      // Space on a focused button presses that button; anywhere else it pauses the story.
      else if (e.key === " " && !target?.closest("button, a")) {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [go, current]);

  const coversSettled = () =>
    Promise.race([
      covers.current ?? Promise.resolve(),
      new Promise<void>((r) => setTimeout(r, COVER_WAIT_MS)),
    ]);

  async function run(job: () => Promise<void>) {
    setBusy(true);
    try {
      await coversSettled();
      await job();
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("Couldn't create the images.");
    } finally {
      setBusy(false);
    }
  }

  const exportCurrent = (share: boolean) =>
    run(async () => {
      if (!card) return;
      await deliver([await cardToFile(card, `rewind-${slug(card.title)}.png`)], share);
    });

  const exportAll = () =>
    run(async () => {
      if (!deck) return;
      const files: File[] = [];
      for (const [i, c] of deck.entries())
        files.push(
          await cardToFile(c, `rewind-${String(i + 1).padStart(2, "0")}-${slug(c.title)}.png`),
        );
      // Phones get one share sheet with every card; elsewhere a single zip download.
      await deliver(files, canShare, `rewind-${slug(label)}.zip`);
    });

  const round =
    "flex items-center gap-2 rounded-full px-5 py-3 font-bold transition active:scale-95 disabled:opacity-60";
  return (
    <div className="flex flex-col items-center gap-4" aria-label="Share your Rewind">
      <div
        ref={frame}
        className="relative shrink-0 overflow-hidden rounded-2xl shadow-2xl shadow-black/50"
      >
        <canvas
          ref={canvas}
          width={PORTRAIT.w}
          height={PORTRAIT.h}
          role="img"
          aria-label={card ? `Share card: ${card.title}` : "Building your cards"}
          className="block"
          style={{
            height: "clamp(240px, calc(100dvh - 300px), 720px)",
            aspectRatio: "1080 / 1920",
          }}
        />
        {n > 1 && (
          <>
            {/* Story progress: one bar per card, filling while it shows. */}
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex gap-1">
              {Array.from({ length: n }, (_, j) => (
                <div key={j} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                  <div
                    className="h-full bg-white"
                    style={{
                      width: j < current ? "100%" : j === current ? `${progress * 100}%` : "0%",
                    }}
                  />
                </div>
              ))}
            </div>
            {/* Tap the left third to go back, the rest to go on, like the old story. */}
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              onClick={() => go(current - 1)}
              className="absolute inset-y-0 left-0 z-10 w-1/3 cursor-w-resize"
            />
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              onClick={() => go(current + 1)}
              className="absolute inset-y-0 right-0 z-10 w-2/3 cursor-e-resize"
            />
            <button
              type="button"
              onClick={() => go(current - 1)}
              aria-label="Previous card"
              className="absolute top-1/2 left-2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition hover:bg-black/75 active:scale-95"
            >
              <ChevronLeft className="size-6" />
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              aria-label="Next card"
              className="absolute top-1/2 right-2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition hover:bg-black/75 active:scale-95"
            >
              <ChevronRight className="size-6" />
            </button>
          </>
        )}
      </div>
      <div ref={below} className="flex flex-col items-center gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Play" : "Pause"}
            className="grid size-9 place-items-center rounded-full bg-secondary hover:bg-elevated"
          >
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </button>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={sound && !blocked ? "Mute" : "Sound on"}
            className="flex h-9 items-center gap-2 rounded-full bg-secondary px-2.5 text-sm font-semibold hover:bg-elevated"
          >
            {!sound || blocked ? (
              <VolumeX className="size-4" />
            ) : songState === "loading" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Volume2 className="size-4" />
            )}
            {blocked && "Tap for sound"}
          </button>
          <div className="text-sm font-bold text-muted-foreground" aria-live="polite">
            {n ? `${current + 1} / ${n}` : "Loading…"}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: n }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Card ${i + 1}`}
              aria-current={i === current}
              onClick={() => go(i)}
              className={cn(
                "h-2 rounded-full transition-all",
                i === current ? "w-5 bg-primary" : "w-2 bg-foreground/30",
              )}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={!card || busy}
            onClick={() => exportCurrent(false)}
            className={cn(round, "bg-primary text-primary-foreground hover:opacity-90")}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Save this
          </button>
          <button
            type="button"
            disabled={!deck || busy}
            onClick={exportAll}
            className={cn(round, "bg-secondary hover:bg-elevated")}
          >
            <Images className="size-4" /> Save all {n || ""}
          </button>
          {canShare && (
            <button
              type="button"
              disabled={!card || busy}
              onClick={() => exportCurrent(true)}
              className={cn(round, "bg-secondary hover:bg-elevated")}
            >
              <Share2 className="size-4" /> Share
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
