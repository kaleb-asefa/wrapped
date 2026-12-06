import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api, type Mode, type SessionInfo } from "./api";

/* ------------------------------------------------------------------ session status */

export function useSession() {
  const query = useQuery({
    queryKey: ["session"],
    queryFn: () => api<SessionInfo>("/api/session"),
    staleTime: 10_000,
    // Poll while enrichment runs so Sound / Taste chapters fill in on their own.
    refetchInterval: (q) => (q.state.data?.enrichment.state === "running" ? 4000 : false),
  });
  const qc = useQueryClient();
  const prevState = query.data?.enrichment.state;
  const [lastState, setLastState] = useState(prevState);
  useEffect(() => {
    if (lastState === "running" && prevState === "done") {
      // Metadata just landed: refresh every analytics query.
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "session" });
    }
    setLastState(prevState);
  }, [prevState, lastState, qc]);
  return query;
}

/* ------------------------------------------------------------------ period */

export interface PeriodOption {
  key: string;
  label: string;
  group: string;
}

const STORAGE = "wrappedlab_period";
const MODE_STORAGE = "wrappedlab_mode";

interface PeriodCtx {
  period: string;
  setPeriod: (p: string) => void;
  options: PeriodOption[];
  label: string;
  mode: Mode;
  setMode: (m: Mode) => void;
}

const Ctx = createContext<PeriodCtx | null>(null);

export function PeriodProvider({ children }: { children: ReactNode }) {
  const { data } = useSession();
  const [period, setPeriodState] = useState("all");
  const [mode, setModeState] = useState<Mode>("raw");
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE);
    if (saved) setPeriodState(saved);
    if (localStorage.getItem(MODE_STORAGE) === "weighted") setModeState("weighted");
  }, []);
  const setPeriod = useCallback((p: string) => {
    setPeriodState(p);
    localStorage.setItem(STORAGE, p);
  }, []);
  const setMode = useCallback((m: Mode) => {
    setModeState(m);
    localStorage.setItem(MODE_STORAGE, m);
  }, []);
  const options = useMemo<PeriodOption[]>(() => {
    const o: PeriodOption[] = [
      { key: "all", label: "All time", group: "Range" },
      { key: "last30", label: "Last 30 days", group: "Range" },
      { key: "last90", label: "Last 90 days", group: "Range" },
      { key: "last180", label: "Last 6 months", group: "Range" },
      { key: "last365", label: "Last 12 months", group: "Range" },
    ];
    for (const y of data?.years ?? []) o.push({ key: String(y), label: String(y), group: "Year" });
    return o;
  }, [data?.years]);
  const label =
    options.find((o) => o.key === period)?.label ??
    (period.includes("_") ? period.replace("_", " → ") : period);
  return (
    <Ctx.Provider value={{ period, setPeriod, options, label, mode, setMode }}>
      {children}
    </Ctx.Provider>
  );
}

export function usePeriod() {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePeriod outside PeriodProvider");
  return c;
}
