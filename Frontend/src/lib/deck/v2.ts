/**
 * rewind-v2's own intro and yearly recap cards, kept in v2's dark-and-green look (the user
 * prefers these two that way; every other card uses the old story's look, see cards.ts).
 * Copied from v2's share deck renderers; only the site's address beside the logo is new.
 */
import { shareMark } from "@/lib/site";

import { LANDSCAPE, PORTRAIT } from "./size";
import type { DeckData, DeckItem, Recap } from "./types";

const PALETTE = {
  green: "#1ed760",
  white: "#ffffff",
  gray: "rgba(255,255,255,0.5)",
  dark: "#0e0e0e",
  heat: [
    "#1f1f1f",
    "rgba(30,215,96,0.22)",
    "rgba(30,215,96,0.45)",
    "rgba(30,215,96,0.68)",
    "#1ed760",
  ],
} as const;
const { green: GREEN, white: WHITE, gray: GRAY, dark: DARK, heat: HEAT } = PALETTE;
const FONT = "'Plus Jakarta Sans', system-ui, sans-serif";
const P = 84; // portrait padding
const LP = 72; // landscape padding
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const fmtInt = (n: number | null | undefined) => Math.round(n ?? 0).toLocaleString("en-US");
const initial = (name: string | null | undefined) =>
  (
    String(name ?? "?")
      .trim()
      .charAt(0) || "?"
  ).toUpperCase();
const daysInYear = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);

/** Drawing helpers bound to one context and card size. */
function painter(ctx: CanvasRenderingContext2D, CW: number, CH: number) {
  const ls = (px: number) => {
    if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${px}px`;
  };
  const ellipsize = (text: string | null | undefined, maxW: number) => {
    let t = String(text ?? "");
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    return `${t}…`;
  };
  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  const glow = (x: number, y: number, r: number, alpha: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(30,215,96,${alpha})`);
    g.addColorStop(1, "rgba(30,215,96,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CW, CH);
  };
  const background = () => {
    ctx.fillStyle = DARK;
    ctx.fillRect(0, 0, CW, CH);
    const r = Math.min(CW, CH);
    glow(CW * 0.92, CH * 0.06, r * 0.8, 0.22);
    glow(CW * 0.06, CH * 0.97, r * 0.85, 0.12);
  };
  const wordmark = (y: number, x = P) => {
    ctx.fillStyle = GREEN;
    ctx.beginPath();
    ctx.moveTo(x, y - 30);
    ctx.lineTo(x, y - 2);
    ctx.lineTo(x + 26, y - 16);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = "left";
    ls(0);
    ctx.font = `800 42px ${FONT}`;
    ctx.fillStyle = WHITE;
    ctx.fillText("Rewind", x + 42, y);
    const after = x + 42 + ctx.measureText("Rewind").width + 22;
    ctx.font = `600 26px ${FONT}`;
    ctx.fillStyle = GRAY;
    ctx.fillText(shareMark(), after, y);
  };
  const cover = (
    img: HTMLImageElement | null | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fallback: string,
  ) => {
    ctx.save();
    roundRect(x, y, w, h, radius);
    ctx.clip();
    if (img) {
      const s = Math.max(w / img.width, h / img.height);
      ctx.drawImage(
        img,
        x + (w - img.width * s) / 2,
        y + (h - img.height * s) / 2,
        img.width * s,
        img.height * s,
      );
    } else {
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "#1c3b28");
      g.addColorStop(1, "#0f2a1a");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "rgba(30,215,96,0.85)";
      ctx.font = `800 ${Math.round(h * 0.42)}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fallback, x + w / 2, y + h / 2);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  };
  const fitFont = (text: string, maxW: number, start: number, min: number, weight: string) => {
    let px = start;
    ctx.font = `${weight} ${px}px ${FONT}`;
    while (px > min && ctx.measureText(text).width > maxW) {
      px -= 4;
      ctx.font = `${weight} ${px}px ${FONT}`;
    }
    return px;
  };
  const headline = (text: string, y: number) => {
    ctx.textAlign = "left";
    ctx.fillStyle = WHITE;
    fitFont(text, CW - P * 2, 100, 64, "800");
    ctx.fillText(text, P, y);
  };
  const emptyNote = (y: number) => {
    ctx.textAlign = "left";
    ctx.fillStyle = GRAY;
    ctx.font = `500 40px ${FONT}`;
    ctx.fillText("No data yet — upload your history.", P, y);
  };
  return { ls, ellipsize, roundRect, background, wordmark, cover, fitFont, headline, emptyNote };
}

const minutesLabel = (it: DeckItem | undefined, long: boolean) =>
  it?.minutes == null ? "" : `${fmtInt(it.minutes)}${long ? " minutes" : " min"}`;

export function cardIntro(ctx: CanvasRenderingContext2D, d: DeckData) {
  const { w: W, h: H } = PORTRAIT;
  const p = painter(ctx, W, H);
  p.background();
  p.wordmark(P + 46);
  const pics = (d.artists.length ? d.artists : d.albums).slice(0, 4);
  const cell = 380;
  const gap = 28;
  const gridX = (W - (cell * 2 + gap)) / 2;
  const gridY = 520;
  pics.forEach((it, i) =>
    p.cover(
      it.img,
      gridX + (i % 2) * (cell + gap),
      gridY + Math.floor(i / 2) * (cell + gap),
      cell,
      cell,
      28,
      initial(it.name),
    ),
  );
  let y = gridY + cell * 2 + gap + 156;
  ctx.textAlign = "center";
  ctx.font = `800 130px ${FONT}`;
  ctx.fillStyle = WHITE;
  ctx.fillText("Your Rewind", W / 2, y);
  y += 84;
  p.ls(6);
  ctx.font = `700 32px ${FONT}`;
  ctx.fillStyle = GRAY;
  ctx.fillText(d.subtitle, W / 2, y);
  p.ls(0);
  ctx.textAlign = "left";
}

interface Tile {
  label: string;
  value: string;
  sub?: string;
  img?: HTMLImageElement | null;
  withImg?: boolean;
  circle?: boolean;
  accent?: boolean;
}

export function cardRecap(ctx: CanvasRenderingContext2D, r: Recap) {
  const { w: W, h: H } = LANDSCAPE;
  const p = painter(ctx, W, H);
  const heat = r.heat;
  p.background();
  p.wordmark(LP + 46, LP);
  ctx.textAlign = "right";
  ctx.font = `800 62px ${FONT}`;
  ctx.fillStyle = GREEN;
  ctx.fillText(String(r.year), W - LP, LP + 50);
  ctx.textAlign = "left";
  const gap = 24;
  const tw = (W - LP * 2 - gap * 3) / 4;
  const th = 214;

  const tile = (x: number, y: number, t: Tile) => {
    p.roundRect(x, y, tw, th, 24);
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = "left";
    p.ls(3);
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = GRAY;
    ctx.fillText(p.ellipsize(t.label, tw - 60), x + 30, y + 52);
    p.ls(0);
    let tx = x + 30;
    if (t.withImg) {
      const s = 76;
      p.cover(t.img, x + 30, y + 84, s, s, t.circle ? s / 2 : 14, initial(t.value));
      tx += s + 20;
    }
    const maxW = tw - (tx - x) - 30;
    ctx.fillStyle = WHITE;
    p.fitFont(t.value, maxW, 46, 28, "800");
    ctx.fillText(p.ellipsize(t.value, maxW), tx, y + 136);
    if (t.sub) {
      ctx.fillStyle = t.accent ? GREEN : GRAY;
      ctx.font = `500 26px ${FONT}`;
      ctx.fillText(p.ellipsize(t.sub, maxW), tx, y + 176);
    }
  };
  const streams = (it: DeckItem | null) =>
    it?.streams != null ? `${fmtInt(it.streams)} streams` : "";
  [
    {
      label: "TOP ARTIST",
      value: r.artist?.name ?? "—",
      sub: streams(r.artist),
      img: r.artist?.img,
      withImg: true,
      circle: true,
    },
    {
      label: "TOP SONG",
      value: r.track?.name ?? "—",
      sub: r.track?.artist ?? "",
      img: r.track?.img,
      withImg: true,
    },
    {
      label: "TOP ALBUM",
      value: r.album?.name ?? "—",
      sub: r.album?.artist ?? "",
      img: r.album?.img,
      withImg: true,
    },
    // This API's top genre carries minutes, not streams.
    {
      label: "TOP GENRE",
      value: r.genre?.name ?? "—",
      sub: streams(r.genre) || minutesLabel(r.genre ?? undefined, true),
    },
  ].forEach((t, i) => tile(LP + i * (tw + gap), 170, t));

  // Activity heatmap
  const gridY = 480;
  const gx = LP + 54;
  const offset = new Date(Date.UTC(r.year, 0, 1)).getUTCDay();
  const total = offset + daysInYear(r.year);
  const step = (W - LP * 2 - 54) / Math.ceil(total / 7);
  const cell = step - 5;
  const level = new Map(heat.days.map((d) => [d.date, d.level]));
  ctx.textAlign = "left";
  p.ls(2);
  ctx.font = `600 22px ${FONT}`;
  ctx.fillStyle = GRAY;
  for (let m = 0; m < 12; m++) {
    const day = offset + Math.round((Date.UTC(r.year, m, 1) - Date.UTC(r.year, 0, 1)) / 86400000);
    ctx.fillText(MONTHS[m]!, gx + Math.floor(day / 7) * step, gridY - 16);
  }
  p.ls(0);
  ctx.textAlign = "right";
  ctx.font = `500 20px ${FONT}`;
  ["", "Mon", "", "Wed", "", "Fri", ""].forEach(
    (lab, row) => lab && ctx.fillText(lab, gx - 16, gridY + row * step + cell * 0.8),
  );
  ctx.textAlign = "left";
  for (let i = offset; i < total; i++) {
    const day = new Date(Date.UTC(r.year, 0, 1 + i - offset)).toISOString().slice(0, 10);
    p.roundRect(gx + Math.floor(i / 7) * step, gridY + (i % 7) * step, cell, cell, 4);
    ctx.fillStyle = HEAT[level.get(day) ?? 0] ?? HEAT[0];
    ctx.fill();
  }
  // Legend
  const ly = gridY + 7 * step + 34;
  ctx.font = `500 20px ${FONT}`;
  let lx = W - LP - 212;
  ctx.fillStyle = GRAY;
  ctx.fillText("Less", lx, ly);
  lx += 46;
  HEAT.forEach((c) => {
    p.roundRect(lx, ly - 14, 16, 16, 4);
    ctx.fillStyle = c;
    ctx.fill();
    lx += 22;
  });
  ctx.fillStyle = GRAY;
  ctx.fillText("More", lx + 8, ly);

  const loyal = r.loyal;
  [
    {
      label: "MINUTES",
      value: fmtInt(heat.total_minutes),
      sub: `${fmtInt(heat.total_minutes / 60)} hours`,
      accent: true,
    },
    { label: "STREAMS", value: fmtInt(heat.total_streams), sub: "songs played" },
    { label: "ACTIVE DAYS", value: fmtInt(heat.active_days), sub: `of ${daysInYear(r.year)}` },
    {
      label:
        loyal?.plays != null ? `NEVER SKIPPED · ${fmtInt(loyal.plays)} plays` : "NEVER SKIPPED",
      value: loyal?.name ?? "—",
      sub: loyal?.artist ?? "",
      img: loyal?.img,
      withImg: true,
    },
  ].forEach((t, i) => tile(LP + i * (tw + gap), 768, t));
}
