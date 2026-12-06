import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { AppShell, PageTitle } from "@/components/app-shell";
import { Delta, EntityRow, ErrorBlock, Loading, Panel } from "@/components/kit";
import { axis, tip } from "@/components/viz";
import { useApi, type AnyRow } from "@/lib/api";
import { duration, fmt, hourLabel, hours, pct } from "@/lib/format";
import { usePeriod, useSession } from "@/lib/session";

export const Route = createFileRoute("/compare")({
  head: () => ({ meta: [{ title: "Compare — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Compare />
    </AppShell>
  ),
});

function PeriodSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { options } = usePeriod();
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-full border-0 bg-secondary px-4 py-2 text-sm font-semibold outline-none"
    >
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Compare() {
  const { data: session } = useSession();
  const years = (session?.years ?? []).map(String);
  const [a, setA] = useState(years[1] ?? "last365");
  const [b, setB] = useState(years[0] ?? "all");
  useEffect(() => {
    if (years.length >= 2) {
      setA(years[1]!);
      setB(years[0]!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.years?.join()]);
  const { mode } = usePeriod();
  const { data, error, isLoading } = useApi<{ a: AnyRow; b: AnyRow }>("/api/compare", {
    a,
    b,
    mode,
  });

  return (
    <div className="space-y-6">
      <PageTitle
        title="Compare"
        sub="Put two periods side by side"
        action={
          <div className="flex items-center gap-2">
            <PeriodSelect value={a} onChange={setA} />
            <ArrowRight className="size-4 text-muted-foreground" />
            <PeriodSelect value={b} onChange={setB} />
          </div>
        }
      />
      {error ? (
        <ErrorBlock error={error} />
      ) : isLoading || !data ? (
        <Loading />
      ) : (
        <CompareBody a={data.a} b={data.b} />
      )}
    </div>
  );
}

const METRICS = [
  ["minutes", "Hours", (v: number) => hours(v)],
  ["streams", "Streams", (v: number) => fmt(v)],
  ["tracks", "Unique tracks", (v: number) => fmt(v)],
  ["artists", "Unique artists", (v: number) => fmt(v)],
  ["active_days", "Active days", (v: number) => fmt(v)],
  ["skip_rate", "Skip rate", (v: number) => pct(v)],
  ["shuffle_rate", "Shuffle", (v: number) => pct(v)],
] as const;

function CompareBody({ a, b }: { a: AnyRow; b: AnyRow }) {
  const aArtists = new Set(a.top_artists.map((x: AnyRow) => x.name));
  const both = b.top_artists.filter((x: AnyRow) => aArtists.has(x.name)).map((x: AnyRow) => x.name);
  const hoursData = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    a: a.hours.find((x: AnyRow) => x.hour === h)?.minutes ?? 0,
    b: b.hours.find((x: AnyRow) => x.hour === h)?.minutes ?? 0,
  }));
  return (
    <>
      <Panel>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-y-3 text-center">
          <div className="text-sm font-bold text-chart-2">{a.period.label}</div>
          <div />
          <div className="text-sm font-bold text-primary">{b.period.label}</div>
          {METRICS.map(([k, label, f]) => {
            const av = a.totals[k] ?? 0;
            const bv = b.totals[k] ?? 0;
            const change = av ? ((bv - av) / av) * 100 : null;
            return (
              <div key={k} className="contents">
                <div className="text-2xl font-black tabular-nums">{f(av)}</div>
                <div className="px-4 text-xs font-semibold text-muted-foreground uppercase">
                  {label}
                  <div className="mt-1">
                    {change != null && Number.isFinite(change) && <Delta value={change} />}
                  </div>
                </div>
                <div className="text-2xl font-black tabular-nums">{f(bv)}</div>
              </div>
            );
          })}
        </div>
      </Panel>
      <div className="grid gap-6 md:grid-cols-2">
        {[a, b].map((side, i) => (
          <Panel
            key={i}
            title={`Top artists · ${side.period.label}`}
            sub={side.top_genre ? `Top genre: ${side.top_genre.name}` : undefined}
          >
            {side.top_artists.map((x: AnyRow) => (
              <EntityRow
                key={x.id}
                item={x}
                kind="artists"
                rank={x.rank}
                compact
                right={<span className="text-xs text-muted-foreground">{duration(x.minutes)}</span>}
              />
            ))}
          </Panel>
        ))}
        {[a, b].map((side, i) => (
          <Panel key={`t${i}`} title={`Top tracks · ${side.period.label}`}>
            {side.top_tracks.map((x: AnyRow) => (
              <EntityRow
                key={x.id}
                item={x}
                kind="tracks"
                rank={x.rank}
                compact
                right={<span className="text-xs text-muted-foreground">{fmt(x.streams)}×</span>}
              />
            ))}
          </Panel>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-[1.5fr_1fr]">
        <Panel title="Listening clock, compared">
          <div className="mb-2 flex gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded bg-chart-2" /> {a.period.label}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded bg-chart-1" /> {b.period.label}
            </span>
          </div>
          <div className="h-56">
            <ResponsiveContainer>
              <LineChart data={hoursData} margin={{ left: 0 }}>
                <XAxis
                  dataKey="hour"
                  {...axis}
                  tickFormatter={(h) => (h % 6 === 0 ? hourLabel(h) : "")}
                  interval={0}
                />
                <YAxis {...axis} hide />
                <Tooltip
                  {...tip}
                  labelFormatter={(h) => hourLabel(Number(h))}
                  formatter={(v, n) => [
                    duration(Number(v)),
                    n === "a" ? a.period.label : b.period.label,
                  ]}
                />
                <Line
                  dataKey="a"
                  stroke="var(--chart-2)"
                  strokeWidth={2}
                  dot={false}
                  type="monotone"
                />
                <Line
                  dataKey="b"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  dot={false}
                  type="monotone"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Still in your top 10" sub="Artists that made both lists">
          {both.length ? (
            <div className="flex flex-wrap gap-2">
              {both.map((n: string) => (
                <span
                  key={n}
                  className="rounded-full bg-primary/15 px-3 py-1.5 text-sm font-semibold text-primary"
                >
                  {n}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              A complete reshuffle. No artist survived.
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}
