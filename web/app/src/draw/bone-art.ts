// Port of android/app/.../BoneArt.kt: the hand-inked skeleton, flat (2D) and solid (3D, turnable, with a skull placed from
// the measured ears and nose). Function for function, so a change on one side can be found on the other.
import type { Landmark } from '../../../core/index.ts';
import { add, argb, len, mid, mul, neg, pt, sub, type P } from './canvas.ts';
import { rnd } from './rnd.ts';

/** Ink, fill and highlight colours of a skeleton (Compose ARGB). The fill carries the grade (gold / yellow / grey). */
export interface BonePalette {
  readonly ink: number;
  readonly fill: number;
  readonly shine: number;
}

/** A closed, smooth, slightly organic outline through [pts] (quadratic curves between the midpoints). */
function smoothClosed(pts: P[]): Path2D {
  const n = pts.length;
  const path = new Path2D();
  const start = mid(pts[n - 1]!, pts[0]!);
  path.moveTo(start.x, start.y);
  for (let i = 0; i < n; i++) {
    const c = pts[i]!;
    const m = mid(c, pts[(i + 1) % n]!);
    path.quadraticCurveTo(c.x, c.y, m.x, m.y);
  }
  path.closePath();
  return path;
}

/** A lumpy ellipse: the knobs of the bones, the vertebrae, the cranium. */
function blob(c: P, rx: number, ry: number, angle: number, seed: number, n = 10): Path2D {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  return smoothClosed(
    Array.from({ length: n }, (_, i) => {
      const t = (2 * Math.PI * i) / n;
      const j = 0.9 + 0.2 * rnd(seed * 37 + i);
      const x = Math.cos(t) * rx * j;
      const y = Math.sin(t) * ry * j;
      return pt(c.x + x * ca - y * sa, c.y + x * sa + y * ca);
    }),
  );
}

/** A shaft that is wide at the ends and narrower in the middle, with hand-drawn wobble on both edges. */
function shaft(a: P, b: P, wEnd: number, wMid: number, seed: number): Path2D {
  const d = sub(b, a);
  const l = Math.max(len(d), 1);
  const u = mul(d, 1 / l);
  const n = pt(-u.y, u.x);
  const steps = 4;
  const width = (t: number) => wMid + (wEnd - wMid) * ((Math.cos(2 * Math.PI * t) + 1) / 2);
  const left = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return add(add(a, mul(d, t)), mul(n, width(t) * (0.92 + 0.16 * rnd(seed * 11 + i))));
  });
  const right = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return sub(add(a, mul(d, t)), mul(n, width(t) * (0.92 + 0.16 * rnd(seed * 13 + i + 50))));
  });
  return smoothClosed([...left, ...right.reverse()]);
}

/**
 * Draws all the parts with a thick ink stroke first, then fills them all: only the outer edge of the union keeps
 * the outline, which is how a hand-inked drawing looks (no lines crossing the inside of the bone).
 */
function inked(ctx: CanvasRenderingContext2D, parts: Path2D[], pal: BonePalette, alpha: number, inkW: number) {
  ctx.strokeStyle = argb(pal.ink, alpha);
  ctx.lineWidth = inkW * 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of parts) ctx.stroke(p);
  ctx.fillStyle = argb(pal.fill, alpha);
  for (const p of parts) ctx.fill(p);
}

function strokeLine(ctx: CanvasRenderingContext2D, colour: string, a: P, b: P, width: number) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** One long bone: a waisted shaft with a pair of knobs at each end, and a short highlight along it. */
function bone(ctx: CanvasRenderingContext2D, a: P, b: P, width: number, knob: number, seed: number, pal: BonePalette, alpha: number, inkW: number) {
  const d = sub(b, a);
  const l = len(d);
  if (l < 6) return;
  const u = mul(d, 1 / l);
  const n = pt(-u.y, u.x);
  const parts = [
    shaft(a, b, width * 0.85, width * 0.5, seed),
    blob(add(add(a, mul(n, knob * 0.55)), mul(u, knob * 0.2)), knob, knob * 0.9, 0, seed * 5 + 1),
    blob(add(sub(a, mul(n, knob * 0.55)), mul(u, knob * 0.2)), knob * 0.9, knob, 0, seed * 5 + 2),
    blob(sub(add(b, mul(n, knob * 0.55)), mul(u, knob * 0.2)), knob * 0.95, knob, 0, seed * 5 + 3),
    blob(sub(sub(b, mul(n, knob * 0.55)), mul(u, knob * 0.2)), knob, knob * 0.9, 0, seed * 5 + 4),
  ];
  inked(ctx, parts, pal, alpha, inkW);
  strokeLine(
    ctx,
    argb(pal.shine, alpha * 0.6),
    add(add(a, mul(d, 0.2)), mul(n, width * 0.15)),
    add(add(a, mul(d, 0.75)), mul(n, width * 0.15)),
    Math.max(width * 0.22, 1.5),
  );
}

/** A bone drawn as a plain thick line: an ink stroke with the fill colour on top. */
function thinBone(ctx: CanvasRenderingContext2D, a: P, b: P, width: number, pal: BonePalette, alpha: number, inkW: number) {
  const w = Math.max(width, 2.5);
  strokeLine(ctx, argb(pal.ink, alpha), a, b, w + inkW * 2);
  strokeLine(ctx, argb(pal.fill, alpha), a, b, w);
}

const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;

/**
 * The whole skeleton, hand-drawn: spine (vertebrae), ribs, pelvis, and for each arm a humerus with a radius
 * and ulna, and for each leg a femur with a tibia and fibula. The far side of the body is dimmer and thinner.
 * [at] maps a landmark to a screen position; joints below 0.3 visibility are left out.
 */
export function drawBoneSkeleton2D(
  ctx: CanvasRenderingContext2D,
  lms: readonly Landmark[],
  at: (l: Landmark) => P,
  judgedSide: 'L' | 'R' | null,
  pal: BonePalette,
) {
  const vis = (i: number) => (lms[i]?.visibility ?? 0) >= Math.fround(0.3);
  const pos = (i: number) => at(lms[i]!);
  const inkW = 2.2;

  const shoulders = [11, 12].filter(vis);
  const hips = [23, 24].filter(vis);
  const neck = shoulders.length ? shoulders.map(pos).reduce(mid) : null;
  const pelvis = hips.length ? hips.map(pos).reduce(mid) : null;
  const torso = neck && pelvis ? Math.max(len(sub(pelvis, neck)), 60) : 160;

  const farSide = judgedSide === 'L' ? 12 : judgedSide === 'R' ? 11 : -1; // the shoulder index of the far side
  const limb = (sho: number, elb: number, wri: number, hip: number, kne: number, ank: number, far: boolean, seed: number) => {
    const k = far ? 0.8 : 1;
    const alpha = far ? 0.6 : 1;
    const w = Math.max(torso * 0.035, 2.5) * k;
    const knob = Math.max(torso * 0.05, 4) * k;
    if (vis(sho) && vis(elb)) bone(ctx, pos(sho), pos(elb), w * 1.1, knob, seed, pal, alpha, inkW);
    if (vis(elb) && vis(wri)) {
      // radius and ulna: just two thin inked lines
      const e = pos(elb);
      const wr = pos(wri);
      const d = sub(wr, e);
      const l = Math.max(len(d), 1);
      const n = pt(-d.y / l, d.x / l);
      const o = w * 0.55;
      thinBone(ctx, add(e, mul(n, o)), add(wr, mul(n, o * 0.6)), w * 0.32, pal, alpha, inkW);
      thinBone(ctx, sub(e, mul(n, o)), sub(wr, mul(n, o * 0.6)), w * 0.32, pal, alpha, inkW);
    }
    if (vis(hip) && vis(kne)) bone(ctx, pos(hip), pos(kne), w * 1.4, knob * 1.2, seed + 3, pal, alpha, inkW); // femur
    if (vis(kne) && vis(ank)) {
      // tibia and fibula: the same simple lines
      const kn = pos(kne);
      const an = pos(ank);
      const d = sub(an, kn);
      const l = Math.max(len(d), 1);
      const n = pt(-d.y / l, d.x / l);
      thinBone(ctx, add(kn, mul(n, w * 0.5)), add(an, mul(n, w * 0.35)), w * 0.5, pal, alpha, inkW);
      thinBone(ctx, sub(kn, mul(n, w * 0.5)), sub(an, mul(n, w * 0.35)), w * 0.3, pal, alpha, inkW);
    }
  };

  // far side first, so the near side overlaps it
  const leftFar = farSide === 11;
  const rightFar = farSide === 12;
  if (leftFar) limb(11, 13, 15, 23, 25, 27, true, 100);
  if (rightFar) limb(12, 14, 16, 24, 26, 28, true, 200);

  if (neck && pelvis) {
    const axis = sub(pelvis, neck);
    const u = mul(axis, 1 / Math.max(len(axis), 1));
    const perp = pt(-u.y, u.x);
    // the ribs hang towards where the elbows are (towards the floor in a plank): that is the front of the body,
    // so the spine, seen from the side, runs along the opposite edge: the back
    const elbow = [13, 14].filter(vis).map(pos)[0];
    const side = elbow && dot(sub(elbow, neck), perp) < 0 ? neg(perp) : perp;
    const backOffset = mul(side, -torso * 0.13);
    const spineTop = add(neck, backOffset);
    const ribW = Math.max(torso * 0.022, 3);
    for (let k = 0; k < 5; k++) {
      const t = 0.1 + 0.1 * k;
      const p = add(spineTop, mul(axis, t));
      const reach = torso * (0.15 + 0.1 * Math.sin((Math.PI * (k + 0.5)) / 5)) + torso * 0.13; // round to the front
      const tip = add(add(p, mul(side, reach)), mul(u, torso * 0.05));
      const ctrl = sub(add(p, mul(side, reach * 0.95)), mul(u, torso * 0.01));
      const rib = new Path2D();
      rib.moveTo(p.x, p.y);
      rib.quadraticCurveTo(ctrl.x, ctrl.y, tip.x, tip.y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'miter';
      ctx.strokeStyle = argb(pal.ink);
      ctx.lineWidth = ribW + inkW * 2;
      ctx.stroke(rib);
      ctx.strokeStyle = argb(pal.fill);
      ctx.lineWidth = ribW;
      ctx.stroke(rib);
    }
    // vertebrae along the back, small at the neck and bigger towards the pelvis
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9;
      const c = add(spineTop, mul(axis, t));
      const r = torso * (0.028 + 0.03 * t);
      inked(ctx, [blob(c, r * 1.25, r, Math.atan2(u.y, u.x), 900 + i, 8)], pal, 1, inkW);
    }
    // pelvis: a flared bowl across the end of the spine
    const pc = add(pelvis, mul(backOffset, 0.5)); // the pelvis sits against the base of the spine
    const pp = (x: number, y: number) => add(add(pc, mul(u, x * torso)), mul(perp, y * torso));
    const pts = PELVIS.map(([x, y], i) => pp(x + (rnd(700 + i) - 0.5) * 0.012, y + (rnd(720 + i) - 0.5) * 0.012));
    inked(ctx, [smoothClosed(pts)], pal, 1, inkW);
    ctx.fillStyle = argb(pal.ink);
    ctx.fill(blob(pp(0.07, 0), torso * 0.03, torso * 0.04, 0, 760)); // the hole in the pelvis
  }

  if (!leftFar) limb(11, 13, 15, 23, 25, 27, false, 100);
  if (!rightFar) limb(12, 14, 16, 24, 26, 28, false, 200);
}

const PELVIS: [number, number][] = [
  [-0.06, -0.17], [0.0, -0.19], [0.06, -0.14], [0.12, -0.07], [0.14, 0], [0.12, 0.07],
  [0.06, 0.14], [0.0, 0.19], [-0.06, 0.17], [-0.02, 0.07], [-0.02, -0.07],
];

// ---- the 3D skeleton ------------------------------------------------------------------------------------------------
// A procedural model posed from the 2D joints: the left and right limbs sit at fixed depths either side of the body, so
// the whole thing can be turned (yaw about the vertical, pitch about the horizontal) and still look like a solid skeleton.

interface V3 {
  x: number;
  y: number;
  z: number;
}

/** The skull in profile, as (forward, down) in skull units: back of the head round the crown, brow, nose, teeth, chin, jaw. */
const SKULL: [number, number][] = [
  [-1.15, 0.1], [-1.0, -0.65], [-0.45, -1.05], [0.25, -1.1], [0.85, -0.8], [1.08, -0.45], [1.0, -0.1],
  [1.38, 0.28], [1.15, 0.5], [1.1, 0.78], [1.12, 0.98], [1.0, 1.2], [0.4, 1.25], [0.0, 1.0],
  [-0.15, 0.55], [-0.6, 0.5], [-1.1, 0.45],
];

/**
 * The whole skeleton, hand-drawn, in 3D: spine, ribs, sternum, collar bones, shoulder blades, pelvis, skull, and arm and
 * leg bones. [yaw] and [pitch] (radians) turn the view; 0, 0 is the plain side view. The head is placed from the ear and
 * nose (measured) when the near ear is visible, otherwise estimated from the nose alone. Parts further from the camera
 * are dimmer and drawn first. Falls back to the flat drawing when the shoulders or hips are missing.
 */
export function drawBoneSkeleton(
  ctx: CanvasRenderingContext2D,
  lms: readonly Landmark[],
  at: (l: Landmark) => P,
  judgedSide: 'L' | 'R' | null,
  pal: BonePalette,
  yaw = 0,
  pitch = 0,
) {
  const vis = (i: number) => (lms[i]?.visibility ?? 0) >= Math.fround(0.3);
  const pos = (i: number) => at(lms[i]!);
  const inkW = 2.2;
  const shoulders = [11, 12].filter(vis);
  const hips = [23, 24].filter(vis);
  if (!shoulders.length || !hips.length) return drawBoneSkeleton2D(ctx, lms, at, judgedSide, pal);
  const neck = shoulders.map(pos).reduce(mid);
  const pelvis = hips.map(pos).reduce(mid);
  const torso = Math.max(len(sub(pelvis, neck)), 60);

  const near = judgedSide ?? 'R';
  const zSign = (idx: number) => ((idx % 2 === 1) === (near === 'L') ? 1 : -1); // odd MediaPipe indices are the left side
  const hwS = torso * 0.17;
  const hwH = torso * 0.11;
  const depthOf = (idx: number) =>
    idx >= 23 && idx <= 28 ? zSign(idx) * hwH * (idx >= 27 ? 0.85 : 1) : idx >= 11 && idx <= 16 ? zSign(idx) * hwS : 0;
  const c = mid(neck, pelvis);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rot = (x: number, y: number, z: number): V3 => {
    const dx = x - c.x;
    const dy = y - c.y;
    const x1 = dx * cy + z * sy;
    const z1 = -dx * sy + z * cy;
    return { x: c.x + x1, y: c.y + dy * cp - z1 * sp, z: dy * sp + z1 * cp };
  };
  const rotP = (o: P, z: number) => rot(o.x, o.y, z);
  const xy = (v: V3): P => pt(v.x, v.y);
  const joint = (idx: number): V3 | null => (vis(idx) ? rotP(pos(idx), depthOf(idx)) : null);
  const fade = (z: number) => 0.6 + 0.4 * Math.min(1, Math.max(0, 0.5 + z / (torso * 0.45)));

  const prims: { z: number; draw: () => void }[] = [];
  const addPrim = (z: number, draw: () => void) => prims.push({ z, draw });
  const ww = Math.max(torso * 0.035, 2.5);
  const knob = Math.max(torso * 0.05, 4);

  // the arms and legs
  const limb = (sho: number, elb: number, wri: number, hip: number, kne: number, ank: number, seed: number) => {
    const s = joint(sho), e = joint(elb), h = joint(hip), k = joint(kne);
    const seg = (a: V3, b: V3, draw: (alpha: number) => void) => {
      const z = (a.z + b.z) / 2;
      addPrim(z, () => draw(fade(z)));
    };
    if (s && e) seg(s, e, (a) => bone(ctx, xy(s), xy(e), ww * 1.1, knob, seed, pal, a, inkW));
    const twin = (i0: number, i1: number, off: number, wA: number, wB: number) => {
      // two thin bones side by side in depth
      if (!vis(i0) || !vis(i1)) return;
      const p0 = pos(i0);
      const p1 = pos(i1);
      for (const [n, w] of [[1, wA], [-1, wB]] as const) {
        const p = rotP(p0, depthOf(i0) + n * off);
        const q = rotP(p1, depthOf(i1) + n * off * 0.6);
        const z = (p.z + q.z) / 2;
        addPrim(z, () => thinBone(ctx, xy(p), xy(q), w, pal, fade(z), inkW));
      }
    };
    twin(elb, wri, ww * 0.55, ww * 0.32, ww * 0.32);
    if (h && k) seg(h, k, (a) => bone(ctx, xy(h), xy(k), ww * 1.4, knob * 1.2, seed + 3, pal, a, inkW));
    twin(kne, ank, ww * 0.5, ww * 0.5, ww * 0.3);
  };
  limb(11, 13, 15, 23, 25, 27, 100);
  limb(12, 14, 16, 24, 26, 28, 200);

  // spine, ribs, breastbone, collar bones, shoulder blades
  const axis = sub(pelvis, neck);
  const u = mul(axis, 1 / Math.max(len(axis), 1));
  const perp = pt(-u.y, u.x);
  const elbow = [13, 14].filter(vis).map(pos)[0];
  const side = elbow && dot(sub(elbow, neck), perp) < 0 ? neg(perp) : perp;
  const backOff = mul(side, -torso * 0.13);
  const top = add(neck, backOff);
  const ribW = Math.max(torso * 0.022, 3);
  const spineAt = (t: number) => add(top, mul(axis, t));
  for (let k = 0; k < 5; k++) {
    const t = 0.1 + 0.1 * k;
    const p = spineAt(t);
    const bulge = Math.sin((Math.PI * (k + 0.5)) / 5);
    const reach = torso * (0.15 + 0.1 * bulge) + torso * 0.13;
    const rw = hwS * (0.8 + 0.25 * bulge);
    for (const sgn of [1, -1]) {
      const p1 = add(p, mul(side, reach * 0.3));
      const p2 = add(add(p, mul(side, reach * 0.85)), mul(u, torso * 0.03));
      const p3 = add(add(p, mul(side, reach)), mul(u, torso * 0.05));
      const pts = Array.from({ length: 9 }, (_, i) => {
        const f = i / 8, g = 1 - f;
        const b0 = g * g * g, b1 = 3 * g * g * f, b2 = 3 * g * f * f, b3 = f * f * f;
        return rot(
          b0 * p.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
          b0 * p.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
          b1 * sgn * rw * 0.95 + b2 * sgn * rw * 0.6,
        );
      });
      const z = pts.reduce((s, v) => s + v.z, 0) / pts.length;
      addPrim(z, () => {
        const a = fade(z);
        const path = new Path2D();
        path.moveTo(pts[0]!.x, pts[0]!.y);
        for (let i = 1; i < pts.length; i++) path.lineTo(pts[i]!.x, pts[i]!.y);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = argb(pal.ink, a);
        ctx.lineWidth = ribW + inkW * 2;
        ctx.stroke(path);
        ctx.strokeStyle = argb(pal.fill, a);
        ctx.lineWidth = ribW;
        ctx.stroke(path);
      });
    }
  }
  {
    // breastbone
    const a = rotP(add(spineAt(0.1), mul(side, torso * 0.28)), 0);
    const b = rotP(add(spineAt(0.5), mul(side, torso * 0.28)), 0);
    addPrim(a.z, () => thinBone(ctx, xy(a), xy(b), ribW * 1.4, pal, 1, inkW));
  }
  for (const idx of shoulders) {
    const s = pos(idx);
    const z = depthOf(idx);
    const a = rotP(add(neck, mul(backOff, 0.2)), 0);
    const b = rotP(s, z);
    const zz = (a.z + b.z) / 2;
    addPrim(zz, () => thinBone(ctx, xy(a), xy(b), ww * 0.35, pal, fade(zz), inkW)); // collar bone
    const sc = rotP(add(s, mul(backOff, 0.55)), z * 1.05);
    addPrim(sc.z, () =>
      inked(ctx, [blob(xy(sc), torso * 0.07, torso * 0.09, Math.atan2(u.y, u.x), 650 + (idx % 2) * 7, 8)], pal, fade(sc.z), inkW),
    ); // shoulder blade
  }
  for (let i = 0; i < 9; i++) {
    const t = (i + 0.5) / 9;
    const v = rotP(spineAt(t), 0);
    const r = torso * (0.028 + 0.03 * t);
    addPrim(v.z, () => inked(ctx, [blob(xy(v), r * 1.25, r, Math.atan2(u.y, u.x), 900 + i, 8)], pal, 1, inkW));
  }
  {
    // pelvis: two flared wings either side of the sacrum
    const pc = add(pelvis, mul(backOff, 0.5));
    const pp = (x: number, y: number) => add(add(pc, mul(u, x * torso)), mul(perp, y * torso));
    for (const sgn of [1, -1]) {
      const pts = PELVIS.map(([x, y], i) => xy(rotP(pp(x + (rnd(700 + i) - 0.5) * 0.012, y + (rnd(720 + i) - 0.5) * 0.012), sgn * hwH * 0.95)));
      const z = PELVIS.reduce((s, [x, y]) => s + rotP(pp(x, y), sgn * hwH * 0.95).z, 0) / PELVIS.length;
      addPrim(z, () => inked(ctx, [smoothClosed(pts)], pal, fade(z), inkW));
    }
    const sac = rotP(pc, 0);
    addPrim(sac.z, () => inked(ctx, [blob(xy(sac), torso * 0.05, torso * 0.1, Math.atan2(perp.y, perp.x), 770, 8)], pal, 1, inkW));
  }

  {
    // the skull: three plates of one profile stacked in depth, so it turns like a solid head
    const face0 = mul(u, -1);
    const nose = vis(0) ? pos(0) : null;
    const earIdx = near === 'L' ? 7 : 8;
    const ear = vis(earIdx) ? pos(earIdx) : vis(7) ? pos(7) : vis(8) ? pos(8) : null;
    let s = torso * 0.16;
    let face: P, chin: P, centre: P;
    if (nose && ear && len(sub(nose, ear)) > torso * 0.05) {
      // measured: the ear-to-nose line is the head axis; in the skull model the ear hole and nose tip are about 11 degrees apart
      const v = mul(sub(nose, ear), 1 / len(sub(nose, ear)));
      let pv = pt(-v.y, v.x);
      // the chin points down when looking ahead and back towards the body when looking down; judging it against
      // 'down' alone flips when the head hangs straight down, which turned the skull upside down
      const ref = add(side, u);
      if (dot(pv, ref) < 0) pv = neg(pv);
      const dl = 0.19;
      face = add(mul(v, Math.cos(dl)), mul(pv, Math.sin(dl)));
      chin = sub(mul(pv, Math.cos(dl)), mul(v, Math.sin(dl)));
      s = Math.min(torso * 0.17, Math.max(torso * 0.11, (1.6 * len(sub(nose, ear))) / 1.455));
      centre = sub(add(ear, mul(face, 0.05 * s)), mul(chin, 0.55 * s));
    } else {
      // estimated from the nose alone: how far below the neck line it sits tells how far the head hangs
      let phi = 1.45;
      if (nose) {
        const hv = sub(nose, neck);
        const dn = dot(hv, side);
        const fw = dot(hv, face0);
        phi = Math.min(1.9, Math.max(0.3, 0.87 + 1.5 * Math.atan2(dn, fw)));
      }
      face = add(mul(face0, Math.cos(phi)), mul(side, Math.sin(phi)));
      chin = sub(mul(side, Math.cos(phi)), mul(face0, Math.sin(phi)));
      const nd = nose ? len(sub(nose, neck)) : 0;
      centre =
        nose && nd >= torso * 0.1 && nd <= torso * 0.6
          ? sub(sub(nose, mul(face, s * 1.38)), mul(chin, s * 0.28))
          : add(add(neck, mul(face0, torso * 0.24)), mul(backOff, 0.2));
    }
    const sk = (f: number, d: number, z: number) => rotP(add(add(centre, mul(face, f * s)), mul(chin, d * s)), z);
    for (const z of [-0.42 * s, 0, 0.42 * s]) {
      const pts = SKULL.map(([f, d], i) => xy(sk(f + (rnd(850 + i) - 0.5) * 0.06, d + (rnd(870 + i) - 0.5) * 0.06, z)));
      const zz = sk(0, 0, z).z;
      addPrim(zz, () => {
        const a = fade(zz);
        inked(ctx, [smoothClosed(pts)], pal, a, inkW);
        if (z > 0) {
          // the near plate carries the features: eye socket, ear hole, nose hole, teeth
          const e = xy(sk(0.72, 0.05, z));
          const nh = xy(sk(1.2, 0.38, z));
          const eh = xy(sk(-0.05, 0.55, z));
          const t0 = xy(sk(1.08, 0.86, z));
          const t1 = xy(sk(0.5, 0.92, z));
          ctx.fillStyle = argb(pal.ink, a);
          ctx.fill(blob(e, s * 0.3, s * 0.34, 0, 830, 8));
          ctx.fill(blob(nh, s * 0.1, s * 0.14, 0, 840, 6));
          ctx.fill(blob(eh, s * 0.1, s * 0.1, 0, 850, 6));
          const tw = Math.max(1.2, s * 0.07);
          strokeLine(ctx, argb(pal.ink, a), t0, t1, tw);
          for (let k = 0; k <= 4; k++) {
            const p = add(t0, mul(sub(t1, t0), k / 4));
            strokeLine(ctx, argb(pal.ink, a), p, sub(p, mul(chin, s * 0.16)), tw);
          }
        }
      });
    }
  }
  prims.sort((a, b) => a.z - b.z).forEach((p) => p.draw());
}
