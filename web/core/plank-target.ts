// Port of android/core/.../PlankTarget.kt.
import { f32, FLOAT_MAX } from './jvm.ts';
import { DEFAULT_TOLERANCES, PoseIdx, pickJoints, type Landmark, type PlankTolerances } from './plank-pose.ts';

/**
 * The green goal zone: a corridor around the ideal straight body line, from the shoulder to the ankle (knee, or
 * straight on through the hip when the legs are out of frame). The yellow skeleton is meant to sit inside it:
 * a sagging or piking hip leaves the zone.
 *
 * Endpoints are normalised image coordinates; [halfWidth] is in image-height units (so it's aspect independent).
 * All five numbers are floats.
 */
export interface PlankTarget {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly halfWidth: number;
  /** 'L' or 'R': the side of the body it was locked from; the hip is judged on that same side. */
  readonly side: 'L' | 'R';
}

export function plankTarget(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfWidth: number,
  side: 'L' | 'R' = 'R',
): PlankTarget {
  return { ax: f32(ax), ay: f32(ay), bx: f32(bx), by: f32(by), halfWidth: f32(halfWidth), side };
}

/** Distance of [p] from the target line as a multiple of the half-width: 0 = on the line, 1 = the zone's edge. */
export function targetOffset(t: PlankTarget, p: Landmark, aspect: number): number {
  const a = f32(aspect);
  const x1 = f32(t.ax * a);
  const y1 = t.ay;
  const dx = f32(f32(t.bx * a) - x1);
  const dy = f32(t.by - y1);
  const len = f32(Math.hypot(dx, dy));
  if (len < f32(1e-6) || t.halfWidth < f32(1e-6)) return FLOAT_MAX;
  const cross = f32(f32(f32(f32(p.x * a) - x1) * dy) - f32(f32(p.y - y1) * dx));
  return f32(f32(Math.abs(cross) / len) / t.halfWidth);
}

export function targetContains(t: PlankTarget, p: Landmark, aspect: number): boolean {
  return targetOffset(t, p, aspect) <= 1;
}

/**
 * Locks a target from the current pose: the straight line from the shoulder to the lowest usable leg point.
 * With no usable leg point it runs from the shoulder straight through the hip and on. Null if no body.
 */
export function lockTarget(
  landmarks: readonly Landmark[],
  aspect = 1,
  tol: PlankTolerances = DEFAULT_TOLERANCES,
): PlankTarget | null {
  const j = pickJoints(landmarks, tol.minVisibility, tol.offFrameMinVisibility, tol.offFrameMargin);
  if (!j) return null;
  const s = j.shoulder;
  const h = j.hip;
  const torso = f32(Math.hypot(f32(f32(s.x - h.x) * f32(aspect)), f32(s.y - h.y)));
  if (torso < f32(1e-3)) return null;
  let bx: number;
  let by: number;
  if (j.lowerCode === 'H') {
    const k = f32(2.2); // on through the hip towards the legs that are out of frame
    bx = f32(s.x + f32(f32(h.x - s.x) * k));
    by = f32(s.y + f32(f32(h.y - s.y) * k));
  } else {
    bx = j.lower.x;
    by = j.lower.y;
  }
  return { ax: s.x, ay: s.y, bx, by, halfWidth: f32(f32(0.25) * torso), side: j.left ? 'L' : 'R' };
}

/**
 * The hip to judge against a [PlankTarget]. Pass the target's [side] so it is the same side the target was locked
 * from: the better-seen side can flip from frame to frame, and the two hips sit apart in the image, so judging the
 * other one made a steady plank look like it had left the zone. Falls back to the better-seen side's hip.
 */
export function plankHip(
  landmarks: readonly Landmark[],
  tol: PlankTolerances = DEFAULT_TOLERANCES,
  side: 'L' | 'R' | null = null,
): Landmark | null {
  if (landmarks.length < PoseIdx.COUNT) return null;
  if (side !== null) {
    const hip = landmarks[side === 'L' ? PoseIdx.L_HIP : PoseIdx.R_HIP]!;
    if (hip.visibility >= tol.minVisibility) return hip;
  }
  return pickJoints(landmarks, tol.minVisibility, tol.offFrameMinVisibility, tol.offFrameMargin)?.hip ?? null;
}
