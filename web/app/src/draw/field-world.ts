// Port of the drawing half of android/app/.../FieldWorld.kt: the stages of the start sequence, the "looking for you"
// overlay, and the farm field steered by the phone. (The sensor half is session/world-view.ts.)
import type { WorldView } from '../session/world-view.ts';
import { argb, circle, oval, pt, radial, rotated, vertical } from './canvas.ts';
import { rnd } from './rnd.ts';

// ---- the stages of the start sequence, from one progress number ----

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);

/** progress 0 = looking for you, 0.2 = found, then the camera bounces and zooms away, and 1 = just the avatar in the field. */
export class StartStages {
  /** 0..1: the frame has locked on (turned green). */
  readonly found: number;
  /** The camera picture's scale: a dip, a pop, then a fast zoom at the viewer. */
  readonly cameraScale: number;
  readonly cameraAlpha: number;
  /** The dark layer, dashed frame and crosshair. */
  readonly overlayAlpha: number;
  readonly worldAlpha: number;
  /** 0..1: the skeleton has become part of the world (follows the phone's orientation). */
  readonly avatar: number;

  constructor(progress: number) {
    this.found = clamp01(progress / 0.12);
    const u = clamp01((progress - 0.18) / 0.4);
    this.cameraScale =
      progress < 0.18
        ? 1
        : u < 0.22
          ? 1 - 0.07 * easeOut(u / 0.22)
          : u < 0.45
            ? 0.93 + 0.17 * easeOut((u - 0.22) / 0.23)
            : 1.1 + 4.9 * Math.pow(clamp01((u - 0.45) / 0.55), 2.2);
    this.cameraAlpha = 1 - clamp01((progress - 0.3) / 0.22);
    this.overlayAlpha = 1 - clamp01((progress - 0.16) / 0.14);
    this.worldAlpha = clamp01((progress - 0.28) / 0.25);
    this.avatar = clamp01((progress - 0.4) / 0.4);
  }
}

const FOUND = 0xff5fd078;

function lerpColour(a: number, b: number, f: number): string {
  const ch = (c: number, s: number) => (c >>> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * f);
  return `rgb(${m(16)} ${m(8)} ${m(0)}`;
}

/**
 * The dark layer over the camera while it looks for you: a dashed rounded frame and crosshair in the middle, and
 * everything outside the frame fading quickly to black. The frame turns solid green when [found] reaches 1.
 * Drawn on a canvas of its own, as Compose draws it offscreen: the hole is cut with destination-out.
 */
export function drawPositionOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, found: number, nowSec: number, frameAspect = 4 / 3) {
  // the camera frame is pinned top-left; the dashed target sits in the middle of it
  const frameW = w / h > frameAspect ? h * frameAspect : w;
  const frameH = w / h > frameAspect ? h : w / frameAspect;
  const fw = frameW * 0.78;
  const fh = frameH * 0.5;
  const tl = pt((frameW - fw) / 2, (frameH - fh) / 2 + frameH * 0.04);
  const radius = Math.min(fw, fh) * 0.16;
  // the dark layer, with a feathered hole where the frame is
  ctx.fillStyle = 'rgb(0 0 0 / 0.42)'; // a viewfinder: the picture shows across the whole screen, a little dimmed
  ctx.fillRect(0, 0, w, h);
  const steps = 18;
  const feather = Math.min(w, h) * 0.05;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i <= steps; i++) {
    const grow = feather * (1 - i / steps);
    ctx.fillStyle = `rgb(0 0 0 / ${(0.9 / (steps + 1)) * 1.6})`;
    ctx.beginPath();
    ctx.roundRect(tl.x - grow, tl.y - grow, fw + 2 * grow, fh + 2 * grow, radius + grow);
    ctx.fill();
  }
  ctx.restore();
  const colour = (alpha: number) => lerpColour(0xffffffff, FOUND, found) + ` / ${alpha})`;
  const stroke = 2.5;
  const dash = 9;
  const pulse = 1 + 0.035 * Math.sin(found * Math.PI);
  ctx.save();
  const cx = tl.x + fw / 2;
  const cy = tl.y + fh / 2;
  ctx.translate(cx, cy);
  ctx.scale(pulse, pulse);
  ctx.translate(-cx, -cy);
  ctx.strokeStyle = colour(0.92);
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  if (found < 0.5) {
    ctx.setLineDash([dash, dash * 0.9]);
    ctx.lineDashOffset = -((nowSec * 18) % (dash * 1.9));
  }
  ctx.beginPath();
  ctx.roundRect(tl.x, tl.y, fw, fh, radius);
  ctx.stroke();
  ctx.setLineDash([]);
  const gap = 8;
  const arm = 14;
  ctx.strokeStyle = colour(0.6 + 0.35 * found);
  ctx.beginPath();
  ctx.moveTo(cx, cy - gap - arm);
  ctx.lineTo(cx, cy - gap);
  ctx.moveTo(cx, cy + gap);
  ctx.lineTo(cx, cy + gap + arm);
  ctx.moveTo(cx - gap - arm, cy);
  ctx.lineTo(cx - gap, cy);
  ctx.moveTo(cx + gap, cy);
  ctx.lineTo(cx + gap + arm, cy);
  ctx.stroke();
  ctx.restore();
}

// ---- the field ----

const WORLD_PERIOD = 2600;
const N_TREES = 30;
const TREE_X = Array.from({ length: N_TREES }, (_, i) => rnd(i * 7 + 1) * WORLD_PERIOD);
const TREE_D = Array.from({ length: N_TREES }, (_, i) => 0.35 + 0.6 * rnd(i * 7 + 2));
const TREE_S = Array.from({ length: N_TREES }, (_, i) => 0.7 + 0.6 * rnd(i * 7 + 3));
const TREE_K = Array.from({ length: N_TREES }, (_, i) => rnd(i * 7 + 4));
const TREE_ORDER = [...TREE_D.keys()].sort((a, b) => TREE_D[a]! - TREE_D[b]!);
const FIELD_PALETTE = [0xffe0c15f, 0xff8fb85a, 0xffc9a64a, 0xff6ea24e, 0xffa8794a, 0xff9bc26a];
const TREE_GREENS = [0xff3f7a36, 0xff4e8a3a, 0xff356a30];
const CLOUD_PUFFS: [number, number, number][] = [[0, 0, 46], [40, 8, 36], [-38, 10, 32], [12, -14, 34]];
const TREE_PUFFS: [number, number, number][] = [[0, -0.62, 0.3], [-0.18, -0.5, 0.22], [0.18, -0.5, 0.22], [0, -0.8, 0.22]];

function rect(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
}

/**
 * A field with a barn, trees and crops under a daytime sky, steered by the phone's [view]: yaw pans it (near things
 * move more than far ones), pitch moves the horizon, roll tilts it. Everything is sized from the canvas so it works
 * in either orientation.
 */
export function drawFieldWorld(ctx: CanvasRenderingContext2D, w: number, h: number, view: WorldView, nowSec: number) {
  const k = h / 680; // the scene was drawn for a 680-pixel-high canvas
  const hfov = w > h ? 80 : 55;
  const vfov = w > h ? 38 : 70;
  const pxDegX = w / hfov;
  const pxDegY = h / vfov;
  const yawPx = view.yaw * pxDegX;
  const hz = h * 0.36 + view.pitch * pxDegY;
  const P = WORLD_PERIOD * k;
  const sx = (x: number, d: number) => ((((x * k - yawPx * d) % P) + P) % P) - 320 * k;
  rotated(ctx, view.roll, pt(w / 2, h / 2), () => {
    // sky and sun
    rect(ctx, vertical(ctx, hz - h * 0.75, hz, [argb(0xff3b6db4), argb(0xff9cc4ea), argb(0xffffe3b0)]), -w, -2 * h, 3 * w, hz + 2 * h);
    const sunX = sx(WORLD_PERIOD * 0.6, 0.04);
    const sunY = hz - h * 0.1;
    const sun = radial(ctx, pt(sunX, sunY), 260 * k, [argb(0xf2fff0be), argb(0x80ffe196), argb(0x00ffe196)]);
    if (sun) circle(ctx, sun, pt(sunX, sunY), 260 * k);
    for (let i = 0; i < 10; i++) {
      const d = 0.05 + 0.08 * rnd(i * 5 + 12);
      const cx = sx(rnd(i * 5 + 9) * WORLD_PERIOD + nowSec * 14 * d, d);
      const cy = hz - h * (0.12 + (0.04 + 0.2 * rnd(i * 5 + 10)) * 1.4);
      const s = (0.7 + rnd(i * 5 + 11)) * k;
      for (const [dx, dy, r] of CLOUD_PUFFS) {
        oval(ctx, 'rgb(255 255 255 / 0.88)', cx + dx * s - r * s * 1.5, cy + dy * s - r * s * 0.8, r * s * 3, r * s * 1.6);
      }
    }
    // far hills
    const hill = (y: number, col: number, amp: number, d: number, ph: number) => {
      ctx.beginPath();
      ctx.moveTo(-w, hz + 30 * k);
      for (let x = -w; x <= 2 * w; x += 24 * k) {
        ctx.lineTo(
          x,
          hz - y * k - amp * k * Math.sin((x - yawPx * d) / (130 * k) + ph) - amp * k * 0.5 * Math.sin((x - yawPx * d) / (53 * k) + ph * 2),
        );
      }
      ctx.lineTo(2 * w, hz + 30 * k);
      ctx.closePath();
      ctx.fillStyle = argb(col);
      ctx.fill();
    };
    hill(14, 0xff8fa9c8, 22, 0.12, 0);
    hill(4, 0xff6f9a86, 16, 0.22, 2);
    // fields: bands that widen towards you, a patchwork of crops with rows
    let yPrev = hz;
    const bands = 9;
    for (let i = 0; i < bands; i++) {
      const y1 = hz + h * 0.5 * Math.pow((i + 1) / bands, 1.7);
      const d = 0.22 + i * 0.09;
      const seg = 170 * k * (1 + i * 0.42);
      ctx.strokeStyle = argb(0x293c3214);
      ctx.lineWidth = 1.4;
      for (let x = -seg * 2; x < w + seg * 2; x += seg) {
        const gx = Math.floor((x + yawPx * d) / seg);
        const px = gx * seg - yawPx * d;
        const colour = FIELD_PALETTE[Math.min(FIELD_PALETTE.length - 1, Math.floor(rnd(gx * 13 + i * 7) * FIELD_PALETTE.length))]!;
        rect(ctx, argb(colour), px, yPrev, seg + 1, y1 - yPrev + 1);
        ctx.beginPath();
        for (let r = 0; r < seg; r += (14 + i * 3) * k) {
          ctx.moveTo(px + r, yPrev);
          ctx.lineTo(px + r, y1);
        }
        ctx.stroke();
      }
      yPrev = y1;
    }
    // the barn
    const bw = 250 * k;
    const bx = sx(WORLD_PERIOD * 0.3, 0.5);
    const by = hz + 8 * k;
    const bh = bw * 0.52;
    rect(ctx, argb(0xff8c2a22), bx - bw / 2, by - bh, bw, bh);
    const roof = new Path2D();
    roof.moveTo(bx - bw / 2 - 10 * k, by - bh + 4 * k);
    roof.lineTo(bx - bw * 0.36, by - bh - bh * 0.34);
    roof.lineTo(bx, by - bh - bh * 0.5);
    roof.lineTo(bx + bw * 0.36, by - bh - bh * 0.34);
    roof.lineTo(bx + bw / 2 + 10 * k, by - bh + 4 * k);
    roof.closePath();
    ctx.fillStyle = argb(0xff6e1f19);
    ctx.fill(roof);
    ctx.strokeStyle = argb(0xfff4ead6);
    ctx.lineWidth = 4 * k;
    ctx.lineJoin = 'miter';
    ctx.stroke(roof);
    rect(ctx, argb(0xff4d1410), bx - 34 * k, by - bh * 0.78, 68 * k, bh * 0.78);
    ctx.lineWidth = 3.5 * k;
    ctx.strokeRect(bx - 34 * k, by - bh * 0.78, 68 * k, bh * 0.78);
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(bx - 34 * k, by - bh * 0.78);
    ctx.lineTo(bx + 34 * k, by);
    ctx.moveTo(bx + 34 * k, by - bh * 0.78);
    ctx.lineTo(bx - 34 * k, by);
    ctx.stroke();
    rect(ctx, argb(0xf2ffcd64), bx - 12 * k, by - bh - bh * 0.3, 24 * k, 20 * k);
    // trees, far to near
    for (const i of TREE_ORDER) {
      const x = sx(TREE_X[i]!, TREE_D[i]!);
      const y = hz + (10 + TREE_D[i]! * 46) * k;
      const th = (50 + 150 * TREE_D[i]!) * TREE_S[i]! * k;
      rect(ctx, argb(0xff5a3d22), x - th * 0.04, y - th * 0.42, th * 0.08, th * 0.42);
      const g = argb(TREE_GREENS[Math.min(2, Math.floor(TREE_K[i]! * 3))]!);
      for (const [dx, dy, r] of TREE_PUFFS) circle(ctx, g, pt(x + dx * th, y + dy * th), r * th);
      circle(ctx, argb(0x2effe696), pt(x + 0.08 * th, y - 0.66 * th), 0.18 * th);
    }
    // the grass in front, and a fence
    const fy = hz + h * 0.13;
    rect(ctx, vertical(ctx, fy, h * 1.2, [argb(0xff6aa046), argb(0xff2b5524)]), -w, fy, 3 * w, h * 1.2);
    const post = 84 * k;
    for (let fx = -100 * k; fx < w + 100 * k; fx += post) {
      const px = Math.floor((fx + yawPx) / post) * post - yawPx;
      rect(ctx, argb(0xffe9dfc8), px, fy - 40 * k, 9 * k, 52 * k);
    }
    rect(ctx, argb(0xffe9dfc8), -w, fy - 28 * k, 3 * w, 6 * k);
    rect(ctx, argb(0xffe9dfc8), -w, fy - 6 * k, 3 * w, 6 * k);
    rect(ctx, vertical(ctx, hz, hz + h * 0.2, [argb(0x47fff0c8), argb(0x00fff0c8)]), -w, hz, 3 * w, h * 0.2);
  });
  // keeps the gold skeleton the brightest thing
  rect(ctx, vertical(ctx, 0, h, [argb(0x0d000000), argb(0x1f000000), argb(0x73000000)]), 0, 0, w, h);
}

/** Draws the [scene] (the location a plank happens in) steered by [view]. New locations get a branch here. */
export function drawScene(ctx: CanvasRenderingContext2D, w: number, h: number, scene: 'farm', view: WorldView, nowSec: number) {
  switch (scene) {
    case 'farm':
      return drawFieldWorld(ctx, w, h, view, nowSec);
  }
}
