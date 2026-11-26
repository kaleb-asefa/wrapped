import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";

import { AppShell, PageTitle } from "@/components/app-shell";
import { EntityRow, ErrorBlock, Loading, Panel } from "@/components/kit";
import { useApi, type AnyRow } from "@/lib/api";
import { date, duration, fmt } from "@/lib/format";

export const Route = createFileRoute("/on-this-day")({
  head: () => ({ meta: [{ title: "On this day — WrappedLab" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <OnThisDay />
    </AppShell>
  ),
});

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function OnThisDay() {
  const [day, setDay] = useState(() => new Date());
  const shift = (n: number) =>
    setDay((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  const { data, error, isLoading } = useApi<AnyRow>("/api/on-this-day", { day: iso(day) });
  return (
    <div className="space-y-6">
      <PageTitle
        title="On this day"
        sub="What you were playing on this date in years past"
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => shift(-1)}
              className="grid size-10 place-items-center rounded-full bg-secondary"
              aria-label="Previous day"
            >
              <ChevronLeft className="size-4" />
            </button>
            <input
              type="date"
              value={iso(day)}
              onChange={(e) => e.target.value && setDay(new Date(e.target.value + "T12:00:00"))}
              className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold outline-none"
            />
            <button
              onClick={() => shift(1)}
              className="grid size-10 place-items-center rounded-full bg-secondary"
              aria-label="Next day"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        }
      />
      {error ? (
        <ErrorBlock error={error} />
      ) : isLoading || !data ? (
        <Loading />
      ) : data.years.length === 0 ? (
        <Panel>
          <div className="py-12 text-center text-muted-foreground">
            <History className="mx-auto mb-3 size-8 text-primary" />
            No plays on {data.label} in any year. Try another date.
          </div>
        </Panel>
      ) : (
        <div className="relative space-y-6 border-l-2 border-border pl-6 md:pl-10">
          {data.years.map((y: AnyRow, i: number) => (
            <motion.div
              key={y.year}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.08 }}
              className="relative"
            >
              <span className="absolute top-6 -left-[33px] size-4 rounded-full border-4 border-background bg-primary md:-left-[49px]" />
              <Panel
                title={<span className="text-2xl font-black">{y.year}</span>}
                sub={`${date(y.date, { weekday: "long" })} · ${duration(y.minutes)} · ${fmt(y.streams)} plays`}
              >
                <div className="grid gap-1 md:grid-cols-2">
                  {y.tracks.map((t: AnyRow) => (
                    <EntityRow
                      key={t.id}
                      item={t}
                      kind="tracks"
                      compact
                      right={<span className="text-xs text-muted-foreground">{t.plays}×</span>}
                    />
                  ))}
                </div>
              </Panel>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
