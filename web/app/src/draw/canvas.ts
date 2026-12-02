// Small helpers so the Compose drawing code ports line by line to canvas 2D. Sizes are CSS pixels: a Compose dp is drawn
// as one CSS pixel (the canvas is scaled by devicePixelRatio, as Compose scales dp by density).

export interface P {
  readonly x: number;
  readonly y: number;
}

export const pt = (x: number, y: number): P => ({ x, y });
export const add = (a: P, b: P): P => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: P, k: number): P => ({ x: a.x * k, y: a.y * k });
export const neg = (a: P): P => ({ x: -a.x, y: -a.y });
export const len = (a: P): number => Math.hypot(a.x, a.y);
export const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** A Compose Color(0xAARRGGBB) as a CSS colour, its alpha optionally replaced (Color.copy(alpha = ...)). */
export function argb(c: number, alpha?: number): string {
  const a = alpha ?? ((c >>> 24) & 0xff) / 255;
  return `rgb(${(c >>> 16) & 0xff} ${(c >>> 8) & 0xff} ${c & 0xff} / ${Math.min(1, Math.max(0, a)).toFixed(4)})`;
}

/** The alpha of a Compose colour, 0..1. */
export const alphaOf = (c: number) => ((c >>> 24) & 0xff) / 255;

export function line(ctx: CanvasRenderingContext2D, colour: string, a: P, b: P, width: number, cap: CanvasLineCap = 'butt') {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

export function circle(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, c: P, r: number) {
  if (!(r > 0)) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function oval(ctx: CanvasRenderingContext2D, fill: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  if (!(w > 0 && h > 0)) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Brush.radialGradient: colours evenly spaced from the centre to [r]. Null when [r] is not positive (a zero radius
 * crashed a phone once on Android; canvas throws on a negative one), so callers skip drawing.
 */
export function radial(ctx: CanvasRenderingContext2D, c: P, r: number, colours: string[]): CanvasGradient | null {
  if (!(r > 0) || !Number.isFinite(r)) return null;
  const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
  colours.forEach((col, i) => g.addColorStop(colours.length === 1 ? 0 : i / (colours.length - 1), col));
  return g;
}

/** Brush.verticalGradient from [startY] to [endY]. */
export function vertical(ctx: CanvasRenderingContext2D, startY: number, endY: number, colours: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, startY, 0, endY === startY ? startY + 1 : endY);
  colours.forEach((col, i) => g.addColorStop(colours.length === 1 ? 0 : i / (colours.length - 1), col));
  return g;
}

/** Rotates the drawing in [draw] by [degrees] (clockwise, as Compose's rotate) about [pivot]. */
export function rotated(ctx: CanvasRenderingContext2D, degrees: number, pivot: P, draw: () => void) {
  ctx.save();
  ctx.translate(pivot.x, pivot.y);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-pivot.x, -pivot.y);
  draw();
  ctx.restore();
}

/**
 * Makes [canvas]'s backing store match its CSS size times the pixel ratio (read live, every frame: web/SPEC.md §6) and
 * sets the transform so drawing is in CSS pixels. Returns the size in CSS pixels, or null when it has none yet.
 */
export function prepare(canvas: HTMLCanvasElement | null): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const dpr = window.devicePixelRatio || 1;
  const bw = Math.round(rect.width * dpr);
  const bh = Math.round(rect.height * dpr);
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  return { ctx, w: rect.width, h: rect.height };
}
