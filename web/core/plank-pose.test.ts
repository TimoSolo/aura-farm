// Port of android/core/src/test/.../PlankPoseTest.kt (all its test classes), on the same rows and fixtures.
import { describe, expect, it } from 'vitest';
import { f32 } from './jvm.ts';
import { fixture } from './fixtures.testutil.ts';
import {
  gradePlank,
  gradeReading,
  landmark,
  plankMetrics,
  PoseIdx,
  readPlank,
  type Landmark,
} from './plank-pose.ts';
import { lockTarget } from './plank-target.ts';

type XY = [number, number];

/** 33 invisible landmarks: Landmark(0f, 0f, 0f). */
const blank = (): Landmark[] => Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));

describe('PlankPoseTest', () => {
  /** 33 invisible landmarks, with the given left-side points filled in. */
  function pose(s: XY, e: XY, h: XY, a: XY, vis = 1, left = true): Landmark[] {
    const l = blank();
    const [si, ei, hi, ai] = left ? [11, 13, 23, 27] : [12, 14, 24, 28];
    l[si!] = landmark(s[0], s[1], vis);
    l[ei!] = landmark(e[0], e[1], vis);
    l[hi!] = landmark(h[0], h[1], vis);
    l[ai!] = landmark(a[0], a[1], vis);
    return l;
  }

  const plankRight = pose([0.25, 0.5], [0.25, 0.62], [0.5, 0.54], [0.8, 0.58]);

  it('plankFacingRight', () => expect(readPlank(plankRight)).toBe('PLANK'));

  it('plankFacingLeftAndOnTheRightSideOfTheBody', () => {
    const mirrored = pose([0.75, 0.5], [0.75, 0.62], [0.5, 0.54], [0.2, 0.58], 1, false);
    expect(readPlank(mirrored)).toBe('PLANK');
  });

  it('standingIsNotAPlank', () => {
    expect(readPlank(pose([0.5, 0.2], [0.5, 0.35], [0.5, 0.5], [0.5, 0.9]))).toBe('NOT_PLANK');
  });

  it('lyingFlatWithoutPropUpIsNotAPlank', () => {
    expect(readPlank(pose([0.25, 0.6], [0.25, 0.6], [0.5, 0.6], [0.8, 0.6]))).toBe('NOT_PLANK');
  });

  it('pikedHipsAreNotAPlank', () => {
    expect(readPlank(pose([0.25, 0.55], [0.25, 0.65], [0.5, 0.35], [0.8, 0.58]))).toBe('NOT_PLANK');
  });

  it('saggingHipsAreNotAPlank', () => {
    expect(readPlank(pose([0.25, 0.5], [0.25, 0.62], [0.5, 0.75], [0.8, 0.58]))).toBe('NOT_PLANK');
  });

  it('lowVisibilityMeansNoBody', () => {
    expect(readPlank(pose([0.25, 0.5], [0.25, 0.62], [0.5, 0.54], [0.8, 0.58], 0.2))).toBe('NO_BODY');
  });

  it('tooFewLandmarksMeansNoBody', () => expect(readPlank([])).toBe('NO_BODY'));

  it('aspectRatioIsAccountedFor', () => {
    // In a portrait image (aspect 0.5) a shallow-looking line in normalised coords is steeper in reality.
    const steep = pose([0.4, 0.3], [0.4, 0.42], [0.5, 0.45], [0.6, 0.6]);
    expect(readPlank(steep, 0.5)).toBe('NOT_PLANK');
  });
});

describe('PlankMetricsTest', () => {
  it('metricsForAStraightPlank', () => {
    const l = blank();
    l[11] = landmark(0.25, 0.5);
    l[13] = landmark(0.25, 0.62);
    l[23] = landmark(0.5, 0.54);
    l[27] = landmark(0.8, 0.58);
    const m = plankMetrics(l)!;
    expect(m.side).toBe('L');
    expect(m.bodyAngleDeg).toBeLessThan(10);
    expect(m.hipAngleDeg).toBeGreaterThan(170);
    expect(m.elbowDropRatio).toBeGreaterThan(0.4);
    expect(m.elbowOffsetRatio).toBeCloseTo(0.0, 6);
  });

  it('nullWithoutEnoughLandmarks', () => expect(plankMetrics([])).toBeNull());
});

describe('MissingLegsTest', () => {
  function pose(ankleVis: number, kneeVis: number): Landmark[] {
    const l = blank();
    l[11] = landmark(0.25, 0.5);
    l[13] = landmark(0.25, 0.62);
    l[23] = landmark(0.5, 0.54);
    l[25] = landmark(0.65, 0.56, kneeVis);
    l[27] = landmark(0.8, 0.58, ankleVis);
    return l;
  }

  it('usesTheAnkleWhenVisible', () => {
    expect(plankMetrics(pose(1, 1))!.lower).toBe('A');
    expect(readPlank(pose(1, 1))).toBe('PLANK');
  });

  it('fallsBackToTheKneeWhenTheAnkleIsMissing', () => {
    expect(plankMetrics(pose(0.1, 0.9))!.lower).toBe('K');
    expect(readPlank(pose(0.1, 0.9))).toBe('PLANK');
  });

  it('fallsBackToTheTorsoWhenBothLegPointsAreMissing', () => {
    expect(plankMetrics(pose(0.1, 0.1))!.lower).toBe('H');
    expect(readPlank(pose(0.1, 0.1))).toBe('PLANK');
  });

  it('torsoOnlyStillRejectsAStandingBody', () => {
    const standing = pose(0, 0);
    standing[11] = landmark(0.5, 0.2);
    standing[13] = landmark(0.5, 0.35);
    standing[23] = landmark(0.5, 0.5);
    expect(readPlank(standing)).toBe('NOT_PLANK');
  });

  it('torsoOnlyStillNeedsTheArmProp', () => {
    const lying = pose(0, 0);
    lying[13] = landmark(0.25, 0.5); // elbow level with shoulder
    expect(readPlank(lying)).toBe('NOT_PLANK');
  });

  it('kneeFallbackStillRejectsPikedHips', () => {
    const piked = pose(0, 1);
    piked[23] = landmark(0.5, 0.3);
    expect(readPlank(piked)).toBe('NOT_PLANK');
  });
});

/** The log's right-side joints; the rest of the body is left invisible. */
function rightRow(sho: XY, elb: XY, hip: XY, kne: XY, ank: XY, vis: number): Landmark[] {
  const l = blank();
  l[PoseIdx.R_SHOULDER] = landmark(sho[0], sho[1], vis);
  l[PoseIdx.R_ELBOW] = landmark(elb[0], elb[1], vis);
  l[PoseIdx.R_HIP] = landmark(hip[0], hip[1], vis);
  l[PoseIdx.R_KNEE] = landmark(kne[0], kne[1], vis);
  l[PoseIdx.R_ANKLE] = landmark(ank[0], ank[1], vis);
  return l;
}

/** Rows lifted from a real phone log (front camera, portrait, loose jersey, legs out of frame). Aspect 0.75. */
describe('RealPhoneRowsTest', () => {
  const aspect = 0.75;

  // t=47705: a good plank mid-set. The legs are off the left edge (negative x) but MediaPipe is 64% sure where
  // they are, and the extrapolation looked right on screen. The hip angle reads 141 degrees: it used to fail the
  // 150 limit, and passes the tolerant 130.
  const goodPlankLegsOffFrame = rightRow([0.752, 0.523], [0.712, 0.732], [0.207, 0.605], [-0.092, 0.685], [-0.115, 0.481], 0.64);
  // t=6861: the loose jersey drags the elbow point up (elbow only 0.13 torso-lengths below the shoulder).
  const sleeveDraggedElbow = rightRow([0.834, 0.491], [0.683, 0.541], [0.327, 0.593], [-0.026, 0.68], [-0.263, 0.674], 0.5);
  // t=30266: hip angle read 148.5 against a 150 limit.
  const hipDipped = rightRow([0.84, 0.564], [0.668, 0.691], [0.298, 0.613], [-0.048, 0.719], [-0.067, 0.489], 0.55);
  // t=66330: starting to get up; the hips are lifting (hip angle ~117 degrees with the off-frame ankle).
  const gettingUp = rightRow([0.778, 0.531], [0.747, 0.751], [0.22, 0.438], [0.224, 0.804], [-0.061, 0.698], 0.74);
  // t=67707: standing facing the camera.
  const standing = rightRow([0.311, 0.106], [0.166, 0.234], [0.153, 0.489], [0.266, 0.741], [0.261, 0.809], 0.83);

  it('aConfidentOffFrameAnkleIsUsed', () => {
    const m = plankMetrics(goodPlankLegsOffFrame, aspect)!;
    expect(m.lower).toBe('A');
    expect(m.hipAngleDeg).toBeGreaterThanOrEqual(138);
    expect(m.hipAngleDeg).toBeLessThanOrEqual(145);
    expect(gradePlank(goodPlankLegsOffFrame, aspect)).toBe('OK');
  });

  it('aLessConfidentOffFrameAnkleFallsBackToTheTorso', () => {
    const unsure = goodPlankLegsOffFrame.map((l) => ({ ...l, visibility: l.visibility > 0 ? f32(0.4) : 0 }));
    expect(plankMetrics(unsure, aspect)!.lower).toBe('H');
    expect(readPlank(unsure, aspect)).toBe('PLANK');
  });

  it('anAnkleFarOutsideTheFrameIsNotTrusted', () => {
    const far = [...goodPlankLegsOffFrame];
    far[PoseIdx.R_ANKLE] = landmark(-0.9, 0.48, 0.9);
    far[PoseIdx.R_KNEE] = landmark(-0.7, 0.68, 0.9);
    expect(plankMetrics(far, aspect)!.lower).toBe('H');
  });

  it('anElbowDraggedByALooseSleeveStillCountsButIsNotPerfect', () => {
    expect(gradePlank(sleeveDraggedElbow, aspect)).toBe('OK');
  });

  it('aSlightHipDipStillCounts', () => expect(readPlank(hipDipped, aspect)).toBe('PLANK'));

  it('startingToGetUpIsNotAPlank', () => expect(readPlank(gettingUp, aspect)).toBe('NOT_PLANK'));

  it('standingIsNotAPlank', () => expect(readPlank(standing, aspect)).toBe('NOT_PLANK'));
});

describe('GradingTest', () => {
  function pose(hipY = 0.54, elbowY = 0.62, ankleY = 0.58): Landmark[] {
    const l = blank();
    l[11] = landmark(0.25, 0.5);
    l[13] = landmark(0.25, elbowY);
    l[23] = landmark(0.5, hipY);
    l[27] = landmark(0.8, ankleY);
    return l;
  }

  it('aCleanStraightPlankIsPerfect', () => expect(gradePlank(pose())).toBe('PERFECT'));

  it('aSaggingButTolerableHipIsOkNotPerfect', () => {
    // hip drops 0.12 below the shoulder-ankle line: roughly a 148 degree hip angle
    expect(gradePlank(pose(0.66))).toBe('OK');
  });

  it('aShallowElbowDropIsOk', () => expect(gradePlank(pose(undefined, 0.54))).toBe('OK'));

  it('aWobblingElbowStillGradesPerfectButLyingFlatDoesNot', () => {
    // elbow drop 0.24 of the torso length: the sleeve-wobble case from a real run (0.50f + 0.24f * 0.253f, in floats)
    expect(gradePlank(pose(undefined, f32(f32(0.5) + f32(f32(0.24) * f32(0.253)))))).toBe('PERFECT');
    // elbow level with the shoulder (lying flat, no prop) is not a plank at all
    expect(gradePlank(pose(undefined, 0.5))).toBe('NOT_PLANK');
  });

  it('veryBentIsNotAPlank', () => expect(gradePlank(pose(0.82))).toBe('NOT_PLANK'));

  it('gradeMapsToReading', () => {
    expect(gradeReading('PERFECT')).toBe('PLANK');
    expect(gradeReading('OK')).toBe('PLANK');
    expect(gradeReading('NOT_PLANK')).toBe('NOT_PLANK');
    expect(gradeReading('NO_BODY')).toBe('NO_BODY');
  });
});

/** Rows from a second real phone run (landscape, phone propped at a slight tilt: a straight plank read 12-17 degrees). */
describe('TiltedCameraTest', () => {
  const aspect = f32(4 / 3);
  // t=36082: body angle 12.6, hip 173.5, elbow drop 0.58. Used to be OK only because of the 12 degree body limit.
  const tiltedAnkle = rightRow([0.624, 0.53], [0.546, 0.816], [0.27, 0.666], [0.019, 0.746], [-0.168, 0.766], 0.52);

  it('aStraightPlankOnATiltedPhoneStillGradesPerfect', () => {
    const m = plankMetrics(tiltedAnkle, aspect)!;
    expect(m.bodyAngleDeg).toBeGreaterThan(12);
    expect(gradePlank(tiltedAnkle, aspect)).toBe('PERFECT');
  });

  it('theGradeDoesNotFlipWhenTheLegPointFlipsBetweenAnkleAndKnee', () => {
    const withKnee = [...tiltedAnkle];
    withKnee[PoseIdx.R_ANKLE] = landmark(0, 0, 0);
    expect(plankMetrics(withKnee, aspect)!.lower).toBe('K');
    expect(gradePlank(withKnee, aspect)).toBe(gradePlank(tiltedAnkle, aspect));
  });

  it('aPerfectPlankMustStayInTheGreenZone', () => {
    const target = lockTarget(tiltedAnkle, aspect)!;
    expect(gradePlank(tiltedAnkle, aspect, undefined, target)).toBe('PERFECT');
    // the hips lift well out of the zone, though the arms and the hip angle still look fine
    const lifted = [...tiltedAnkle];
    lifted[PoseIdx.R_HIP] = landmark(0.27, 0.5, 0.52);
    expect(gradePlank(lifted, aspect, undefined, target)).not.toBe('PERFECT');
  });
});

/** The hands-and-knees cheat, and the knee plank that is still a plank. */
describe('AllFoursTest', () => {
  function poseWithKnee(s: XY, e: XY, h: XY, k: XY, a: XY | null): Landmark[] {
    const l = blank();
    l[11] = landmark(s[0], s[1]);
    l[13] = landmark(e[0], e[1]);
    l[23] = landmark(h[0], h[1]);
    l[25] = landmark(k[0], k[1]);
    if (a) l[27] = landmark(a[0], a[1]);
    return l;
  }

  // On all fours the thigh hangs straight down from the hip. Measured to the ankle (which trails behind on the floor)
  // the hip angle still read about 130 degrees and the shoulder-to-ankle slope about 27, so it passed as a plank.
  const allFours = poseWithKnee([0.3, 0.5], [0.3, 0.64], [0.6, 0.5], [0.6, 0.76], [0.86, 0.78]);

  it('allFoursIsNotAPlank', () => expect(readPlank(allFours)).toBe('NOT_PLANK'));

  it('allFoursWithoutTheAnkleIsNotAPlank', () => {
    expect(readPlank(poseWithKnee([0.3, 0.5], [0.3, 0.64], [0.6, 0.5], [0.6, 0.76], null))).toBe('NOT_PLANK');
  });

  it('aKneePlankStillCounts', () => {
    // knees down, shins lifted behind: the shoulder, hip and knee stay in one line
    const kneePlank = poseWithKnee([0.25, 0.5], [0.25, 0.62], [0.5, 0.56], [0.68, 0.62], [0.78, 0.52]);
    expect(readPlank(kneePlank)).toBe('PLANK');
    expect(readPlank(poseWithKnee([0.25, 0.5], [0.25, 0.62], [0.5, 0.56], [0.68, 0.62], null))).toBe('PLANK');
  });

  it('aFullPlankWithAKneeOnTheLineStillCounts', () => {
    const full = poseWithKnee([0.25, 0.5], [0.25, 0.62], [0.5, 0.54], [0.65, 0.56], [0.8, 0.58]);
    expect(gradePlank(full)).toBe('PERFECT');
  });

  it('theKneeLineIsMeasuredAtTheHip', () => {
    const m = plankMetrics(allFours)!;
    expect(m.kneeLineDeg!).toBeLessThan(100); // thigh hangs down from the hip
    const noKnee = poseWithKnee([0.25, 0.5], [0.25, 0.62], [0.5, 0.54], [0.65, 0.56], [0.8, 0.58]);
    noKnee[25] = landmark(0, 0, 0);
    expect(plankMetrics(noKnee)!.kneeLineDeg).toBeNull(); // no knee seen: nothing to judge
  });
});

/**
 * Rows of a real 63 s front-camera run (app 0.5.17, before the knee check) in which the knees were on the floor for long
 * stretches yet nearly every frame graded PERFECT. Columns: the pose log's, up to the right ankle. The straight-legged
 * stretches (26-35 s, 46 s, 52 s) must stay perfect; the knees-down frames must not count.
 */
describe('KneesDownRunTest', () => {
  // nose, lsho, rsho, lelb, relb, lwri, rwri, lhip, rhip, lkne, rkne, lank, rank
  const ids = [PoseIdx.NOSE, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  const rows = fixture('knees_down_run.csv')
    .split('\n')
    .filter((l) => l.trim())
    .map((line) => {
      const f = line.split(',');
      const v = f.slice(14).map(Number);
      const lms = blank();
      ids.forEach((id, q) => (lms[id] = landmark(v[2 * q]!, v[2 * q + 1]!)));
      return { t: Number(f[0]), lms };
    });

  const grade = (t: number) => gradePlank(rows.find((r) => r.t === t)!.lms, f32(1.333));

  it('theStraightLeggedStretchesStayPerfect', () => {
    for (const t of [26753, 33006, 52790, 46636]) expect(grade(t), `t=${t}`).toBe('PERFECT');
  });

  it('kneesOnTheFloorFramesDoNotCount', () => {
    for (const t of [10259, 11604, 12664, 42361, 5727]) expect(grade(t), `t=${t}`).toBe('NOT_PLANK');
  });
});
