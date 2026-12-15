import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Disc3,
  Download,
  Flame,
  Heart,
  Mic2,
  Moon,
  Music2,
  PartyPopper,
  Repeat,
  Search,
  Share2,
  SkipForward,
  Sunrise,
  Tags,
  Target,
} from "lucide-react";
import { motion, useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { AppShell, PageTitle } from "@/components/app-shell";
import {
  Cover,
  EntityLink,
  EntityRow,
  ErrorBlock,
  HBar,
  Loading,
  Panel,
  RankChange,
  RawRankChange,
  Segmented,
} from "@/components/kit";
import { ShareDialog, TopShareCard } from "@/components/share";
import { api, apiUrl, sessionId, type AnyRow, type Entity, type Mode } from "@/lib/api";
import { useLazyApi } from "@/lib/lazy";
import { date, duration, fmt, pct } from "@/lib/format";
import { usePeriod } from "@/lib/session";
import { cn } from "@/lib/utils";

type Tab = "artists" | "tracks" | "albums" | "genres";

export const Route = createFileRoute("/charts")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({
    tab: ["artists", "tracks", "albums", "genres"].includes(String(s.tab))
      ? (s.tab as Tab)
      : undefined,
  }),
  head: () => ({ meta: [{ title: "Charts — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Charts />
    </AppShell>
  ),
});

type Size = 10 | 20 | 50 | 100 | "all";
const SIZES: Size[] = [10, 20, 50, 100, "all"];
const WEIGHTS_NOTE =
  "Weighted: a play you started counts 1, the next song in your album or playlist ½, a shuffle pick ¼, a skip 0.";
const ALL_PAGE = 100;
const SIZE_KEY = "wrappedlab_chart_size";

function useChartSize() {
  const [size, setSize] = useState<Size>(20);
  useEffect(() => {
    const saved = localStorage.getItem(SIZE_KEY);
    if (saved) setSize(saved === "all" ? "all" : (Number(saved) as Size));
  }, []);
  return [
    size,
    (s: Size) => {
      setSize(s);
      localStorage.setItem(SIZE_KEY, String(s));
    },
  ] as const;
}
const ICONS: Record<string, React.ReactNode> = {
  flame: <Flame className="size-4" />,
  repeat: <Repeat className="size-4" />,
  skip: <SkipForward className="size-4" />,
  heart: <Heart className="size-4" />,
  moon: <Moon className="size-4" />,
  sunrise: <Sunrise className="size-4" />,
  target: <Target className="size-4" />,
  party: <PartyPopper className="size-4" />,
};

function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function Charts() {
  const { tab = "artists" } = Route.useSearch();
  const navigate = useNavigate();
  const { period, label } = usePeriod();
  const [metric, setMetric] = useState<"minutes" | "streams">("minutes");
  const [mode, setMode] = useState<Mode>("raw");
  const [q, setQ] = useState("");
  const [size, setSize] = useChartSize();
  const dq = useDebounced(q);
  const pageSize = size === "all" ? ALL_PAGE : size;
  const list = useInfiniteQuery({
    queryKey: ["top", tab, period, mode, metric, dq, size],
    queryFn: ({ pageParam }) =>
      api<{ items: Entity[]; total: number }>(`/api/top/${tab}`, {
        params: { period, mode, metric, q: dq, limit: pageSize, offset: pageParam },
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      size === "all" && pages.length * pageSize < last.total ? pages.length * pageSize : undefined,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
  });
  const { error, isFetching, hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const data = list.data ? { total: list.data.pages[0]?.total ?? 0 } : undefined;
  const items = list.data?.pages.flatMap((pg) => pg.items) ?? [];
  // "All": stream in more rows as the end of the list scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null);
  const nearEnd = useInView(sentinel, { margin: "600px 0px" });
  useEffect(() => {
    if (nearEnd && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [nearEnd, hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);
  // Superlatives wait until the chart has rendered and the section is actually reached.
  const sup = useLazyApi<AnyRow[]>("/api/superlatives", { period }, "200px 0px", !!list.data);
  const max = Math.max(1, ...items.map((i) => (metric === "streams" ? i.streams : i.minutes)));
  const showPodium = !dq && items.length >= 3;
  const weighted = mode === "weighted";
  // Rows slide to their new place when the mode flips; skipped for long lists to stay smooth.
  const animate = items.length <= 100;

  return (
    <div className="space-y-8">
      <PageTitle
        title="Charts"
        kicker={label}
        sub={`Your top ${tab}`}
        action={
          <div className="flex gap-2">
            {tab !== "genres" && (
              <ShareDialog
                filename={`rewind-top-${tab}.png`}
                trigger={
                  <button className="flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-semibold">
                    <Share2 className="size-4" /> Share
                  </button>
                }
              >
                <TopShareCard
                  title={`My top ${tab}`}
                  subtitle={label}
                  items={items.slice(0, 5)}
                  kind={tab}
                  metric={metric}
                />
              </ShareDialog>
            )}
            {tab !== "genres" && (
              <a
                href={apiUrl(`/api/export/${tab}.csv`, { period, mode, sid: sessionId() })}
                className="flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-semibold"
              >
                <Download className="size-4" /> CSV
              </a>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={tab}
          onChange={(t) => navigate({ to: "/charts", search: { tab: t } })}
          options={[
            { value: "artists", label: "Artists", icon: <Mic2 className="size-4" /> },
            { value: "tracks", label: "Tracks", icon: <Music2 className="size-4" /> },
            { value: "albums", label: "Albums", icon: <Disc3 className="size-4" /> },
            { value: "genres", label: "Genres", icon: <Tags className="size-4" /> },
          ]}
        />
        {tab !== "genres" && (
          <Segmented
            size="sm"
            value={metric}
            onChange={setMetric}
            options={[
              { value: "minutes", label: "Minutes" },
              { value: "streams", label: "Streams" },
            ]}
          />
        )}
        {tab !== "genres" && (
          <span title={WEIGHTS_NOTE}>
            <Segmented
              size="sm"
              value={mode}
              onChange={setMode}
              options={[
                { value: "raw", label: "Raw" },
                { value: "weighted", label: "Weighted" },
              ]}
            />
          </span>
        )}
        <Segmented
          size="sm"
          value={String(size)}
          onChange={(v) => setSize(v === "all" ? "all" : (Number(v) as Size))}
          options={SIZES.map((s) => ({
            value: String(s),
            label: s === "all" ? "All" : `Top ${s}`,
          }))}
        />
        <label className="ml-auto flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Filter ${tab}…`}
            className="w-40 bg-transparent outline-none placeholder:text-muted-foreground"
          />
        </label>
      </div>

      {error ? (
        <ErrorBlock error={error} />
      ) : !data ? (
        <Loading />
      ) : items.length === 0 ? (
        <Panel>
          <div className="py-10 text-center text-muted-foreground">
            {tab === "genres"
              ? "Genres appear once enrichment finishes. Check back in a minute."
              : "Nothing here for this period."}
          </div>
        </Panel>
      ) : (
        <>
          {showPodium && (
            <Podium items={items.slice(0, 3)} kind={tab} metric={metric} weighted={weighted} />
          )}
          <Panel className={cn(isFetching && "opacity-80 transition")}>
            <div className="divide-y divide-border/50">
              {items.slice(showPodium ? 3 : 0).map((it) => (
                <motion.div key={it.id} layout={animate ? "position" : false}>
                  <ChartRow item={it} kind={tab} metric={metric} max={max} weighted={weighted} />
                </motion.div>
              ))}
            </div>
            <div ref={sentinel} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>
                Showing <b className="text-foreground">{fmt(items.length)}</b> of {fmt(data.total)}{" "}
                {tab}
              </span>
              {isFetchingNextPage ? (
                <span className="text-primary">Loading more…</span>
              ) : size !== "all" && data.total > items.length ? (
                <button
                  onClick={() => setSize(SIZES[SIZES.indexOf(size) + 1] ?? "all")}
                  className="rounded-full bg-secondary px-4 py-2 font-semibold text-foreground transition hover:bg-elevated"
                >
                  Show{" "}
                  {SIZES[SIZES.indexOf(size) + 1] === "all"
                    ? "all"
                    : `top ${SIZES[SIZES.indexOf(size) + 1]}`}
                </button>
              ) : null}
            </div>
          </Panel>
        </>
      )}

      <section ref={sup.ref}>
        <h2 className="text-2xl font-black tracking-tight">Superlatives</h2>
        <p className="text-muted-foreground">The stories hidden in your history.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {sup.data?.map((card, i) => (
            <motion.div
              key={card.id}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: (i % 4) * 0.06 }}
            >
              <SuperlativeCard card={card} />
            </motion.div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Podium({
  items,
  kind,
  metric,
  weighted,
}: {
  items: Entity[];
  kind: string;
  metric: string;
  weighted: boolean;
}) {
  const order = [1, 0, 2];
  return (
    <div className="grid grid-cols-3 items-end gap-3 md:gap-6">
      {order.map((i) => {
        const it = items[i]!;
        const first = i === 0;
        return (
          <motion.div
            key={it.id}
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 * (2 - i), type: "spring" }}
            className={cn(
              "glass relative flex flex-col items-center rounded-3xl p-4 text-center md:p-6",
              first && "pb-8 md:pb-10",
            )}
          >
            <span
              className={cn(
                "absolute top-3 left-3 grid size-8 place-items-center rounded-full font-black",
                first ? "bg-brand-gradient text-primary-foreground" : "bg-secondary",
              )}
            >
              {i + 1}
            </span>
            <Cover
              src={it.image}
              name={it.name}
              round={kind === "artists" || kind === "genres"}
              className={cn("shadow-xl", first ? "size-28 md:size-40" : "size-20 md:size-28")}
            />
            <EntityLink
              kind={kind}
              id={it.id}
              className={cn(
                "mt-4 line-clamp-2 font-black md:text-lg",
                kind === "genres" && "capitalize",
              )}
            >
              {it.name}
            </EntityLink>
            {kind !== "artists" && kind !== "genres" && (
              <div className="truncate text-xs text-muted-foreground">{it.artist}</div>
            )}
            <div className="mt-1 text-xs font-semibold text-primary">
              {metric === "streams" ? `${fmt(it.streams)} plays` : duration(it.minutes)}
            </div>
            <div className="mt-1">
              {weighted ? <RawRankChange item={it} /> : <RankChange item={it} />}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

function ChartRow({
  item,
  kind,
  metric,
  max,
  weighted,
}: {
  item: Entity;
  kind: string;
  metric: string;
  max: number;
  weighted: boolean;
}) {
  const value = metric === "streams" ? item.streams : item.minutes;
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="flex w-10 flex-col items-center">
        <span className="font-mono text-sm font-bold tabular-nums">{item.rank}</span>
        {weighted ? <RawRankChange item={item} /> : <RankChange item={item} />}
      </div>
      <div className="min-w-0 flex-1">
        <EntityRow
          item={item}
          kind={kind}
          sub={
            kind === "genres"
              ? item.top_artists?.join(", ")
              : kind === "artists"
                ? `${fmt(item.track_count)} tracks · since ${date(item.first_played, { month: "short", year: "numeric", day: undefined })}`
                : undefined
          }
          right={
            <div className="hidden w-40 sm:block">
              <HBar value={value} max={max} />
              <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                <span>{item.share != null ? pct(item.share, 1) : ""}</span>
                {item.skip_rate != null && <span>{pct(item.skip_rate)} skipped</span>}
              </div>
            </div>
          }
        />
      </div>
      <div className="min-w-20 text-right text-sm tabular-nums">
        <div className="font-bold">
          {metric === "streams" ? fmt(item.streams) : duration(item.minutes)}
        </div>
        <div className="text-xs whitespace-nowrap text-muted-foreground">
          {weighted && item.picked != null
            ? `picked ${fmt(item.picked)} of ${fmt(item.raw_streams)}`
            : metric === "streams"
              ? duration(item.minutes)
              : `${fmt(item.streams)} plays`}
        </div>
      </div>
    </div>
  );
}

function SuperlativeCard({ card }: { card: AnyRow }) {
  const [i, setI] = useState(0);
  const items: AnyRow[] = card.items;
  const it = items[i]!;
  return (
    <div className="glass flex h-full flex-col rounded-3xl p-5">
      <div className="flex items-center gap-2 font-bold">
        <span className="grid size-8 place-items-center rounded-xl bg-primary/15 text-primary">
          {ICONS[card.icon]}
        </span>
        {card.title}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{card.subtitle}</p>
      <div className="mt-4 flex items-center gap-3">
        <Cover src={it.image} name={it.name} className="size-16" />
        <div className="min-w-0">
          <EntityLink
            kind="tracks"
            id={card.id === "one_track" ? null : it.k}
            className="line-clamp-2 leading-tight font-bold"
          >
            {it.name}
          </EntityLink>
          <EntityLink
            kind="artists"
            id={it.artist}
            className="block truncate text-xs text-muted-foreground"
          >
            {it.artist}
          </EntityLink>
        </div>
      </div>
      <div className="mt-4 flex items-baseline gap-2">
        <span className="text-brand-gradient text-4xl font-black tabular-nums">
          {fmt(it.value)}
        </span>
        <span className="text-xs text-muted-foreground">
          {card.value_label}
          {card.id === "skipped" && ` of ${fmt(it.plays)} plays`}
        </span>
      </div>
      {it.date && <div className="text-xs text-muted-foreground">{date(it.date)}</div>}
      <div className="mt-auto flex items-center gap-1 pt-4">
        {items.slice(0, 10).map((_, j) => (
          <button
            key={j}
            onClick={() => setI(j)}
            aria-label={`Show #${j + 1}`}
            className={cn(
              "h-1.5 flex-1 rounded-full transition",
              j === i ? "bg-primary" : "bg-muted hover:bg-muted-foreground/40",
            )}
          />
        ))}
      </div>
    </div>
  );
}
