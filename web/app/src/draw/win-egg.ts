// Port of drawWinEgg in android/app/.../WinBeat.kt.
import { argb, oval, pt, radial, circle } from './canvas.ts';
import { drawStar } from './pose-scene.ts';

/** The golden egg of the win beat at animation progress [t] (0..1) and clock [sec]: it pops in, glows and sparkles. */
export function drawWinEgg(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, sec: number) {
  const p = Math.min(1, Math.max(0, t / 0.2));
  // a pop with a little overshoot
  const s = 1 + 2.7 * (p - 1) * (p - 1) * (p - 1) + 1.7 * (p - 1) * (p - 1);
  const scale = (p < 1 ? Math.max(s, 0) : 1) * (1 + 0.025 * Math.sin(sec * 5));
  const cx = W / 2;
  const cy = H * 0.4;
  const h = H * 0.34 * scale;
  const w = h * 0.76;
  if (h < 2) return; // not popped in yet: a gradient with no radius threw on Android
  const glow = radial(ctx, pt(cx, cy), h * 1.5, [argb(0x99ffc107), argb(0x00ffc107)]);
  if (glow) circle(ctx, glow, pt(cx, cy), h * 1.5);
  const shell = radial(ctx, pt(cx - w * 0.2, cy - h * 0.25), h * 0.9, [argb(0xfffff3b0), argb(0xffffc107), argb(0xffd98e00)]);
  if (shell) oval(ctx, shell, cx - w / 2, cy - h / 2, w, h);
  // sparkles circling the egg
  if (p >= 1) {
    for (let i = 0; i < 8; i++) {
      const a = sec * 0.9 + (i * 2 * Math.PI) / 8;
      const r = h * (0.78 + 0.12 * Math.sin(sec * 3 + i));
      drawStar(ctx, pt(cx + Math.cos(a) * r * 1.05, cy + Math.sin(a) * r * 0.8), 6 + 4 * ((i + 1) % 3), argb(0xffffe082));
    }
  }
}
