import type { PlayedEntity, PlayedTaste, RawWeighted } from "@/lib/api";
import { fmt, hourLabel } from "@/lib/format";

/** What a taste card says: the one change that matters, or that nothing did. */
export interface Verdict {
  same: boolean;
  line: string;
}

export const SAME = "Same either way.";

// Below these, the two sides read the same on screen, so the card says so instead of
// pointing at noise.
const FEATURE_POINTS = 2; // 0–100 scale
const TEMPO_BPM = 2;
const SHARE_POINTS = 2; // percentage points of listening
const MOVED_SHARE = 0.05; // share of listening that changes bucket (hours, decades)
const YEARS = 1;

export const FEATURE_LABEL: Record<PlayedTaste["sound"][number]["key"], string> = {
  energy: "Energy",
  valence: "Happiness",
  danceability: "Danceability",
  acousticness: "Acoustic",
  tempo: "Tempo",
};

const known = <T extends RawWeighted>(v: T): v is T & { raw: number; weighted: number } =>
  v.raw != null && v.weighted != null;

/** Half the summed difference between two distributions: the share of listening that moves. */
export function moved(rows: RawWeighted[]) {
  return rows.reduce((s, r) => s + Math.abs((r.weighted ?? 0) - (r.raw ?? 0)), 0) / 2;
}

const points = (share: number) => Math.round(share * 100);
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export function soundVerdict(sound: PlayedTaste["sound"]): Verdict | null {
  const rows = sound.filter(known);
  if (!rows.length) return null;
  // Tempo in BPM next to 0–1 features: compare each by how far it is past its own threshold.
  const score = (r: (typeof rows)[number]) =>
    r.key === "tempo"
      ? Math.abs(r.weighted - r.raw) / TEMPO_BPM
      : (Math.abs(r.weighted - r.raw) * 100) / FEATURE_POINTS;
  const top = rows.reduce((a, b) => (score(b) > score(a) ? b : a));
  if (score(top) < 1) return { same: true, line: SAME };
  const show = (v: number) => (top.key === "tempo" ? `${fmt(v)} BPM` : fmt(v * 100));
  return {
    same: false,
    line: `${FEATURE_LABEL[top.key]} ${show(top.raw)} → ${show(top.weighted)}`,
  };
}

export function mainstreamVerdict(m: RawWeighted): Verdict | null {
  if (!known(m)) return null;
  if (Math.abs(m.weighted - m.raw) < FEATURE_POINTS) return { same: true, line: SAME };
  return { same: false, line: `Popularity ${fmt(m.raw)} → ${fmt(m.weighted)} out of 100` };
}

export function eraVerdict(era: PlayedTaste["era"]): Verdict | null {
  const y = era.year;
  if (!known(y) || !era.decades.length) return null;
  if (Math.abs(y.weighted - y.raw) < YEARS && moved(era.decades) < MOVED_SHARE)
    return { same: true, line: SAME };
  return {
    same: false,
    line: `Average release year ${Math.round(y.raw)} → ${Math.round(y.weighted)}`,
  };
}

export function genresVerdict(genres: PlayedTaste["genres"]): Verdict | null {
  const rows = genres.filter(known);
  if (!rows.length) return null;
  // Ties keep the server's order (biggest genres first), so the line is stable.
  const top = rows.reduce((a, b) =>
    Math.abs(b.weighted - b.raw) > Math.abs(a.weighted - a.raw) ? b : a,
  );
  const delta = points(top.weighted - top.raw);
  if (Math.abs(delta) < SHARE_POINTS) return { same: true, line: SAME };
  return { same: false, line: `${top.name} ${signed(delta)} points when weighted` };
}

export function hoursVerdict(hours: PlayedTaste["hours"]): Verdict | null {
  if (!hours.length) return null;
  const share = moved(hours);
  if (share < MOVED_SHARE) return { same: true, line: SAME };
  const peak = (k: "raw" | "weighted") => hours.reduce((a, b) => (b[k] > a[k] ? b : a)).hour;
  const [r, w] = [peak("raw"), peak("weighted")];
  return {
    same: false,
    line:
      r === w
        ? `${points(share)}% of your listening moves to another hour`
        : `Peak hour ${hourLabel(r)} → ${hourLabel(w)}`,
  };
}

/** No real difference anywhere: at most 2 of the raw top 10 leave it, and every card with data
 *  reads the same. Only then does the page end on its closing line. */
export function nothingMoved(slope: PlayedEntity[], verdicts: (Verdict | null)[]) {
  const left = slope.filter((e) => e.raw_rank <= 10 && e.weighted_rank > 10).length;
  return left <= 2 && verdicts.every((v) => v == null || v.same);
}

export const CLOSING_LINE = "Shuffle or not, you'd have ended up here.";

export interface TasteVerdicts {
  genres: Verdict | null;
  sound: Verdict | null;
  era: Verdict | null;
  mainstream: Verdict | null;
  hours: Verdict | null;
}

export function tasteVerdicts(t: PlayedTaste): TasteVerdicts {
  return {
    genres: genresVerdict(t.genres),
    sound: soundVerdict(t.sound),
    era: eraVerdict(t.era),
    mainstream: mainstreamVerdict(t.mainstream),
    hours: hoursVerdict(t.hours),
  };
}
