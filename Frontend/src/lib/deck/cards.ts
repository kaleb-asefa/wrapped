/**
 * Canvas renderers for the Wrapped share deck.
 *
 * The deck (cards, recaps, story controls) comes from rewind-v2; the look is the old Wrapped
 * story's: one soft diagonal gradient per card, the serif "Rewind." logo, small letter-spaced
 * kickers in white/70, white type for names and white/70–80 for the rest, and "made with
 * rewind" at the foot. Portrait cards are laid out in the old story's CSS units (432×768,
 * Tailwind sizes) and scaled 2.5× onto the 1080×1920 canvas.
 */
import { date, duration, fmt, hue } from "@/lib/format";

import type { Card, DeckData, DeckItem, Recap } from "./types";

export const PORTRAIT = { w: 1080, h: 1920 };
export const LANDSCAPE = { w: 1920, h: 1080 };

/** Old story frame in CSS px; canvas units are 2.5× these. */
const CSS = { w: 432, h: 768, scale: 2.5 };
const PAD = 28; // px-7
const CONTENT_W = CSS.w - PAD * 2;

const SANS = "'Plus Jakarta Sans', system-ui, sans-serif";
const SERIF = "'Instrument Serif', Georgia, serif";
const white = (a = 1) => `rgba(255,255,255,${a})`;

/** The old story's six backgrounds (oklch, "to bottom right"), as sRGB stops with the OKLab
 *  midpoint, since canvas gradients blend in sRGB. */
const GRADIENTS = [
  ["#006e09", "#004826", "#002429"], // green
  ["#ae1173", "#691a5e", "#2a1049"], // pink
  ["#a46100", "#7c3a00", "#55120b"], // amber
  ["#3347b2", "#082f71", "#001836"], // blue
  ["#007b87", "#004e48", "#00240e"], // teal
  ["#b30018", "#700622", "#330520"], // red
] as const;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const HEAT = [white(0.1), white(0.3), white(0.5), white(0.72), white(0.95)];

const initial = (name: string | null | undefined) =>
  (
    String(name ?? "?")
      .replace(/^the /i, "")
      .trim()
      .charAt(0) || "?"
  ).toUpperCase();
const daysInYear = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);

/** Drawing helpers bound to one context; coordinates are in whatever units the caller set. */
function painter(ctx: CanvasRenderingContext2D) {
  const font = (weight: number, size: number, family = SANS) => {
    ctx.font = `${weight} ${size}px ${family}`;
  };
  const ls = (px: number) => {
    if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${px}px`;
  };
  const ellipsize = (text: string | null | undefined, maxW: number) => {
    let t = String(text ?? "");
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    return `${t}…`;
  };
  /** Word-wrap with the current font; at most `max` lines, the last one ellipsized. */
  const wrap = (text: string, maxW: number, max = 3) => {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    if (lines.length > max) {
      const kept = lines.slice(0, max);
      kept[max - 1] = ellipsize(`${kept[max - 1]} ${lines.slice(max).join(" ")}`, maxW);
      return kept;
    }
    return lines;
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
  /** CSS `linear-gradient(to bottom right, …)` over a w×h box. */
  const background = (w: number, h: number, bg: number) => {
    const stops = GRADIENTS[((bg % GRADIENTS.length) + GRADIENTS.length) % GRADIENTS.length]!;
    const len = Math.hypot(w, h);
    const half = (w * h) / len;
    const [dx, dy] = [h / len, w / len];
    const g = ctx.createLinearGradient(
      w / 2 - dx * half,
      h / 2 - dy * half,
      w / 2 + dx * half,
      h / 2 + dy * half,
    );
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  /** The app logo (lucide Rewind icon + serif "Rewind."), white, top-left corner at x, y. */
  const logo = (x: number, y: number, scale = 1) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.save();
    ctx.translate(0, 4);
    ctx.scale(20 / 24, 20 / 24);
    ctx.fillStyle = white();
    ctx.strokeStyle = white();
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    for (const pts of [
      [11, 19, 2, 12, 11, 5],
      [22, 19, 13, 12, 22, 5],
    ]) {
      ctx.beginPath();
      ctx.moveTo(pts[0]!, pts[1]!);
      ctx.lineTo(pts[2]!, pts[3]!);
      ctx.lineTo(pts[4]!, pts[5]!);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore(); // also drops the icon's white fill, so set it again for the word
    ctx.fillStyle = white();
    font(400, 28, SERIF);
    ls(-0.7);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Rewind.", 28, 15);
    ls(0);
    ctx.restore();
  };
  /** Cover art, or the old Cover's hue gradient with an initial when there is none. */
  const cover = (
    img: HTMLImageElement | null | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    name: string,
  ) => {
    ctx.save();
    roundRect(x, y, w, h, r);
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
      const hh = hue(name || "?");
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, `hsl(${hh} 55% 52%)`);
      g.addColorStop(1, `hsl(${(hh + 70) % 360} 45% 28%)`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = white(0.9);
      font(800, Math.round(h * 0.4));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial(name), x + w / 2, y + h / 2);
    }
    ctx.restore();
  };
  return { font, ls, ellipsize, wrap, roundRect, background, logo, cover };
}

type Painter = ReturnType<typeof painter>;
type Align = "left" | "center";

/** One vertical block of a card: its height and how to draw it from a top y. */
interface Block {
  h: number;
  draw: (y: number) => void;
}

/**
 * A portrait card the way the old story drew a slide: gradient, logo top-left, content
 * stacked and centred between pt-16 and pb-10, "made with rewind" at the foot.
 */
function portrait(
  ctx: CanvasRenderingContext2D,
  bg: number,
  content: (p: Painter, align: (a: Align) => number) => Block[],
) {
  ctx.save();
  ctx.scale(CSS.scale, CSS.scale);
  const p = painter(ctx);
  p.background(CSS.w, CSS.h, bg);
  p.logo(PAD, PAD);
  const align = (a: Align) => {
    ctx.textAlign = a;
    ctx.textBaseline = "middle";
    return a === "center" ? CSS.w / 2 : PAD;
  };
  const blocks = content(p, align);
  const top = 64;
  const room = CSS.h - top - 40;
  const total = blocks.reduce((s, b) => s + b.h, 0);
  let y = top + Math.max(0, (room - total) / 2);
  for (const b of blocks) {
    b.draw(y);
    y += b.h;
  }
  align("center");
  p.font(400, 10);
  p.ls(1);
  ctx.fillStyle = white(0.5);
  ctx.fillText("MADE WITH REWIND", CSS.w / 2, CSS.h - 20 - 7);
  p.ls(0);
  ctx.restore();
}

const gap = (h: number): Block => ({ h, draw: () => {} });

/** A line (or wrapped lines) of text as a block. `lh` is the CSS line height. */
function text(
  ctx: CanvasRenderingContext2D,
  p: Painter,
  align: (a: Align) => number,
  t: string,
  o: {
    size: number;
    lh: number;
    weight: number;
    alpha?: number;
    a?: Align;
    track?: number;
    lines?: number;
  },
): Block {
  p.font(o.weight, o.size);
  p.ls(o.track ?? 0);
  const lines = o.lines === 1 ? [p.ellipsize(t, CONTENT_W)] : p.wrap(t, CONTENT_W, o.lines ?? 3);
  p.ls(0);
  return {
    h: lines.length * o.lh,
    draw: (y) => {
      const x = align(o.a ?? "left");
      p.font(o.weight, o.size);
      p.ls(o.track ?? 0);
      ctx.fillStyle = white(o.alpha ?? 1);
      lines.forEach((l, i) => ctx.fillText(l, x, y + i * o.lh + o.lh / 2));
      p.ls(0);
    },
  };
}

/** text-xs font-bold tracking-[0.25em] text-white/70 uppercase */
const kicker = (
  ctx: CanvasRenderingContext2D,
  p: Painter,
  al: (a: Align) => number,
  t: string,
  a: Align = "left",
) =>
  text(ctx, p, al, t.toUpperCase(), {
    size: 12,
    lh: 16,
    weight: 700,
    alpha: 0.7,
    a,
    track: 3,
    lines: 1,
  });

const empty = (
  ctx: CanvasRenderingContext2D,
  p: Painter,
  al: (a: Align) => number,
  a: Align = "left",
) => [
  gap(24),
  text(ctx, p, al, "No data yet — upload your history.", {
    size: 16,
    lh: 24,
    weight: 400,
    alpha: 0.75,
    a,
  }),
];

function cardIntro(ctx: CanvasRenderingContext2D, d: DeckData, bg: number) {
  const t = d.totals;
  portrait(ctx, bg, (p, al) => [
    kicker(ctx, p, al, d.label, "center"),
    gap(16),
    text(
      ctx,
      p,
      al,
      /^\d{4}$/.test(d.label) ? `Your ${d.label} in sound.` : "Your listening, wrapped.",
      {
        size: 48,
        lh: 48,
        weight: 800,
        a: "center",
      },
    ),
    gap(16),
    text(
      ctx,
      p,
      al,
      t.firstDay && t.lastDay
        ? `${fmt(t.streams)} streams, from ${date(t.firstDay)} to ${date(t.lastDay)}. Let's unwrap it.`
        : `${fmt(t.streams)} streams. Let's unwrap it.`,
      { size: 16, lh: 24, weight: 400, alpha: 0.75, a: "center" },
    ),
  ]);
}

function cardMinutes(ctx: CanvasRenderingContext2D, d: DeckData, bg: number) {
  const t = d.totals;
  portrait(ctx, bg, (p, al) => [
    kicker(ctx, p, al, "You listened for"),
    gap(12),
    text(ctx, p, al, fmt(d.totalMinutes), { size: 72, lh: 72, weight: 800, lines: 1 }),
    text(ctx, p, al, "minutes", { size: 24, lh: 32, weight: 700 }),
    gap(24),
    text(
      ctx,
      p,
      al,
      `That's ${fmt(d.totalMinutes / 1440, 1)} days. You pressed play on ${fmt(t.activeDays)} different days and met ${fmt(t.artists)} artists.`,
      { size: 18, lh: 28, weight: 400, alpha: 0.8 },
    ),
  ]);
}

function cardGenre(ctx: CanvasRenderingContext2D, d: DeckData, bg: number) {
  const g = d.genres[0];
  portrait(ctx, bg, (p, al) => [
    kicker(ctx, p, al, "Your top genre"),
    ...(g
      ? [
          gap(16),
          text(
            ctx,
            p,
            al,
            g.name.replace(/\b\w/g, (c) => c.toUpperCase()),
            {
              size: 60,
              lh: 60,
              weight: 800,
              lines: 2,
            },
          ),
          gap(24),
          text(ctx, p, al, `About ${duration(g.minutes)} of it.`, {
            size: 16,
            lh: 24,
            weight: 400,
            alpha: 0.8,
          }),
        ]
      : empty(ctx, p, al)),
  ]);
}

/** Big art, the name, and a line or two under it (old "Your top artist" / "Your song" slides). */
function cardHero(
  ctx: CanvasRenderingContext2D,
  bg: number,
  title: string,
  it: DeckItem | undefined,
  o: { circle?: boolean; nameSize: number; sub?: string; line: string },
) {
  portrait(ctx, bg, (p, al) => {
    if (!it) return [kicker(ctx, p, al, title, "center"), ...empty(ctx, p, al, "center")];
    const size = 208; // size-52
    const art: Block = {
      h: size,
      draw: (y) => {
        const x = (CSS.w - size) / 2;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = 40;
        ctx.shadowOffsetY = 20;
        p.roundRect(x, y, size, size, o.circle ? size / 2 : 8);
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.fill();
        ctx.restore();
        p.cover(it.img, x, y, size, size, o.circle ? size / 2 : 8, it.name);
        if (o.circle) {
          // ring-4 ring-white/20
          ctx.beginPath();
          ctx.arc(CSS.w / 2, y + size / 2, size / 2 + 2, 0, Math.PI * 2);
          ctx.strokeStyle = white(0.2);
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      },
    };
    return [
      kicker(ctx, p, al, title, "center"),
      gap(24),
      art,
      gap(24),
      text(ctx, p, al, it.name, {
        size: o.nameSize,
        lh: o.nameSize * 1.25,
        weight: 800,
        a: "center",
        lines: 2,
      }),
      ...(o.sub
        ? [
            text(ctx, p, al, o.sub, {
              size: 16,
              lh: 24,
              weight: 400,
              alpha: 0.75,
              a: "center",
              lines: 1,
            }),
          ]
        : []),
      gap(o.sub ? 12 : 8),
      text(ctx, p, al, o.line, {
        size: 16,
        lh: 24,
        weight: 400,
        alpha: 0.8,
        a: "center",
        lines: 1,
      }),
    ];
  });
}

/** The old story's top-5 list: rank, cover, name and a quieter line under it. */
function cardList(
  ctx: CanvasRenderingContext2D,
  bg: number,
  title: string,
  items: DeckItem[],
  o: { circle?: boolean; sub: (it: DeckItem) => string },
) {
  portrait(ctx, bg, (p, al) => {
    const rows = items.slice(0, 5);
    if (!rows.length) return [kicker(ctx, p, al, title), ...empty(ctx, p, al)];
    const row = 48;
    const list: Block = {
      h: rows.length * row + (rows.length - 1) * 12,
      draw: (y) => {
        rows.forEach((it, i) => {
          const top = y + i * (row + 12);
          const mid = top + row / 2;
          al("left");
          p.font(800, 18);
          ctx.fillStyle = white(0.6);
          ctx.fillText(String(i + 1), PAD, mid);
          const cx = PAD + 20 + 12;
          p.cover(it.img, cx, top, row, row, o.circle ? row / 2 : 8, it.name);
          const nx = cx + row + 12;
          const maxW = CSS.w - PAD - nx;
          const sub = o.sub(it);
          p.font(700, 16);
          ctx.fillStyle = white();
          ctx.fillText(p.ellipsize(it.name, maxW), nx, sub ? mid - 8 : mid);
          if (sub) {
            p.font(400, 12);
            ctx.fillStyle = white(0.65);
            ctx.fillText(p.ellipsize(sub, maxW), nx, mid + 12);
          }
        });
      },
    };
    return [kicker(ctx, p, al, title), gap(24), list];
  });
}

export function vibeOf(v: DeckData["vibe"]) {
  if (!v) return { word: "Eclectic", phrase: "a bit of everything" };
  if (v.energy >= 0.5)
    return v.valence >= 0.5
      ? { word: "Upbeat", phrase: "bright, high-energy songs" }
      : { word: "Intense", phrase: "dark, high-energy songs" };
  return v.valence >= 0.5
    ? { word: "Feel-good", phrase: "warm, easy-going songs" }
    : { word: "Moody", phrase: "slow, emotional songs" };
}

function cardVibe(ctx: CanvasRenderingContext2D, d: DeckData, bg: number) {
  const vibe = vibeOf(d.vibe);
  portrait(ctx, bg, (p, al) => [
    kicker(ctx, p, al, "Your vibe"),
    gap(16),
    text(ctx, p, al, vibe.word, { size: 60, lh: 60, weight: 800, lines: 1 }),
    gap(24),
    text(ctx, p, al, `You lean toward ${vibe.phrase}.`, {
      size: 16,
      lh: 24,
      weight: 400,
      alpha: 0.8,
    }),
  ]);
}

interface Tile {
  label: string;
  value: string;
  sub?: string;
  img?: HTMLImageElement | null;
  withImg?: boolean;
  circle?: boolean;
}

/** rewind-v2's yearly recap layout, in the old story's colours (native 1920×1080 units). */
function cardRecap(ctx: CanvasRenderingContext2D, r: Recap, bg: number) {
  const { w: W, h: H } = LANDSCAPE;
  const LP = 72;
  const p = painter(ctx);
  const heat = r.heat;
  p.background(W, H, bg);
  p.logo(LP, LP - 6, CSS.scale);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  p.font(800, 62);
  ctx.fillStyle = white();
  ctx.fillText(String(r.year), W - LP, LP + 50);
  ctx.textAlign = "left";
  const gapX = 24;
  const tw = (W - LP * 2 - gapX * 3) / 4;
  const th = 214;

  const tile = (x: number, y: number, t: Tile) => {
    p.roundRect(x, y, tw, th, 30);
    ctx.fillStyle = white(0.1);
    ctx.fill();
    ctx.textAlign = "left";
    p.ls(5);
    p.font(700, 22);
    ctx.fillStyle = white(0.6);
    ctx.fillText(p.ellipsize(t.label, tw - 60), x + 30, y + 52);
    p.ls(0);
    let tx = x + 30;
    if (t.withImg) {
      const s = 76;
      p.cover(t.img, x + 30, y + 84, s, s, t.circle ? s / 2 : 16, t.value);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      tx += s + 20;
    }
    const maxW = tw - (tx - x) - 30;
    ctx.fillStyle = white();
    // Shrink long names before cutting them (v2's fitFont), 42 px down to 28 px.
    let size = 42;
    p.font(700, size);
    while (size > 28 && ctx.measureText(t.value).width > maxW) p.font(700, (size -= 2));
    ctx.fillText(p.ellipsize(t.value, maxW), tx, y + 136);
    if (t.sub) {
      ctx.fillStyle = white(0.7);
      p.font(400, 26);
      ctx.fillText(p.ellipsize(t.sub, maxW), tx, y + 176);
    }
  };
  const streams = (it: DeckItem | null) =>
    it?.streams != null ? `${fmt(it.streams)} streams` : "";
  const tiles: Tile[] = [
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
      sub: streams(r.genre) || (r.genre?.minutes != null ? `${fmt(r.genre.minutes)} minutes` : ""),
    },
  ];
  tiles.forEach((t, i) => tile(LP + i * (tw + gapX), 170, t));

  // Activity heatmap
  const gridY = 480;
  const gx = LP + 54;
  const offset = new Date(Date.UTC(r.year, 0, 1)).getUTCDay();
  const total = offset + daysInYear(r.year);
  const step = (W - LP * 2 - 54) / Math.ceil(total / 7);
  const cell = step - 5;
  const level = new Map(heat.days.map((d) => [d.date, d.level]));
  p.ls(2);
  p.font(600, 22);
  ctx.fillStyle = white(0.6);
  for (let m = 0; m < 12; m++) {
    const day = offset + Math.round((Date.UTC(r.year, m, 1) - Date.UTC(r.year, 0, 1)) / 86400000);
    ctx.fillText(MONTHS[m]!, gx + Math.floor(day / 7) * step, gridY - 16);
  }
  p.ls(0);
  ctx.textAlign = "right";
  p.font(400, 20);
  ["", "Mon", "", "Wed", "", "Fri", ""].forEach(
    (lab, row) => lab && ctx.fillText(lab, gx - 16, gridY + row * step + cell * 0.8),
  );
  ctx.textAlign = "left";
  for (let i = offset; i < total; i++) {
    const day = new Date(Date.UTC(r.year, 0, 1 + i - offset)).toISOString().slice(0, 10);
    p.roundRect(gx + Math.floor(i / 7) * step, gridY + (i % 7) * step, cell, cell, 4);
    ctx.fillStyle = HEAT[level.get(day) ?? 0] ?? HEAT[0]!;
    ctx.fill();
  }
  const ly = gridY + 7 * step + 34;
  p.font(400, 20);
  let lx = W - LP - 212;
  ctx.fillStyle = white(0.6);
  ctx.fillText("Less", lx, ly);
  lx += 46;
  HEAT.forEach((c) => {
    p.roundRect(lx, ly - 14, 16, 16, 4);
    ctx.fillStyle = c;
    ctx.fill();
    lx += 22;
  });
  ctx.fillStyle = white(0.6);
  ctx.fillText("More", lx + 8, ly);

  const loyal = r.loyal;
  const bottom: Tile[] = [
    {
      label: "MINUTES",
      value: fmt(heat.total_minutes),
      sub: `${fmt(heat.total_minutes / 60)} hours`,
    },
    { label: "STREAMS", value: fmt(heat.total_streams), sub: "songs played" },
    { label: "ACTIVE DAYS", value: fmt(heat.active_days), sub: `of ${daysInYear(r.year)}` },
    {
      label: loyal?.plays != null ? `NEVER SKIPPED · ${fmt(loyal.plays)} plays` : "NEVER SKIPPED",
      value: loyal?.name ?? "—",
      sub: loyal?.artist ?? "",
      img: loyal?.img,
      withImg: true,
    },
  ];
  bottom.forEach((t, i) => tile(LP + i * (tw + gapX), 768, t));

  ctx.textAlign = "center";
  p.ls(2.5);
  p.font(400, 25);
  ctx.fillStyle = white(0.5);
  ctx.fillText("MADE WITH REWIND", W / 2, H - 40);
  p.ls(0);
  ctx.textAlign = "left";
}

function cardNoData(ctx: CanvasRenderingContext2D) {
  portrait(ctx, 0, (p, al) => [
    text(ctx, p, al, "Nothing to share yet", { size: 30, lh: 36, weight: 800, a: "center" }),
    gap(8),
    text(ctx, p, al, "Upload your Spotify history first.", {
      size: 16,
      lh: 24,
      weight: 400,
      alpha: 0.75,
      a: "center",
    }),
  ]);
}

export function cardLoading(ctx: CanvasRenderingContext2D) {
  portrait(ctx, 0, (p, al) => [
    text(ctx, p, al, "Building your cards…", {
      size: 20,
      lh: 28,
      weight: 600,
      alpha: 0.8,
      a: "center",
    }),
  ]);
}

/** The deck in the old story's order, each card on the gradient the old story gave it: nine
 *  portrait cards, then one landscape recap per year. */
export function buildDeck(d: DeckData | null): Card[] {
  const card = (title: string, render: Card["render"]): Card => ({ title, ...PORTRAIT, render });
  if (!d) return [card("Rewind", cardNoData)];
  const artistLine = (it: DeckItem) =>
    [
      it.minutes != null ? duration(it.minutes) : "",
      it.streams != null ? `${fmt(it.streams)} plays` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return [
    card("Intro", (c) => cardIntro(c, d, 0)),
    card("Minutes", (c) => cardMinutes(c, d, 1)),
    card("Top genre", (c) => cardGenre(c, d, 2)),
    card("Top artist", (c) =>
      cardHero(c, 3, "Your top artist", d.artists[0], {
        circle: true,
        nameSize: 36,
        line: d.artists[0] ? artistLine(d.artists[0]) : "",
      }),
    ),
    card("Top artists", (c) =>
      cardList(c, 4, "Your top artists", d.artists, {
        circle: true,
        sub: (it) => duration(it.minutes),
      }),
    ),
    card("Top song", (c) =>
      cardHero(c, 5, "Your song of the period", d.tracks[0], {
        nameSize: 30,
        sub: d.tracks[0]?.artist ?? "",
        line: d.tracks[0]?.streams != null ? `Played ${fmt(d.tracks[0].streams)} times.` : "",
      }),
    ),
    card("Top songs", (c) =>
      cardList(c, 0, "Your top songs", d.tracks, { sub: (it) => it.artist ?? "" }),
    ),
    card("Top albums", (c) =>
      cardList(c, 1, "Your top albums", d.albums, { sub: (it) => it.artist ?? "" }),
    ),
    card("Your vibe", (c) => cardVibe(c, d, 2)),
    ...d.recaps.map((r, i) => ({
      title: String(r.year),
      ...LANDSCAPE,
      render: (c: CanvasRenderingContext2D) => cardRecap(c, r, 3 + i),
    })),
  ];
}
