import { createFileRoute } from "@tanstack/react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";

import { AppShell, PageTitle } from "@/components/app-shell";
import { ClimbChapter, RhythmChapter, SoundChapter, TasteChapter } from "@/components/chapters-a";
import {
  BehaviorChapter,
  DeepCutsChapter,
  DiscoveryChapter,
  EvolutionChapter,
  LifeChapter,
  OverTimeChapter,
  SoundDetailChapter,
} from "@/components/chapters-b";
import { usePeriod } from "@/lib/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/explore")({
  head: () => ({ meta: [{ title: "Explore — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell wide>
      <Explore />
    </AppShell>
  ),
});

const CHAPTERS = [
  ["climb", "Rankings Over Time"],
  ["rhythm", "When You Listen"],
  ["sound", "Your Sound"],
  ["taste", "Your Taste"],
  ["behavior", "How You Listen"],
  ["discovery", "Discovery & Loyalty"],
  ["life", "Big Days & Milestones"],
  ["over-time", "Year by Year"],
  ["evolution", "How Your Taste Changes"],
  ["sound-detail", "Sound in Detail"],
  ["deep-cuts", "Habits & Obsessions"],
] as const;

function useScrollSpy(ids: readonly string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    const t = setTimeout(
      () =>
        ids.forEach(
          (id) => document.getElementById(id) && obs.observe(document.getElementById(id)!),
        ),
      300,
    );
    return () => {
      clearTimeout(t);
      obs.disconnect();
    };
  }, [ids]);
  return active;
}

const SIDEBAR_KEY = "wrappedlab_explore_chapters";

/** Chapters above a linked one (e.g. /explore#behavior) load lazily and grow after the first
 *  jump, which leaves the reader short of it. Re-aim while they settle, unless the reader has
 *  started scrolling on their own. */
function useHashLanding() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    let moved = false;
    const stop = () => {
      moved = true;
    };
    const events = ["wheel", "touchstart", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    const timers = [150, 900, 2000].map((ms) =>
      setTimeout(() => !moved && document.getElementById(id)?.scrollIntoView(), ms),
    );
    return () => {
      timers.forEach(clearTimeout);
      events.forEach((e) => window.removeEventListener(e, stop));
    };
  }, []);
}

function Explore() {
  const { label, period } = usePeriod();
  const active = useScrollSpy(CHAPTERS.map((c) => c[0]));
  useHashLanding();
  // Remembered per browser: people who prefer the full-width view keep it.
  const [open, setOpen] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== "closed");
  const toggle = () => {
    setOpen(!open);
    localStorage.setItem(SIDEBAR_KEY, open ? "closed" : "open");
  };
  return (
    <div
      className={cn(
        "grid gap-8 transition-[grid-template-columns] duration-300 ease-out 2xl:gap-14",
        open ? "xl:grid-cols-[190px_minmax(0,1fr)]" : "xl:grid-cols-[40px_minmax(0,1fr)]",
      )}
    >
      <aside className="hidden xl:block">
        <nav className="sticky top-24 -ml-2 space-y-0.5 overflow-hidden">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span
              className={cn(
                "pl-1 text-xs font-bold tracking-widest whitespace-nowrap text-muted-foreground uppercase transition-opacity",
                !open && "pointer-events-none w-0 opacity-0",
              )}
            >
              Chapters
            </span>
            <button
              onClick={toggle}
              className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-muted-foreground transition hover:bg-primary/15 hover:text-primary"
              aria-label={open ? "Hide chapters" : "Show chapters"}
              aria-expanded={open}
              title={open ? "Hide chapters" : "Show chapters"}
            >
              {open ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </button>
          </div>
          {CHAPTERS.map(([id, t], i) => (
            <a
              key={id}
              href={`#${id}`}
              title={open ? undefined : t}
              aria-label={t}
              className={cn(
                "flex items-center gap-3 rounded-xl py-2 text-sm font-semibold whitespace-nowrap transition",
                open ? "px-3" : "justify-center px-0",
                active === id
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="font-mono text-[10px]">{String(i + 1).padStart(2, "0")}</span>
              {open && t}
            </a>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 space-y-16 2xl:space-y-20" key={period}>
        <PageTitle title="Explore" kicker={label} sub="A closer look at your listening" />
        <nav className="no-scrollbar sticky top-16 z-30 -mx-4 flex gap-2 overflow-x-auto bg-background/80 px-4 py-2 backdrop-blur xl:hidden">
          {CHAPTERS.map(([id, t]) => (
            <a
              key={id}
              href={`#${id}`}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold",
                active === id
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground",
              )}
            >
              {t}
            </a>
          ))}
        </nav>
        <ClimbChapter />
        <RhythmChapter />
        <SoundChapter />
        <TasteChapter />
        <BehaviorChapter />
        <DiscoveryChapter />
        <LifeChapter />
        <OverTimeChapter />
        <EvolutionChapter />
        <SoundDetailChapter />
        <DeepCutsChapter />
      </div>
    </div>
  );
}
