// Port of the drawing in android/app/.../SessionScreen.kt: the pose overlay (PoseOverlay), the scene of one pose
// (drawPoseScene: green zone, aura, sparkles, skeleton, form dots), the ghost template, the ground shadow and the capture
// marks. Shared with the card's replay in W4.
import { DEFAULT_TOLERANCES, Exercises, landmark, PoseIdx, plankMetrics, type Exercise, type Landmark } from '../../../core/index.ts';
import type { PoseUi } from '../session/session.ts';
import type { WorldView } from '../session/world-view.ts';
import { drawBoneSkeleton, type BonePalette } from './bone-art.ts';
import { argb, circle, len, line, oval, pt, radial, sub, type P } from './canvas.ts';
import { rnd } from './rnd.ts';

const GOLD = 0xffffb300; // a perfect plank, with its aura
const YELLOW = 0xfffff176; // within tolerance: still a plank
const GREY = 0xff9e9e9e; // not a plank
const GREEN = 0xff43a047; // the goal zone
const INK = 0xff3b2a20; // the hand-drawn outline
const GOLD_GLOW = 0xffffb300;
const SPARKLE_GOLD = 0xffffe082;
const TEMPLATE_BLUE = 0xff00b4ff;
const FRAME_GREEN = 0xff5fd078;
const IN_LINE = 0xff5fd078;
const NEAR_LINE = 0xffffb300;
const OFF_LINE = 0xffff6e40;

// Shoulders, arms, torso, legs: the joints that matter for a plank.
const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const AURA_LAYERS: [number, number][] = [[52, 0.04], [40, 0.06], [30, 0.08], [22, 0.1], [15, 0.14], [9, 0.2]];

export function drawStar(ctx: CanvasRenderingContext2D, c: P, r: number, colour: string) {
  const k = 0.22; // how fat the four points are
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - r);
  ctx.lineTo(c.x + r * k, c.y - r * k);
  ctx.lineTo(c.x + r, c.y);
  ctx.lineTo(c.x + r * k, c.y + r * k);
  ctx.lineTo(c.x, c.y + r);
  ctx.lineTo(c.x - r * k, c.y + r * k);
  ctx.lineTo(c.x - r, c.y);
  ctx.lineTo(c.x - r * k, c.y - r * k);
  ctx.closePath();
  ctx.fill();
}

/** Twinkling stars spawned along the bones: more of them, and wider, the longer the perfect form is held. */
function drawSparkles(ctx: CanvasRenderingContext2D, bones: [P, P][], aura: number, streak: number, nowMs: number) {
  if (!bones.length) return;
  const count = Math.trunc(6 + 30 * streak * aura);
  for (let i = 0; i < count; i++) {
    const period = 700 + Math.trunc(rnd(i * 4) * 700);
    const t = nowMs + Math.trunc(rnd(i * 4 + 1) * period);
    const cycle = Math.floor(t / period);
    const local = (t % period) / period;
    const twinkle = Math.sin(Math.PI * local);
    const seed = i * 131 + cycle * 977;
    const [a, b] = bones[Math.min(bones.length - 1, Math.trunc(rnd(seed + 1) * bones.length))]!;
    const d = sub(b, a);
    const l = Math.max(len(d), 1);
    const f = rnd(seed + 2);
    const along = pt(a.x + d.x * f, a.y + d.y * f);
    const spread = 14 + 30 * streak;
    const side = (rnd(seed + 3) - 0.5) * 2 * spread;
    const pos = pt(along.x - (d.y / l) * side, along.y + (d.x / l) * side - local * 10);
    const r4 = rnd(seed + 4);
    const size = (4 + 8 * r4 + 6 * streak) * (0.4 + 0.6 * twinkle);
    const alpha = Math.min(1, Math.max(0, twinkle * (0.55 + 0.45 * aura)));
    drawStar(ctx, pos, size, argb(r4 > 0.5 ? 0xffffffff : SPARKLE_GOLD, alpha));
  }
}

/**
 * The goal zone, aura glow, sparkles and skeleton for one pose. [map] takes normalised image coordinates to canvas
 * pixels and must scale y by the image height in pixels, which is [heightPx] (the zone's width is in that unit).
 * Shared by the live overlay and the summary card's replay. [baseColour] overrides the grade's colour (to blend them).
 */
export function drawPoseScene(
  ctx: CanvasRenderingContext2D,
  pose: PoseUi,
  nowMs: number,
  heightPx: number,
  map: (x: number, y: number) => P,
  baseColour: number | null = null,
  yaw = 0,
  pitch = 0,
) {
  const at = (l: Landmark) => map(l.x, l.y);
  const h = heightPx;
  const t = pose.target;
  if (t) {
    const a = map(t.ax, t.ay);
    const b = map(t.bx, t.by);
    const l = len(sub(b, a));
    if (l > 1) {
      const reach = t.halfWidth * h; // the zone's half-width, in pixels
      const nx = (-(b.y - a.y) / l) * reach;
      const ny = ((b.x - a.x) / l) * reach;
      ctx.fillStyle = argb(GREEN, 0.28);
      ctx.beginPath();
      ctx.moveTo(a.x + nx, a.y + ny);
      ctx.lineTo(b.x + nx, b.y + ny);
      ctx.lineTo(b.x - nx, b.y - ny);
      ctx.lineTo(a.x - nx, a.y - ny);
      ctx.closePath();
      ctx.fill();
      line(ctx, argb(GREEN, 0.7), pt(a.x + nx, a.y + ny), pt(b.x + nx, b.y + ny), 2);
      line(ctx, argb(GREEN, 0.7), pt(a.x - nx, a.y - ny), pt(b.x - nx, b.y - ny), 2);
      ctx.setLineDash([28, 18]);
      line(ctx, argb(GREEN), a, b, 3);
      ctx.setLineDash([]);
    }
  }

  const lms = pose.landmarks;
  if (lms.length < 29) return;
  const visible = (i: number) => lms[i]!.visibility >= Math.fround(0.3);
  const base = baseColour ?? (pose.grade === 'PERFECT' ? GOLD : pose.grade === 'OK' ? YELLOW : GREY);
  const visibleBones = BONES.filter(([a, b]) => visible(a) && visible(b)).map(([a, b]) => [at(lms[a]!), at(lms[b]!)] as [P, P]);

  if (pose.aura > 0.02) {
    // the cheesy part: a pulsing gold glow, bigger the longer the form is held
    const pulse = 0.88 + 0.12 * Math.sin((nowMs / 1200) * 2 * Math.PI);
    const power = pose.aura * pulse;
    const grow = 1 + 1.2 * pose.streak;
    for (const [width, alpha] of AURA_LAYERS) {
      const a = Math.min(0.6, alpha * power * (1 + 0.5 * pose.streak));
      for (const [p, q] of visibleBones) line(ctx, argb(GOLD_GLOW, a), p, q, width * (0.45 + 0.55 * power) * grow, 'round');
    }
    for (const j of JOINTS) {
      // soft radial halos: bright gold in the middle, fading to nothing
      if (!visible(j)) continue;
      const c = at(lms[j]!);
      const r = 12 + 22 * power * grow;
      const g = radial(ctx, c, r, [argb(SPARKLE_GOLD, 0.55 * power), argb(GOLD_GLOW, 0.2 * power), 'rgb(0 0 0 / 0)']);
      if (g) circle(ctx, g, c, r);
    }
    drawSparkles(ctx, visibleBones, pose.aura, pose.streak, nowMs);
  }

  const palette: BonePalette = { ink: INK, fill: base, shine: 0xffffffff };
  drawBoneSkeleton(ctx, lms, at, pose.judgedSide, palette, yaw, pitch);
  drawFormDots(ctx, pose, at);
  if (pose.hipInZone === true) {
    const judgedHip = pose.judgedSide === 'L' ? 23 : 24;
    if (visible(judgedHip)) circle(ctx, argb(GREEN), at(lms[judgedHip]!), 9);
  }
}

/**
 * The ghost of [exercise]: a semi-transparent electric blue skeleton where the player is expected to be. It is drawn
 * into one layer so the bones do not show through each other, then faded to about a fifth of full strength.
 */
function drawTemplate(ctx: CanvasRenderingContext2D, exercise: Exercise, facingRight: boolean, ox: number, oy: number, w: number, h: number, strength: number) {
  const lms = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
  for (const [i, [x, y]] of exercise.template) lms[i] = landmark(facingRight ? 1 - x : x, y, 1);
  const layer = scratch(ctx.canvas.width, ctx.canvas.height);
  if (!layer) return;
  layer.setTransform(ctx.getTransform());
  drawBoneSkeleton(layer, lms, (l) => pt(ox + l.x * w, oy + l.y * h), 'L', { ink: 0xffd6f4ff, fill: TEMPLATE_BLUE, shine: 0xffffffff });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = Math.min(1, Math.max(0, 0.2 * strength));
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

let scratchCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
/** An offscreen layer for drawing a group at one alpha (Compose's saveLayer). */
function scratch(w: number, h: number): CanvasRenderingContext2D | null {
  if (!scratchCanvas) {
    scratchCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  }
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  const ctx = scratchCanvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/**
 * The three form dots, shoulder, hip and knee on the side being judged, joined by a line: green while the thigh carries
 * straight on from the torso (a plank, or a knee plank), amber as it starts to bend, orange when it is bent as on all fours.
 */
function drawFormDots(ctx: CanvasRenderingContext2D, pose: PoseUi, at: (l: Landmark) => P) {
  const lms = pose.landmarks;
  if (lms.length < PoseIdx.COUNT || pose.grade === 'NO_BODY') return;
  const m = plankMetrics(lms, pose.aspect);
  if (!m || m.kneeLineDeg === null) return;
  const ids = m.side === 'L' ? [PoseIdx.L_SHOULDER, PoseIdx.L_HIP, PoseIdx.L_KNEE] : [PoseIdx.R_SHOULDER, PoseIdx.R_HIP, PoseIdx.R_KNEE];
  if (ids.some((i) => lms[i]!.visibility < Math.fround(0.3))) return;
  const tol = DEFAULT_TOLERANCES;
  const colour = m.kneeLineDeg >= tol.perfectKneeLineDeg ? IN_LINE : m.kneeLineDeg >= tol.okKneeLineDeg ? NEAR_LINE : OFF_LINE;
  const pts = ids.map((i) => at(lms[i]!));
  line(ctx, argb(colour, 0.85), pts[0]!, pts[1]!, 2.5, 'round');
  line(ctx, argb(colour, 0.85), pts[1]!, pts[2]!, 2.5, 'round');
  for (const p of pts) {
    circle(ctx, '#ffffff', p, 6.5);
    circle(ctx, argb(colour), p, 4.5);
  }
}

/** Small green corner marks on the edge of the camera frame, so it is clear where the motion capture works. */
function drawCaptureMarks(ctx: CanvasRenderingContext2D, left: number, top: number, width: number, height: number, alpha: number) {
  if (alpha <= 0.01) return;
  const c = argb(FRAME_GREEN, 0.9 * alpha);
  const arm = 24, sw = 3, inset = 4;
  const l = left + inset, t = top + inset, r = left + width - inset, b = top + height - inset;
  for (const [x, y, dx, dy] of [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]] as const) {
    line(ctx, c, pt(x, y), pt(x + dx * arm, y), sw, 'round');
    line(ctx, c, pt(x, y), pt(x, y + dy * arm), sw, 'round');
  }
}

/** A soft shadow under the body and darker spots under the hands, knees and feet, so it reads as lying on the grass. */
function drawGroundShadow(ctx: CanvasRenderingContext2D, pose: PoseUi, avatar: number, at: (x: number, y: number) => P) {
  const lms = pose.landmarks;
  if (lms.length < PoseIdx.COUNT) return;
  const p = (i: number): P | null => (lms[i]!.visibility >= Math.fround(0.3) ? at(lms[i]!.x, lms[i]!.y) : null);
  const some = (ids: number[]) => ids.map(p).filter((v): v is P => v !== null);
  const touching = some([13, 14, 15, 16, 25, 26, 27, 28]);
  const all = some([0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);
  if (!touching.length || !all.length) return;
  const ground = Math.max(...touching.map((v) => v.y)) + 7;
  const minX = Math.min(...all.map((v) => v.x));
  const maxX = Math.max(...all.map((v) => v.x));
  const cx = (minX + maxX) / 2;
  const half = (maxX - minX) / 2 + 14;
  oval(ctx, argb(0xff0a1a08, 0.32 * avatar), cx + 10 - half, ground - 9, 2 * half, 20);
  for (const v of some([15, 16, 27, 28])) oval(ctx, argb(0xff0a1a08, 0.55 * avatar), v.x - 17, ground - 6.5, 34, 13);
}

/** Per-overlay memory: which way the player faces on screen (the ghost turns to match once a body has been seen). */
export interface OverlayMemory {
  facingRight: boolean;
}

/**
 * Draws the green goal zone, then the skeleton, over the camera picture: the frame keeps the picture's shape, pinned
 * left (so the rest of a landscape screen is for the controls), and the pose maps into it. Once the start sequence has
 * turned the player into an avatar ([avatar] 0..1) the frame glides to the centre and the avatar turns with the phone,
 * standing on the grass. [templateAlpha] fades in the ghost of the exercise to get into.
 */
export function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  pose: PoseUi | null,
  mirror: boolean,
  avatar: number,
  view: WorldView,
  nowMs: number,
  templateAlpha: number,
  memory: OverlayMemory,
  exercise: Exercise = Exercises.PLANK,
) {
  const aspect = pose?.aspect ?? 4 / 3;
  const viewAspect = W / H;
  // the whole camera frame, like the live preview; the avatar lives inside this same frame, so the corner marks keep
  // meaning something once the camera has gone
  const w = viewAspect > aspect ? H * aspect : W;
  const h = viewAspect > aspect ? H : W / aspect;
  // pinned left while the camera shows; once the scene is up the frame (and the player in it) glides to the centre
  const ox = ((W - w) / 2) * Math.min(1, Math.max(0, avatar));
  const oy = 0;
  const at = (x: number, y: number) => pt(ox + (mirror ? 1 - x : x) * w, oy + y * h);
  drawCaptureMarks(ctx, ox, oy, w, h, 1);
  if (pose && pose.grade !== 'NO_BODY' && pose.landmarks.length >= PoseIdx.COUNT) {
    const nose = pose.landmarks[PoseIdx.NOSE]!;
    const hip = pose.landmarks[PoseIdx.L_HIP]!;
    if (nose.visibility > Math.fround(0.3) && hip.visibility > Math.fround(0.3)) {
      const nx = mirror ? 1 - nose.x : nose.x;
      const hx = mirror ? 1 - hip.x : hip.x;
      memory.facingRight = nx > hx;
    }
  }
  if (templateAlpha > 0.01 && avatar < 0.01) {
    drawTemplate(ctx, exercise, memory.facingRight, ox, oy, w, h, templateAlpha * (0.85 + 0.3 * (0.5 + 0.5 * Math.sin(nowMs / 700))));
  }
  if (!pose) return;
  // once it is an avatar it lives in the field: it turns with the phone like the scene does, and stands on the grass
  const pxDegX = W / (W > H ? 80 : 55);
  const pxDegY = H / (W > H ? 38 : 70);
  ctx.save();
  if (avatar > 0) {
    ctx.translate(W / 2, H / 2);
    ctx.rotate((view.roll * avatar * Math.PI) / 180);
    ctx.translate(-W / 2, -H / 2);
    ctx.translate(-view.yaw * pxDegX * avatar, view.pitch * pxDegY * avatar);
    drawGroundShadow(ctx, pose, avatar, at);
  }
  drawPoseScene(ctx, pose, nowMs, h, at);
  ctx.restore();
}
