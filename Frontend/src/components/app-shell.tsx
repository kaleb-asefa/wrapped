import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  GitCompareArrows,
  LayoutDashboard,
  Menu,
  Search,
  Sparkles,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Cover, Kicker, Loading, NoDataCta, Segmented } from "@/components/kit";
import { Logo, ThemeToggle } from "@/components/theme-toggle";
import { useScrolled } from "@/hooks/use-scrolled";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, type AnyRow } from "@/lib/api";
import { stop } from "@/lib/preview";
import { usePeriod, useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/explore", label: "Explore", icon: Compass },
  { to: "/charts", label: "Charts", icon: BarChart3 },
  { to: "/wrapped", label: "Wrapped", icon: Sparkles },
  { to: "/compare", label: "Compare", icon: GitCompareArrows },
  { to: "/fans", label: "Fans", icon: Trophy },
] as const;

export function PeriodPicker() {
  const { period, setPeriod, options, label } = usePeriod();
  const groups = [...new Set(options.map((o) => o.group))];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap transition hover:bg-elevated">
        <CalendarDays className="size-4 text-primary" />
        {label}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-52 overflow-y-auto">
        {groups.map((g, i) => (
          <div key={g}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="text-xs text-muted-foreground">{g}</DropdownMenuLabel>
            {options
              .filter((o) => o.group === g)
              .map((o) => (
                <DropdownMenuItem
                  key={o.key}
                  onClick={() => setPeriod(o.key)}
                  className="justify-between"
                >
                  {o.label}
                  {period === o.key && <Check className="size-4 text-primary" />}
                </DropdownMenuItem>
              ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const WEIGHTS_NOTE =
  "Weighted: a play you started counts 1, the next song in your album or playlist ½, a shuffle pick ¼, a skip 0.";

export function ModeToggle() {
  const { mode, setMode } = usePeriod();
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Fan boards rank you against other listeners' raw plays, so weighting can't apply there.
  const off = path.startsWith("/fans");
  return (
    <fieldset
      disabled={off}
      title={off ? "Fans compares raw plays" : WEIGHTS_NOTE}
      className={cn("shrink-0", off && "opacity-50")}
    >
      <Segmented
        size="sm"
        value={off ? "raw" : mode}
        onChange={setMode}
        options={[
          { value: "raw", label: "Raw" },
          { value: "weighted", label: "Weighted" },
        ]}
      />
    </fieldset>
  );
}

function EnrichmentPill() {
  const { data } = useSession();
  const e = data?.enrichment;
  if (!e || e.state !== "running") return null;
  const p = e.total ? Math.round((e.done / e.total) * 100) : 0;
  return (
    <div
      title={`Fetching ${e.stage ?? "metadata"} — genres, moods & covers fill in as this completes`}
      className="hidden items-center gap-2 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-accent-foreground xl:flex"
    >
      <Sparkles className="size-3.5 animate-pulse" />
      Enriching {p}%
    </div>
  );
}

function SearchPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        (e.key === "k" && (e.metaKey || e.ctrlKey)) ||
        (e.key === "/" && !(e.target instanceof HTMLInputElement))
      ) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);
  const { data } = useQuery({
    queryKey: ["search", q],
    queryFn: () => api<Record<string, AnyRow[]>>("/api/search", { params: { q } }),
    enabled: q.trim().length > 1,
    staleTime: 60_000,
  });
  const go = (kind: string, id: string) => {
    setOpen(false);
    const to = kind === "artists" ? "/artist/$id" : kind === "albums" ? "/album/$id" : "/track/$id";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    navigate({ to: to as any, params: { id } as any });
  };
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-full bg-secondary px-3 py-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <Search className="size-4" />
        <span className="hidden whitespace-nowrap 2xl:inline">Search your library</span>
        <kbd className="hidden rounded bg-background/60 px-1.5 font-mono text-[10px] 2xl:inline">
          ⌘K
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput
          placeholder="Search artists, tracks, albums…"
          value={q}
          onValueChange={setQ}
        />
        <CommandList>
          <CommandEmpty>
            {q.length > 1 ? "Nothing in your history matches." : "Type to search."}
          </CommandEmpty>
          {(["artists", "tracks", "albums"] as const).map((kind) =>
            data?.[kind]?.length ? (
              <CommandGroup key={kind} heading={kind[0]!.toUpperCase() + kind.slice(1)}>
                {data[kind]!.map((r) => (
                  <CommandItem
                    key={kind + r.id}
                    value={`${kind}-${r.id}-${r.name}`}
                    onSelect={() => go(kind, r.id)}
                  >
                    <Cover
                      src={r.image}
                      name={r.name}
                      round={kind === "artists"}
                      className="size-8"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.name}</div>
                      {kind !== "artists" && (
                        <div className="truncate text-xs text-muted-foreground">{r.artist}</div>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null,
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}

export function AppShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const scrolled = useScrolled();
  const { data: session, isLoading, error } = useSession();
  // A song preview belongs to the page that started it.
  useEffect(() => () => stop(), [path]);
  return (
    <div className="relative isolate min-h-screen bg-app">
      <header
        className={cn(
          "sticky top-0 z-40 transition-[background-color,box-shadow,backdrop-filter] duration-300",
          scrolled || mobile ? "bg-background/80 shadow-sm backdrop-blur-lg" : "bg-transparent",
        )}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 md:px-6">
          <Link to="/" className="shrink-0">
            <Logo />
          </Link>
          <nav className="hidden flex-1 items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                title={n.label}
                className={cn(
                  "flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
                  path.startsWith(n.to)
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-primary",
                )}
              >
                <n.icon className="size-4" />
                <span className="hidden xl:inline">{n.label}</span>
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <EnrichmentPill />
            <SearchPalette />
            <div className="hidden items-center gap-2 sm:flex">
              <ModeToggle />
              <PeriodPicker />
            </div>
            <Link
              to="/upload"
              title="Upload data"
              className="grid size-10 place-items-center rounded-full bg-secondary transition hover:scale-105"
            >
              <Upload className="size-4" />
            </Link>
            <ThemeToggle />
            <button
              className="grid size-10 place-items-center rounded-full bg-secondary lg:hidden"
              onClick={() => setMobile((m) => !m)}
            >
              {mobile ? <X className="size-4" /> : <Menu className="size-4" />}
            </button>
          </div>
        </div>
        {mobile && (
          <div className="border-t border-border/60 px-4 py-3 lg:hidden">
            <div className="mb-3 flex items-center gap-2 sm:hidden">
              <ModeToggle />
              <PeriodPicker />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {NAV.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  onClick={() => setMobile(false)}
                  className="flex items-center gap-2 rounded-2xl bg-secondary px-3 py-2.5 text-sm font-semibold"
                >
                  <n.icon className="size-4 text-primary" />
                  {n.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </header>
      <main
        className={cn(
          "mx-auto px-4 pt-6 pb-24 md:px-6",
          wide ? "max-w-[1920px] xl:px-8" : "max-w-7xl",
        )}
      >
        {isLoading ? (
          <Loading className="min-h-[60vh]" label="Connecting…" />
        ) : error ? (
          <div className="mx-auto max-w-lg py-24 text-center">
            <h2 className="text-2xl font-black">Backend unreachable</h2>
            <p className="mt-2 text-muted-foreground">{(error as Error).message}</p>
            <code className="mt-4 inline-block rounded-xl bg-secondary px-3 py-2 text-xs">
              cd Backend && uv run uvicorn app.main:app --port 8000
            </code>
          </div>
        ) : !session?.loaded ? (
          <NoDataCta />
        ) : (
          children
        )}
      </main>
      <footer className="border-t border-border bg-card/40 py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground md:flex-row md:px-6">
          <div className="flex flex-col gap-1 text-center md:text-left">
            <span className="text-xs font-bold tracking-widest uppercase">Rewind Analytics</span>
            <span>Your data stays on this server</span>
          </div>
          <span className="text-center">Metadata from ReccoBeats, Deezer & MusicBrainz</span>
        </div>
      </footer>
    </div>
  );
}

export function PageTitle({
  title,
  kicker,
  sub,
  action,
}: {
  title: ReactNode;
  kicker?: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
}) {
  return (
    // No photo here: data pages keep one focal point, the data. The photo belongs to the
    // landing page, upload and the Wrapped story.
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4 pt-4 md:pt-8">
      <div>
        {kicker && <Kicker className="mb-3">{kicker}</Kicker>}
        <h1 className="font-display text-5xl leading-[0.95] tracking-tight md:text-6xl">
          {title}
          <span className="text-primary">.</span>
        </h1>
        {sub && <p className="mt-3 text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>
  );
}
