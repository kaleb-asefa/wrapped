export const fmt = (n: number | null | undefined, digits = 0) =>
  n == null || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export const compact = (n: number | null | undefined) =>
  n == null
    ? "—"
    : Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export const pct = (v: number | null | undefined, digits = 0) =>
  v == null || Number.isNaN(v) ? "—" : `${(v * 100).toFixed(digits)}%`;

export function duration(minutes: number | null | undefined, style: "short" | "long" = "short") {
  if (minutes == null) return "—";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = minutes / 60;
  if (h < 48 || style === "short") return `${fmt(h, h < 10 ? 1 : 0)} h`;
  return `${fmt(h / 24, 1)} days`;
}

export const hours = (minutes: number | null | undefined) =>
  minutes == null ? "—" : fmt(minutes / 60, minutes < 600 ? 1 : 0);

const parse = (d: string | Date) =>
  typeof d === "string" ? new Date(d.length === 10 ? d + "T00:00:00" : d) : d;

export function date(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!d) return "—";
  return parse(d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...opts,
  });
}

export function dateTime(d: string | null | undefined) {
  if (!d) return "—";
  return parse(d).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function monthLabel(m: string, long = false) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y!, (mo ?? 1) - 1, 1).toLocaleDateString("en-US", {
    month: long ? "long" : "short",
    year: long ? "numeric" : "2-digit",
  });
}

export const hourLabel = (h: number | null | undefined) =>
  h == null ? "—" : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

export const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DOW_LONG = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export function relativeChange(v: number | null | undefined) {
  if (v == null) return null;
  return `${v > 0 ? "+" : ""}${v.toFixed(0)}%`;
}

export function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function flag(code: string) {
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
}

export const hue = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
