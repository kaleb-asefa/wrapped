import { createFileRoute } from "@tanstack/react-router";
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
  head: () => ({ meta: [{ title: "Explore — WrappedLab" }] }),
  ssr: false,
  component: () => (
    <AppShell wide>
      <Explore />
    </AppShell>
  ),
});

const CHAPTERS = [
  ["climb", "The Climb"],
  ["rhythm", "When You Listen"],
  ["sound", "Your Sound"],
  ["taste", "Your Taste"],
  ["behavior", "How You Listen"],
  ["discovery", "Discovery & Loyalty"],
  ["life", "Your Listening Life"],
  ["over-time", "Over Time"],
  ["evolution", "Taste Changes"],
  ["sound-detail", "Sound Detail"],
  ["deep-cuts", "Deep Cuts"],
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

function Explore() {
  const { label, period } = usePeriod();
  const active = useScrollSpy(CHAPTERS.map((c) => c[0]));
  return (
    <div className="grid gap-8 xl:grid-cols-[190px_minmax(0,1fr)] 2xl:gap-14">
      <aside className="hidden xl:block">
        <nav className="sticky top-24 -ml-2 space-y-0.5">
          <div className="mb-3 text-xs font-bold tracking-widest text-muted-foreground uppercase">
            Chapters
          </div>
          {CHAPTERS.map(([id, t], i) => (
            <a
              key={id}
              href={`#${id}`}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition",
                active === id
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="font-mono text-[10px]">{String(i + 1).padStart(2, "0")}</span>
              {t}
            </a>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 space-y-16 2xl:space-y-20" key={period}>
        <PageTitle title="Explore" sub={`A closer look at your listening · ${label}`} />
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
