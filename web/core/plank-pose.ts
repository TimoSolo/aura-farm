// Port of android/core/.../PlankPose.kt. Keep the two in step: a threshold change is made in both, with its evidence
// in both comments (web/SPEC.md §4). Float arithmetic is rounded with f32 where the Kotlin works in Float (see jvm.ts).
import { f32, toDegrees } from './jvm.ts';
import { plankHip, targetOffset, type PlankTarget } from './plank-target.ts';

/** A pose landmark in image-normalised coordinates (0..1, y pointing down). All four values are 32-bit floats. */
/** [presence]: MediaPipe's separate per-joint score for "this joint is in the picture at all"; logged, not yet used to judge. */
export interface Landmark {
  readonly x: number;
  readonly y: number;
  readonly visibility: number;
  readonly presence: number;
}

/** Landmark(x, y, visibility = 1f, presence = 1f), with the values rounded to floats as Kotlin stores them. */
export function landmark(x: number, y: number, visibility = 1, presence = 1): Landmark {
  return { x: f32(x), y: f32(y), visibility: f32(visibility), presence: f32(presence) };
}

/** Indices into MediaPipe's 33-point pose model. */
export const PoseIdx = {
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_HIP: 23,
  R_HIP: 24,
  L_KNEE: 25,
  R_KNEE: 26,
  L_ANKLE: 27,
  R_ANKLE: 28,
  COUNT: 33,
} as const;

export type PoseReading = 'NO_BODY' | 'NOT_PLANK' | 'PLANK';

/** How good the plank looks: PERFECT is gold, OK is within tolerance (still a plank), NOT_PLANK is not. */
export type PlankGrade = 'NO_BODY' | 'NOT_PLANK' | 'OK' | 'PERFECT';

/** PlankGrade.reading */
export function gradeReading(grade: PlankGrade): PoseReading {
  return grade === 'NO_BODY' ? 'NO_BODY' : grade === 'NOT_PLANK' ? 'NOT_PLANK' : 'PLANK';
}

/**
 * Limits for "within tolerance" (OK) and "perfect". The OK limits are deliberately generous: they were tuned on a
 * real phone recording (front camera, loose jersey, legs partly out of frame) where a good plank wobbled around
 * a 155 degree hip angle with dips into the 130s and elbow points drifting about.
 */
export interface PlankTolerances {
  readonly minVisibility: number;
  /** A leg point outside the image is only trusted if MediaPipe is at least this sure of it... */
  readonly offFrameMinVisibility: number;
  /** ...and it is no further than this (in image widths/heights) beyond the edge. */
  readonly offFrameMargin: number;
  readonly okBodyDeg: number;
  readonly okHipDeg: number;
  readonly okElbowDrop: number;
  readonly okElbowOffset: number;
  readonly okKneeLineDeg: number;
  readonly perfectKneeLineDeg: number;
  readonly perfectHipDeg: number;
  readonly perfectElbowDrop: number;
  readonly perfectElbowOffset: number;
}

export const DEFAULT_TOLERANCES: PlankTolerances = Object.freeze({
  minVisibility: f32(0.3),
  offFrameMinVisibility: f32(0.5),
  offFrameMargin: f32(0.4),
  okBodyDeg: 28.0,
  okHipDeg: 130.0,
  okElbowDrop: 0.1,
  okElbowOffset: 0.9,
  // The thigh must carry on from the torso: shoulder-hip-knee. On all fours the thigh hangs straight down (about 90),
  // which the shoulder-hip-ankle angle hides because the shin trails out behind. A good plank read 150-180 here
  // in three real runs (0.4.2, 0.5.17, 0.5.22; the dips to 151-157 should not cost a perfect grade); frames with the knees
  // on the floor read 108-144, so one limit of 150 serves both. A knee plank with the thigh in
  // line with the torso is a straight line to the knee and passes.
  okKneeLineDeg: 150.0,
  perfectKneeLineDeg: 150.0,
  // PERFECT deliberately has no body-angle limit: that angle is measured against the camera's horizon, so a phone
  // propped at a slight tilt (one real run read a straight plank as 12-17 degrees) must not cost a perfect grade.
  // Perfect is about the shape of the body (straight hips, forearm propped) and staying in the green zone.
  perfectHipDeg: 160.0,
  // 0.30 originally; a real run showed single-frame dips to 0.20-0.29 (a sleeve moving the elbow landmark) on a
  // steady plank, each of which dented the aura. Lying flat reads about 0.0, so 0.20 still tells them apart.
  perfectElbowDrop: 0.2,
  perfectElbowOffset: 0.45,
});

/** PlankTolerances(...) with some limits changed; the float limits are rounded to floats as Kotlin stores them. */
export function tolerances(overrides: Partial<PlankTolerances> = {}): PlankTolerances {
  const t = { ...DEFAULT_TOLERANCES, ...overrides };
  return Object.freeze({
    ...t,
    minVisibility: f32(t.minVisibility),
    offFrameMinVisibility: f32(t.offFrameMinVisibility),
    offFrameMargin: f32(t.offFrameMargin),
  });
}

/** The numbers [gradePlank] decides on, so they can be logged and the thresholds tuned. */
export interface PlankMetrics {
  /** 'L' or 'R': the side of the body the camera sees best. */
  readonly side: 'L' | 'R';
  /**
   * The lowest body point that was visible enough, and inside the frame, to measure the body line to:
   * 'A' ankle, else 'K' knee, else 'H' hip only (legs out of frame; the line is then just the torso).
   */
  readonly lower: 'A' | 'K' | 'H';
  /** Angle of the shoulder-to-lower-point line above horizontal, degrees (0 = flat). */
  readonly bodyAngleDeg: number;
  /** Angle at the hip between shoulder and lower point, degrees (180 = perfectly straight; 180 when [lower] is 'H'). */
  readonly hipAngleDeg: number;
  /** How far the elbow sits below the shoulder, as a fraction of torso length. */
  readonly elbowDropRatio: number;
  /** How far the elbow is sideways of the shoulder, as a fraction of torso length. */
  readonly elbowOffsetRatio: number;
  /** Lowest visibility among the joints used. */
  readonly minVisibility: number;
  /**
   * Angle at the hip between shoulder and knee, degrees (180 = the thigh carries straight on from the torso), or null
   * when no knee can be seen. This is what separates a plank (or knee plank) from being on all fours.
   */
  readonly kneeLineDeg: number | null;
  /** Lowest MediaPipe presence among the joints used (logged as evidence; see PlankTracker on the cat). */
  readonly minPresence: number;
}

const FRAME_LO = f32(-0.02);
const FRAME_HI = f32(1.02);

function inFrame(l: Landmark): boolean {
  return l.x >= FRAME_LO && l.x <= FRAME_HI && l.y >= FRAME_LO && l.y <= FRAME_HI;
}

function within(l: Landmark, margin: number): boolean {
  const hi = f32(1 + margin);
  return l.x >= -margin && l.x <= hi && l.y >= -margin && l.y <= hi;
}

/** The joints a plank is judged on: the better-seen side of the body, with the lowest usable leg point. */
export interface PlankJoints {
  readonly left: boolean;
  readonly shoulder: Landmark;
  readonly elbow: Landmark;
  readonly hip: Landmark;
  /** 'A' ankle, 'K' knee, 'H' hip only. */
  readonly lowerCode: 'A' | 'K' | 'H';
  readonly lower: Landmark;
  /** The knee, when it can be seen, whichever leg point the body line is measured to. */
  readonly knee: Landmark | null;
}

export function pickJoints(
  landmarks: readonly Landmark[],
  minVisibility: number,
  offFrameMinVisibility: number = f32(0.5),
  offFrameMargin: number = f32(0.4),
): PlankJoints | null {
  if (landmarks.length < PoseIdx.COUNT) return null;
  const at = (i: number) => landmarks[i]!;
  const score = (sho: number, elb: number, hip: number, kne: number, ank: number) =>
    0 + at(sho).visibility + at(elb).visibility + at(hip).visibility + Math.max(at(kne).visibility, at(ank).visibility);
  const useLeft =
    score(PoseIdx.L_SHOULDER, PoseIdx.L_ELBOW, PoseIdx.L_HIP, PoseIdx.L_KNEE, PoseIdx.L_ANKLE) >=
    score(PoseIdx.R_SHOULDER, PoseIdx.R_ELBOW, PoseIdx.R_HIP, PoseIdx.R_KNEE, PoseIdx.R_ANKLE);
  const s = at(useLeft ? PoseIdx.L_SHOULDER : PoseIdx.R_SHOULDER);
  const e = at(useLeft ? PoseIdx.L_ELBOW : PoseIdx.R_ELBOW);
  const h = at(useLeft ? PoseIdx.L_HIP : PoseIdx.R_HIP);
  const knee = at(useLeft ? PoseIdx.L_KNEE : PoseIdx.R_KNEE);
  const ankle = at(useLeft ? PoseIdx.L_ANKLE : PoseIdx.R_ANKLE);
  const usable = (l: Landmark) =>
    (l.visibility >= minVisibility && inFrame(l)) || (l.visibility >= offFrameMinVisibility && within(l, offFrameMargin));
  const seenKnee = usable(knee) ? knee : null;
  const base = { left: useLeft, shoulder: s, elbow: e, hip: h, knee: seenKnee };
  if (usable(ankle)) return { ...base, lowerCode: 'A', lower: ankle };
  if (seenKnee !== null) return { ...base, lowerCode: 'K', lower: knee };
  return { ...base, lowerCode: 'H', lower: h, knee: null };
}

/**
 * Measures the better-seen side of the body, or null if there aren't enough landmarks.
 * Missing legs are tolerated: ankle if usable, else knee, else the hip alone. A leg point inside the image is usable
 * if it is visible enough. One beyond the edge is MediaPipe's extrapolation of where the leg must be: on a real phone
 * recording it was plausible but noisy, so it is only used when the model is fairly sure and it isn't far off-screen.
 */
export function plankMetrics(
  landmarks: readonly Landmark[],
  aspect = 1,
  minVisibility: number = f32(0.3),
  offFrameMinVisibility: number = f32(0.5),
  offFrameMargin: number = f32(0.4),
): PlankMetrics | null {
  const j = pickJoints(landmarks, minVisibility, offFrameMinVisibility, offFrameMargin);
  if (!j) return null;
  const a = f32(aspect);
  const s = j.shoulder;
  const e = j.elbow;
  const h = j.hip;
  const lowerPoint = j.lower;
  const px = (l: Landmark) => f32(l.x * a);
  const torso = Math.hypot(f32(px(s) - px(h)), f32(s.y - h.y));
  const bodyAngle = toDegrees(Math.atan2(Math.abs(f32(lowerPoint.y - s.y)), Math.abs(f32(px(lowerPoint) - px(s)))));
  const hipAngle = j.lowerCode === 'H' ? 180.0 : angleAt(px(h), h.y, px(s), s.y, px(lowerPoint), lowerPoint.y);
  const kneeLine = j.knee ? angleAt(px(h), h.y, px(s), s.y, px(j.knee), j.knee.y) : null;
  return {
    side: j.left ? 'L' : 'R',
    lower: j.lowerCode,
    bodyAngleDeg: bodyAngle,
    hipAngleDeg: hipAngle,
    elbowDropRatio: torso < 1e-6 ? 0.0 : f32(e.y - s.y) / torso,
    elbowOffsetRatio: torso < 1e-6 ? Number.MAX_VALUE : Math.abs(f32(px(e) - px(s))) / torso,
    minVisibility: Math.min(s.visibility, e.visibility, h.visibility, j.lowerCode === 'H' ? 1 : lowerPoint.visibility),
    kneeLineDeg: kneeLine,
    minPresence: Math.min(s.presence, e.presence, h.presence, j.lowerCode === 'H' ? 1 : lowerPoint.presence),
  };
}

/**
 * Grades already-measured [PlankMetrics] (visibility is checked by the caller). [targetOffset] is how far the hip is
 * from the green goal zone (1 = its edge); when given, a perfect plank must be inside the zone.
 */
export function gradeMetrics(
  m: PlankMetrics,
  tol: PlankTolerances = DEFAULT_TOLERANCES,
  targetOffset: number | null = null,
): PlankGrade {
  const ok =
    m.bodyAngleDeg <= tol.okBodyDeg &&
    m.hipAngleDeg >= tol.okHipDeg &&
    (m.kneeLineDeg === null || m.kneeLineDeg >= tol.okKneeLineDeg) &&
    m.elbowDropRatio >= tol.okElbowDrop &&
    m.elbowOffsetRatio <= tol.okElbowOffset;
  if (!ok) return 'NOT_PLANK';
  const perfect =
    m.hipAngleDeg >= tol.perfectHipDeg &&
    (m.kneeLineDeg === null || m.kneeLineDeg >= tol.perfectKneeLineDeg) &&
    m.elbowDropRatio >= tol.perfectElbowDrop &&
    m.elbowOffsetRatio <= tol.perfectElbowOffset &&
    (targetOffset === null || targetOffset <= 1);
  return perfect ? 'PERFECT' : 'OK';
}

/**
 * Is this a side-on plank, and how good? Uses whichever side of the body the camera sees best. With a [target] (the green
 * goal zone), a perfect plank must also keep its hip inside it.
 *  - the shoulder-to-ankle line is near horizontal (to the knee, or just the hip, when the legs are out of frame),
 *  - the body is straight at the hip (no sagging or piking),
 *  - the upper arm props the shoulder up: the elbow sits well below the shoulder, roughly underneath it.
 *    This is what tells a plank from simply lying on the floor.
 *
 * [aspect] is image width / height, so angles are measured in true proportions, not normalised ones.
 */
export function gradePlank(
  landmarks: readonly Landmark[],
  aspect = 1,
  tol: PlankTolerances = DEFAULT_TOLERANCES,
  target: PlankTarget | null = null,
): PlankGrade {
  const m = plankMetrics(landmarks, aspect, tol.minVisibility, tol.offFrameMinVisibility, tol.offFrameMargin);
  if (!m) return 'NO_BODY';
  if (m.minVisibility < tol.minVisibility) return 'NO_BODY';
  let offset: number | null = null;
  if (target) {
    const hip = plankHip(landmarks, tol, target.side);
    if (hip) offset = targetOffset(target, hip, aspect);
  }
  return gradeMetrics(m, tol, offset);
}

/** [gradePlank] collapsed to "is it a plank at all" (OK or PERFECT). */
export function readPlank(landmarks: readonly Landmark[], aspect = 1, tol: PlankTolerances = DEFAULT_TOLERANCES): PoseReading {
  return gradeReading(gradePlank(landmarks, aspect, tol));
}

/** Angle in degrees at vertex (vx, vy) between the rays to (ax, ay) and (bx, by). All six are floats. */
function angleAt(vx: number, vy: number, ax: number, ay: number, bx: number, by: number): number {
  const ux = f32(ax - vx);
  const uy = f32(ay - vy);
  const wx = f32(bx - vx);
  const wy = f32(by - vy);
  const denom = Math.hypot(ux, uy) * Math.hypot(wx, wy);
  if (denom < 1e-9) return 0.0;
  return toDegrees(Math.acos(Math.min(1, Math.max(-1, (ux * wx + uy * wy) / denom))));
}
