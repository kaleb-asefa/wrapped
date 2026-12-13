/**
 * Canvas versions of the two Explore animations, for the shareable video export.
 * They reuse the on-page maths (`race.ts`, `rank-scene.ts`), so the video moves exactly
 * like the page, in a fixed dark, widescreen layout that fills landscape players.
 */
import type { AnyRow } from "@/lib/api";
import { hue } from "@/lib/format";
import {
  BAR_SECONDS,
  RACE_COLORS,
  buildSeries,
  type Series,
  gridTicks,
  standings,
  stepSlots,
  targetSlots,
} from "@/lib/race";
import { RANK_SECONDS, drawnLeader, lineColors, periodLabel, rankScene } from "@/lib/rank-scene";
import { shareMark } from "@/lib/site";
import { planSoundtrack } from "@/lib/soundtrack";
import { VIDEO_FPS, VIDEO_H, VIDEO_W, loadImages, mixSoundtrack, renderVideo } from "@/lib/video";

const W = VIDEO_W;
const H = VIDEO_H;
const M = 80; // outer margin
const BOARD_TOP = 230;
const BOARD_BOTTOM = H - 90;
const INTRO = 0.6; // s on the first frame before the race starts
const OUTRO = 3; // s holding the final standings

const C = {
  bg: "#121212",
  fg: "#ffffff",
  muted: "rgba(255,255,255,0.6)",
  faint: "rgba(255,255,255,0.09)",
  primary: "#1ed760",
  ring: "#181818",
};
const SANS = '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif';
const MONO = '"Space Mono", ui-monospace, monospace';

type Images = Map<string, HTMLImageElement | null>;

export interface RaceVideoInput {
  periods: string[];
  items: AnyRow[];
  kind: string;
  granularity: string;
  /** Period picker label, e.g. "All time" or "2024". */
  periodName: string;
  /** Playback speed picked on the page; the video plays the race at it. */
  speed: number;
}

/** Number of frames and the race progress (in periods) shown at each frame, with the race
 *  at `speed` (`secondsPerPeriod` is at 1×). The intro and outro holds don't scale. */
export function timeline(
  periodCount: number,
  secondsPerPeriod: number,
  speed: number,
  fps = VIDEO_FPS,
) {
  const step = secondsPerPeriod / speed;
  const run = Math.max(0, periodCount - 1) * step;
  const frames = Math.ceil((INTRO + run + OUTRO) * fps);
  const progressAt = (frame: number) =>
    Math.min(Math.max(0, periodCount - 1), Math.max(0, (frame / fps - INTRO) / step));
  return { frames, progressAt };
}

/** Share of the progress bar spent downloading songs, before the frames are drawn. */
const LOADING = 0.2;

/**
 * Fonts, pictures and the soundtrack: the songs of whoever is #1, as when the page plays.
 * Returns the progress callback for the drawing that follows.
 */
async function prepare(
  items: AnyRow[],
  kind: string,
  frames: number,
  progressAt: (frame: number) => number,
  leaderAt: (frame: number) => AnyRow | undefined,
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
) {
  const periodAt = (f: number) => Math.round(progressAt(f));
  const fonts = Promise.all(
    [`800 40px ${SANS}`, `700 24px ${SANS}`, `700 24px ${MONO}`].map((f) =>
      document.fonts.load(f).catch(() => undefined),
    ),
  );
  const [images, audio] = await Promise.all([
    loadImages(items.map((it) => it.image as string | null)),
    mixSoundtrack(
      (missing) => planSoundtrack(frames, VIDEO_FPS, leaderAt, periodAt, kind, missing),
      frames / VIDEO_FPS,
      signal,
      (f) => onProgress?.(LOADING * f),
    ),
    fonts,
  ]);
  const drawing = (f: number) => onProgress?.(LOADING + (1 - LOADING) * f);
  return { images, audio, onProgress: drawing };
}

/* ------------------------------------------------------------------ shared drawing */

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo ? text.slice(0, lo).trimEnd() + "…" : "";
}

function background(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.08, 0, 0, W * 0.08, 0, W * 0.7);
  g.addColorStop(0, "rgba(30,215,96,0.16)");
  g.addColorStop(1, "rgba(30,215,96,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function header(ctx: CanvasRenderingContext2D, title: string, sub: string, now: string) {
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 60px ${MONO}`;
  const room = W - 2 * M - ctx.measureText(now).width - 60;
  ctx.textAlign = "left";
  ctx.fillStyle = C.primary;
  ctx.font = `700 22px ${MONO}`;
  ctx.fillText(shareMark(), M, M + 4);
  ctx.fillStyle = C.fg;
  ctx.font = `800 56px ${SANS}`;
  ctx.fillText(fit(ctx, title, room), M, M + 70);
  ctx.fillStyle = C.muted;
  ctx.font = `600 26px ${SANS}`;
  ctx.fillText(fit(ctx, sub, room), M, M + 110);
  // The current period sits top-right, opposite the title.
  ctx.textAlign = "right";
  ctx.fillStyle = C.primary;
  ctx.font = `700 60px ${MONO}`;
  ctx.fillText(now, W - M, M + 70);
}

function progressBar(ctx: CanvasRenderingContext2D, f: number) {
  const y = H - 46;
  ctx.fillStyle = C.faint;
  ctx.beginPath();
  ctx.roundRect(M, y, W - 2 * M, 6, 3);
  ctx.fill();
  ctx.fillStyle = C.primary;
  ctx.beginPath();
  ctx.roundRect(M, y, Math.max(6, (W - 2 * M) * f), 6, 3);
  ctx.fill();
}

/** Round picture with a coloured ring; falls back to the app's gradient + initial tile. */
function avatar(
  ctx: CanvasRenderingContext2D,
  images: Images,
  it: AnyRow,
  cx: number,
  cy: number,
  r: number,
  ring: string,
  ringW: number,
) {
  ctx.beginPath();
  ctx.arc(cx, cy, r + ringW, 0, Math.PI * 2);
  ctx.fillStyle = ring;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const img = images.get(it.image as string);
  if (img) {
    const k = Math.max((2 * r) / img.naturalWidth, (2 * r) / img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  } else {
    const h = hue(String(it.name || "?"));
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, `oklch(0.62 0.16 ${h})`);
    g.addColorStop(1, `oklch(0.36 0.11 ${(h + 70) % 360})`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = `900 ${Math.round(r)}px ${SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      String(it.name || "?")
        .replace(/^the /i, "")
        .slice(0, 1)
        .toUpperCase(),
      cx,
      cy + 1,
    );
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ bar race */

/** Values, axis maximum and row positions (in lanes) at every frame. Rows spring up from
 *  below the board during the intro and between places, like on the page. */
export function barMotion(
  series: Series[],
  frames: number,
  progressAt: (frame: number) => number,
  top: number,
) {
  const slot = series.map(() => top);
  const vel = series.map(() => 0);
  let rank: number[] = [];
  const out: { values: number[]; leader: number; slot: number[] }[] = [];
  for (let f = 0; f < frames; f++) {
    const st = standings(series, progressAt(f), rank);
    rank = st.rank;
    stepSlots(slot, vel, targetSlots(st.values, rank, top), 1 / VIDEO_FPS);
    out.push({ values: st.values, leader: st.leader, slot: [...slot] });
  }
  return out;
}

export async function barRaceVideo(
  input: RaceVideoInput & { top: number },
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
) {
  const { periods, items, kind, granularity, periodName, top, speed } = input;
  const series = items.map((it) => buildSeries(it.values as number[]));
  const { frames, progressAt } = timeline(
    periods.length,
    granularity === "week" ? BAR_SECONDS.week : BAR_SECONDS.month,
    speed,
  );
  // Every frame's rows up front: the drawing uses them, and the music follows the row drawn
  // at #1 (the springs and the bars crossing put it behind the period's standings).
  const motion = barMotion(series, frames, progressAt, top);
  const {
    images,
    audio,
    onProgress: drawing,
  } = await prepare(
    items,
    kind,
    frames,
    progressAt,
    (f) => {
      const slot = motion[f]!.slot;
      const i = slot.indexOf(Math.min(...slot));
      return slot[i]! < 0.5 ? items[i] : undefined; // the row labelled 1
    },
    onProgress,
    signal,
  );

  const LEFT = M + 44; // after the rank gutter
  const RIGHT_PAD = 300; // room for the value label
  const lane = (BOARD_BOTTOM - BOARD_TOP - 30) / top;
  const barH = lane * 0.6;
  const av = lane * 0.39;
  const usable = W - M - RIGHT_PAD - LEFT;
  const nameSize = Math.round(Math.min(28, lane * 0.4));
  const GAP = 12;

  return renderVideo({
    frames,
    audio,
    onProgress: drawing,
    signal,
    draw: (ctx, frame) => {
      const p = progressAt(frame);
      const { values, leader, slot } = motion[frame]!;
      const axisMax = Math.max(leader, 1);
      const now = periods[Math.min(periods.length - 1, Math.round(p))];

      background(ctx);
      header(
        ctx,
        `My ${kind} race`,
        `${periodName} · cumulative listening time`,
        periodLabel(periods[Math.floor(p)], granularity).toUpperCase(),
      );

      // year watermark
      ctx.fillStyle = "rgba(30,215,96,0.09)";
      ctx.font = `800 240px ${MONO}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(now?.slice(0, 4) ?? "", W - M, BOARD_BOTTOM - 10);

      // axis
      const gridTop = BOARD_TOP + 30;
      ctx.font = `600 18px ${MONO}`;
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
      ctx.fillStyle = C.muted;
      ctx.fillText("MINUTES", LEFT, BOARD_TOP + 14);
      // Video labels are bigger than the page's, so ask for lines ~1.8× further apart.
      for (const { value, opacity } of gridTicks(axisMax, usable / 1.8)) {
        const x = LEFT + (value / axisMax) * usable;
        ctx.globalAlpha = opacity;
        ctx.fillStyle = C.faint;
        ctx.fillRect(x, gridTop, 1.5, top * lane);
        ctx.fillStyle = C.muted;
        ctx.textAlign = "center";
        ctx.fillText(value.toLocaleString(), x, BOARD_TOP + 14);
      }
      ctx.globalAlpha = 1;

      // rows, lowest first so leaders paint on top
      const order = items.map((_, i) => i).sort((a, b) => slot[b]! - slot[a]!);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, gridTop - 4, W, top * lane + 4);
      ctx.clip();
      for (const i of order) {
        const y = slot[i]!;
        const alpha = Math.max(0, Math.min(1, top - y));
        if (alpha < 0.01) continue;
        const it = items[i]!;
        const value = values[i] ?? 0;
        const cy = gridTop + y * lane + lane / 2;
        const barW = Math.max(4, (value / axisMax) * usable);
        const cx = Math.min(Math.max(LEFT + barW, LEFT + av), W - M - av);
        ctx.globalAlpha = alpha;

        ctx.fillStyle = C.muted;
        ctx.font = `700 ${Math.round(nameSize * 0.85)}px ${MONO}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(String(Math.min(top, Math.round(y) + 1)), LEFT - 14, cy);

        ctx.fillStyle = RACE_COLORS[i % RACE_COLORS.length]!;
        ctx.beginPath();
        ctx.roundRect(LEFT, cy - barH / 2, barW, barH, barH / 2);
        ctx.fill();

        avatar(ctx, images, it, cx, cy, av, C.ring, 3);

        const valueText = `${Math.round(value).toLocaleString()} min`;
        ctx.font = `700 ${Math.round(nameSize * 0.85)}px ${MONO}`;
        ctx.textAlign = "left";
        ctx.fillStyle = C.fg;
        const vx = cx + av + GAP + 3;
        ctx.fillText(valueText, vx, cy);

        const label =
          kind !== "artists" && it.artist ? `${it.name} · ${it.artist}` : String(it.name);
        const room = cx - av - GAP - LEFT - 12;
        ctx.font = `700 ${nameSize}px ${SANS}`;
        // Inside the bar only when the whole name fits; otherwise it sits after the value.
        if (ctx.measureText(label).width <= room) {
          ctx.textAlign = "right";
          ctx.shadowColor = "rgba(0,0,0,0.6)";
          ctx.shadowBlur = 6;
          ctx.fillText(label, cx - av - GAP, cy);
          ctx.shadowBlur = 0;
        } else {
          // Bar too short for the name: put it after the value instead.
          const nx = vx + ctx.measureText(valueText).width + 16;
          ctx.fillStyle = C.muted;
          ctx.font = `600 ${nameSize}px ${SANS}`;
          ctx.fillText(fit(ctx, label, W - M - nx), nx, cy);
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      progressBar(ctx, periods.length > 1 ? p / (periods.length - 1) : 1);
    },
  });
}

/* ------------------------------------------------------------------ rank velocity */

export async function rankRaceVideo(
  input: RaceVideoInput & { slots: number },
  onProgress?: (f: number) => void,
  signal?: AbortSignal,
) {
  const { periods, items, kind, granularity, periodName, slots, speed } = input;
  const { frames, progressAt } = timeline(
    periods.length,
    granularity === "week" ? RANK_SECONDS.week : RANK_SECONDS.month,
    speed,
  );
  const {
    images,
    audio,
    onProgress: drawing,
  } = await prepare(
    items,
    kind,
    frames,
    progressAt,
    // The music follows the line drawn at #1, which overtakes late in a period.
    (f) => drawnLeader(items, progressAt(f), periods.length - 1),
    onProgress,
    signal,
  );
  const colors = lineColors(items, slots);
  const box = {
    VW: W - 2 * M,
    VH: BOARD_BOTTOM - BOARD_TOP,
    PAD: { l: 56, r: 380, t: 30, b: 56 },
    WINDOW: 10,
    compact: false,
  };

  return renderVideo({
    frames,
    audio,
    onProgress: drawing,
    signal,
    draw: (ctx, frame) => {
      const p = progressAt(frame);
      const sc = rankScene(box, periods, items, slots, p);
      const { PAD, VW, VH } = box;
      background(ctx);
      header(
        ctx,
        `My top ${kind} over time`,
        `${periodName} · ranked by recent listening`,
        periodLabel(periods[Math.min(sc.max, Math.round(p))], granularity).toUpperCase(),
      );
      ctx.save();
      ctx.translate(M, BOARD_TOP);

      for (let r = 1; r <= slots; r++) {
        const y = sc.y(r);
        ctx.strokeStyle = r === 1 ? "rgba(30,215,96,0.45)" : "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash(r === 1 ? [] : [6, 9]);
        ctx.beginPath();
        ctx.moveTo(PAD.l, y);
        ctx.lineTo(VW - PAD.r + 30, y);
        ctx.stroke();
        ctx.fillStyle = r === 1 ? C.primary : C.muted;
        ctx.font = `700 20px ${MONO}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(`#${r}`, PAD.l - 16, y);
      }
      ctx.setLineDash([]);

      for (const t of sc.ticks) {
        const tx = sc.x(t.i);
        if (tx < PAD.l - 20 || tx > VW - PAD.r + 20) continue;
        ctx.strokeStyle = t.year ? "rgba(30,215,96,0.4)" : "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(tx, PAD.t - 12);
        ctx.lineTo(tx, VH - PAD.b + 8);
        ctx.stroke();
        ctx.fillStyle = t.year ? C.primary : C.muted;
        ctx.font = `700 18px ${MONO}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(t.label, tx, VH - PAD.b + 36);
      }

      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.beginPath();
      ctx.moveTo(sc.tipX, PAD.t - 16);
      ctx.lineTo(sc.tipX, VH - PAD.b + 8);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD.l - 6, PAD.t - 20, sc.tipX - PAD.l + 8, sc.CH + 40);
      ctx.clip();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const it of sc.visible) {
        const d = sc.path(it.ranks);
        if (!d) continue;
        const lead = Math.round(sc.rankAt(it.ranks, p)) === 1;
        const color = colors.get(it.k)!;
        ctx.strokeStyle = color;
        ctx.globalAlpha = lead ? 1 : 0.85;
        ctx.lineWidth = lead ? 7 : 4.5;
        ctx.shadowColor = lead ? color : "transparent";
        ctx.shadowBlur = lead ? 16 : 0;
        ctx.stroke(new Path2D(d));
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;

      for (const { it, r, label } of sc.tips) {
        const rank = Math.max(1, Math.round(r));
        const alpha = Math.max(0, Math.min(1, slots + 0.6 - r)) * (label ? 1 : 0.55);
        if (alpha < 0.01) continue;
        const color = colors.get(it.k)!;
        const rad = label ? 30 : 23;
        const cx = sc.tipX;
        const cy = sc.y(r);
        ctx.globalAlpha = alpha;
        avatar(ctx, images, it, cx, cy, rad, color, 3);

        const badge = `#${rank}`;
        ctx.font = `700 15px ${MONO}`;
        const bw = ctx.measureText(badge).width + 12;
        const bx = cx + rad - bw / 2 + 4;
        const by = cy + rad - 6;
        ctx.fillStyle = C.bg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(bx - bw / 2, by - 11, bw, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = rank === 1 ? C.primary : C.fg;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badge, bx, by + 1);

        if (label) {
          const tx = cx + rad + 18;
          const room = W - 2 * M - tx;
          ctx.textAlign = "left";
          ctx.fillStyle = C.fg;
          ctx.font = `700 24px ${SANS}`;
          const sub = kind !== "artists" && it.artist ? String(it.artist) : "";
          ctx.fillText(fit(ctx, String(it.name), room), tx, sub ? cy - 12 : cy);
          if (sub) {
            ctx.fillStyle = C.muted;
            ctx.font = `600 19px ${SANS}`;
            ctx.fillText(fit(ctx, sub, room), tx, cy + 15);
          }
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      progressBar(ctx, periods.length > 1 ? p / (periods.length - 1) : 1);
    },
  });
}
