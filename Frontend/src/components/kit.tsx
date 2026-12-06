import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  Sparkles,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { imgSrc, type AnyRow, type Entity } from "@/lib/api";
import { duration, fmt, hue } from "@/lib/format";
import { albumPreview, trackPreview, usePreview } from "@/lib/preview";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ cover art */

export function Cover({
  src,
  name,
  round,
  className,
  raw,
}: {
  src?: string | null;
  name: string;
  round?: boolean;
  className?: string;
  /** Proxy image bytes through the API (needed for PNG export). */
  raw?: boolean;
}) {
  // Tied to the src that failed, so a reused Cover given a new image tries it.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = src != null && failedSrc === src;
  const h = hue(name || "?");
  const shape = round ? "rounded-full" : "rounded-lg";
  return (
    <div
      className={cn("relative shrink-0 overflow-hidden bg-muted", shape, className ?? "size-12")}
      style={{
        background: `linear-gradient(135deg, oklch(0.62 0.16 ${h}), oklch(0.36 0.11 ${(h + 70) % 360}))`,
      }}
    >
      <span className="absolute inset-0 grid place-items-center text-[0.9em] font-black text-white/90 select-none">
        {(name || "?").replace(/^the /i, "").slice(0, 1).toUpperCase()}
      </span>
      {src && !failed && (
        // Keyed by src: reusing the <img> for a new src kept the old, already faded-in picture
        // on screen until the new one loaded, so a hover card showed the last bar's covers.
        <img
          key={src}
          src={imgSrc(src) + (raw && src.startsWith("/api/") ? "&raw=1" : "")}
          alt=""
          loading={raw ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-500"
          onLoad={(e) => e.currentTarget.classList.remove("opacity-0")}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ layout */

export function Panel({
  title,
  sub,
  action,
  info,
  children,
  className,
  bodyClass,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  info?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={cn("glass min-w-0 rounded-3xl p-6 md:p-7 2xl:p-8", className)}>
      {(title || action) && (
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              {title}
              {info && <InfoTip>{info}</InfoTip>}
            </h3>
            {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function InfoTip({ children }: { children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label="How is this calculated?"
          className="text-muted-foreground transition hover:text-foreground"
        >
          <HelpCircle className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm leading-relaxed">{children}</PopoverContent>
    </Popover>
  );
}

/** A small mono label with a green rule, set above a serif page title. */
export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 font-mono text-[11px] tracking-[0.25em] text-muted-foreground uppercase",
        className,
      )}
    >
      <span className="h-px w-8 bg-primary" />
      {children}
    </div>
  );
}

export function ChapterHeader({
  n,
  title,
  sub,
  id,
}: {
  n: string;
  title: string;
  sub?: string;
  id: string;
}) {
  return (
    <motion.div
      id={id}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      className="scroll-mt-28 pt-6"
    >
      <span className="font-mono text-xs font-bold tracking-[0.3em] text-primary">CHAPTER {n}</span>
      <h2 className="mt-1 text-3xl font-black tracking-tight md:text-4xl">{title}</h2>
      {sub && <p className="mt-1 max-w-2xl text-muted-foreground">{sub}</p>}
    </motion.div>
  );
}

export function Stat({
  label,
  value,
  sub,
  change,
  trend,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  change?: number | null;
  /** Oldest-first values for a sparkline; needs three points to say anything. */
  trend?: number[];
  className?: string;
}) {
  return (
    <div className={cn("glass rounded-3xl p-5", className)}>
      <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </div>
      <div className="mt-3 text-3xl font-black tracking-tight tabular-nums">{value}</div>
      {trend && trend.length >= 3 && <Sparkline values={trend} className="mt-3" />}
      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        {change != null && <Delta value={change} />}
        {sub}
      </div>
    </div>
  );
}

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${22 - ((v - min) / span) * 20}`)
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className={cn("h-6 w-full overflow-visible", className)}
      aria-hidden
    >
      <polyline
        points={pts}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function Delta({ value, suffix = "%" }: { value: number; suffix?: string }) {
  const up = value >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold",
        up ? "bg-primary/15 text-primary" : "bg-destructive/15 text-destructive",
      )}
    >
      {up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
      {Math.abs(value).toFixed(0)}
      {suffix}
    </span>
  );
}

export function RankChange({ item }: { item: Pick<Entity, "change" | "is_new"> }) {
  if (item.is_new)
    return <span className="text-[10px] font-black tracking-wider text-primary">NEW</span>;
  if (item.change == null) return null;
  if (item.change === 0) return <span className="text-xs text-muted-foreground">–</span>;
  return (
    <span
      className={cn(
        "flex items-center text-xs font-bold",
        item.change > 0 ? "text-primary" : "text-destructive",
      )}
    >
      {item.change > 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
      {Math.abs(item.change)}
    </span>
  );
}

/** How far weighting moved an entry: up when it ranks higher than with every play counted. */
export function RawRankChange({ item }: { item: Pick<Entity, "rank" | "raw_rank"> }) {
  if (item.rank == null || item.raw_rank == null) return null;
  return (
    <span title={`#${item.raw_rank} with every play counted`}>
      <RankChange item={{ change: item.raw_rank - item.rank }} />
    </span>
  );
}

/* ------------------------------------------------------------------ entities */

export function entityLink(
  kind: string,
  id: string,
): { to: string; params: Record<string, string> } {
  const k = kind.replace(/s$/, "");
  if (k === "artist") return { to: "/artist/$id", params: { id } };
  if (k === "album") return { to: "/album/$id", params: { id } };
  return { to: "/track/$id", params: { id } };
}

export function EntityLink({
  kind,
  id,
  children,
  className,
}: {
  kind: string;
  id?: string | null;
  children: ReactNode;
  className?: string;
}) {
  if (!id || kind === "genres") return <span className={className}>{children}</span>;
  const l = entityLink(kind, id);
  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Link to={l.to as any} params={l.params as any} className={cn("hover:underline", className)}>
      {children}
    </Link>
  );
}

/** Play/pause over a track's or album's cover. Shows on hover (always on touch screens and
 *  while playing); hidden when Deezer has no preview. */
function CoverPlay({ src, name, label }: { src: string; name: string; label: string }) {
  const { state, toggle } = usePreview(src);
  if (state === "missing") return null;
  const on = state !== "idle";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={on ? `Pause ${name}` : label}
      className={cn(
        "absolute inset-0 grid place-items-center rounded-lg bg-black/45 text-white transition-opacity",
        on
          ? "opacity-100"
          : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:bg-black/25 pointer-coarse:opacity-100",
      )}
    >
      {state === "loading" ? (
        <Loader2 className="size-4 animate-spin" />
      ) : on ? (
        <Pause className="size-4 fill-current" />
      ) : (
        <Play className="size-4 fill-current" />
      )}
    </button>
  );
}

export function EntityRow({
  item,
  kind,
  rank,
  right,
  sub,
  compact,
}: {
  item: AnyRow;
  kind: string;
  rank?: number;
  right?: ReactNode;
  sub?: ReactNode;
  compact?: boolean;
}) {
  const id =
    item.id ?? item.k ?? (kind.startsWith("artist") ? (item.artist ?? item.name) : undefined);
  return (
    <div className="group flex items-center gap-3 rounded-2xl p-2 transition hover:bg-foreground/5">
      {rank != null && (
        <span className="w-6 text-right font-mono text-sm font-bold text-muted-foreground tabular-nums">
          {rank}
        </span>
      )}
      <div className="relative shrink-0">
        <Cover
          src={item.image}
          name={item.name ?? item.track ?? "?"}
          round={kind.startsWith("artist")}
          className={compact ? "size-10" : "size-12"}
        />
        {kind.startsWith("track") && item.track_id && (
          <CoverPlay
            src={trackPreview(item.track_id)}
            name={item.name ?? item.track ?? "song"}
            label={`Play a preview of ${item.name ?? item.track ?? "song"}`}
          />
        )}
        {kind.startsWith("album") && item.artist && item.name && (
          <CoverPlay
            src={albumPreview(item.artist, item.name)}
            name={item.name}
            label={`Play the top song from ${item.name}`}
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <EntityLink kind={kind} id={id} className="block truncate font-semibold">
          {item.name ?? item.track}
        </EntityLink>
        <div className="truncate text-xs text-muted-foreground">
          {sub ??
            (!kind.startsWith("artist") && item.artist ? (
              <EntityLink kind="artists" id={item.artist}>
                {item.artist}
              </EntityLink>
            ) : null)}
        </div>
      </div>
      {right}
    </div>
  );
}

export function MinutesBadge({ minutes, streams }: { minutes?: number; streams?: number }) {
  return (
    <div className="text-right text-xs tabular-nums">
      {minutes != null && <div className="font-bold">{duration(minutes)}</div>}
      {streams != null && <div className="text-muted-foreground">{fmt(streams)} plays</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ meters */

export function Spectrum({
  left,
  right,
  value,
  label,
}: {
  left: string;
  right: string;
  value: number | null | undefined;
  label?: string;
}) {
  return (
    <div>
      <div className="mb-2 flex justify-between text-xs font-semibold text-muted-foreground">
        <span>{left}</span>
        {label && <span className="text-foreground">{label}</span>}
        <span>{right}</span>
      </div>
      <div className="relative h-2.5 rounded-full bg-muted">
        {value != null && (
          <motion.div
            initial={{ left: "50%", opacity: 0 }}
            whileInView={{ left: `${Math.max(2, Math.min(98, value))}%`, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ type: "spring", stiffness: 60, damping: 14 }}
            className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-background bg-primary shadow-glow"
          />
        )}
      </div>
    </div>
  );
}

export function SplitBar({
  a,
  b,
  aLabel,
  bLabel,
}: {
  a: number | null | undefined;
  b?: number | null;
  aLabel: string;
  bLabel: string;
}) {
  const av = a ?? 0;
  const bv = b ?? 1 - av;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        <motion.div
          initial={{ width: 0 }}
          whileInView={{ width: `${av * 100}%` }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: "easeOut" }}
          className="bg-brand-gradient"
        />
        <div className="flex-1 bg-chart-context/60" style={{ maxWidth: `${bv * 100}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-xs">
        <span>
          <b className="text-primary">{(av * 100).toFixed(0)}%</b> {aLabel}
        </span>
        <span>
          <b>{(bv * 100).toFixed(0)}%</b> {bLabel}
        </span>
      </div>
    </div>
  );
}

export function BigWord({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <div className="text-brand-gradient text-4xl font-black tracking-tight md:text-5xl">
        {children ?? "—"}
      </div>
      {sub && <div className="mt-1 text-sm text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function HBar({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <motion.div
        initial={{ width: 0 }}
        whileInView={{ width: `${max ? (value / max) * 100 : 0}%` }}
        viewport={{ once: true }}
        transition={{ duration: 0.8, ease: "easeOut" }}
        className={cn("h-full rounded-full bg-brand-gradient", className)}
      />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; icon?: ReactNode }[];
  size?: "sm" | "md";
}) {
  return (
    <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full bg-secondary p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative flex shrink-0 items-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition",
            size === "sm" ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-sm",
            value === o.value
              ? "text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {value === o.value && (
            <motion.span
              layoutId={`seg-${options.map((x) => x.value).join("")}`}
              className="absolute inset-0 rounded-full bg-primary"
              transition={{ type: "spring", stiffness: 400, damping: 32 }}
            />
          )}
          <span className="relative flex items-center gap-1.5">
            {o.icon}
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ states */

export function Loading({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={cn("grid min-h-40 place-items-center text-muted-foreground", className)}>
      <div className="flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin text-primary" /> {label ?? "Crunching…"}
      </div>
    </div>
  );
}

export function SkeletonGrid({ n = 4, className }: { n?: number; className?: string }) {
  return (
    <div className={cn("grid gap-4 md:grid-cols-2 xl:grid-cols-4", className)}>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="glass h-36 animate-pulse rounded-3xl" />
      ))}
    </div>
  );
}

export function ErrorBlock({ error, className }: { error: unknown; className?: string }) {
  return (
    <div className={cn("glass flex items-center gap-3 rounded-3xl p-5 text-sm", className)}>
      <TriangleAlert className="size-5 shrink-0 text-destructive" />
      <span>{error instanceof Error ? error.message : "Something went wrong."}</span>
    </div>
  );
}

export function Empty({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid min-h-24 place-items-center text-center text-sm text-muted-foreground",
        className,
      )}
    >
      {children ?? "Not enough data for this period."}
    </div>
  );
}

export function NeedsMeta({
  coverage,
  children,
}: {
  coverage?: number | null;
  children: ReactNode;
}) {
  if (coverage != null && coverage > 0.02) return <>{children}</>;
  return (
    <Empty className="min-h-40">
      <div className="max-w-sm">
        <Sparkles className="mx-auto mb-2 size-5 text-primary" />
        Audio features & genres are still being fetched for your library. This section fills in
        automatically.
      </div>
    </Empty>
  );
}

export function NoDataCta() {
  return (
    <div className="mx-auto max-w-lg py-24 text-center">
      <div className="mx-auto grid size-16 place-items-center rounded-full bg-brand-gradient text-primary-foreground shadow-glow">
        <Upload className="size-7" />
      </div>
      <h2 className="mt-6 text-2xl font-black">No listening data yet</h2>
      <p className="mt-2 text-muted-foreground">
        Upload your Spotify Extended Streaming History to see your charts, rank races and more.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link
          to="/upload"
          className="rounded-full bg-primary px-6 py-3 font-bold text-primary-foreground shadow-glow"
        >
          Upload data
        </Link>
      </div>
    </div>
  );
}
