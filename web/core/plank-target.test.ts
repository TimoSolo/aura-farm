// Port of android/core/src/test/.../PlankTargetTest.kt.
import { describe, expect, it } from 'vitest';
import { f32 } from './jvm.ts';
import { landmark, PoseIdx, type Landmark } from './plank-pose.ts';
import { lockTarget, plankHip, plankTarget, targetContains, targetOffset } from './plank-target.ts';

function pose(hipY = 0.54, ankleVis = 1, kneeVis = 1): Landmark[] {
  const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
  l[11] = landmark(0.25, 0.5);
  l[13] = landmark(0.25, 0.62);
  l[23] = landmark(0.5, hipY);
  l[25] = landmark(0.65, 0.56, kneeVis);
  l[27] = landmark(0.8, 0.58, ankleVis);
  return l;
}

describe('PlankTargetTest', () => {
  it('targetRunsFromTheShoulderToTheAnkle', () => {
    const t = lockTarget(pose())!;
    expect(t.ax).toBe(f32(0.25));
    expect(t.ay).toBe(f32(0.5));
    expect(t.bx).toBe(f32(0.8));
    expect(t.by).toBe(f32(0.58));
    expect(t.halfWidth).toBeGreaterThan(f32(0.03));
  });

  it('aStraightPlanksHipIsInsideTheZone', () => {
    const p = pose();
    expect(targetContains(lockTarget(p)!, plankHip(p)!, 1)).toBe(true);
  });

  it('theZoneIsLockedFromTheIdealLineSoALaterSagLeavesIt', () => {
    const target = lockTarget(pose())!;
    expect(targetContains(target, plankHip(pose(0.75))!, 1)).toBe(false);
    expect(targetContains(target, plankHip(pose(0.3))!, 1)).toBe(false);
  });

  it('lockingWhileSaggingStillAimsAtTheStraightLine', () => {
    // the goal is the ideal line, not wherever the hip happens to be
    const sagging = pose(0.7);
    const target = lockTarget(sagging)!;
    expect(targetContains(target, plankHip(sagging)!, 1)).toBe(false);
    expect(target.by).toBe(f32(0.58));
  });

  it('usesTheKneeWhenTheAnkleIsMissing', () => {
    expect(lockTarget(pose(undefined, 0))!.bx).toBe(f32(0.65));
  });

  it('runsOnThroughTheHipWhenTheLegsAreOutOfFrame', () => {
    const p = pose(undefined, 0, 0);
    const t = lockTarget(p)!;
    expect(t.bx).toBeGreaterThan(0.5); // runs past the hip towards the legs
    expect(Math.abs(targetOffset(t, plankHip(p)!, 1))).toBeLessThanOrEqual(1e-4); // the hip is, by construction, on it
  });

  it('offsetUsesRealProportionsNotNormalisedOnes', () => {
    const t = plankTarget(0.2, 0.5, 0.8, 0.5, 0.1);
    const p = landmark(0.5, 0.55); // 0.05 image-heights off the line
    expect(targetOffset(t, p, 1.78)).toBeCloseTo(0.5, 4);
    expect(targetOffset(t, p, 0.75)).toBeCloseTo(0.5, 4); // a horizontal line: aspect doesn't change the vertical gap
    const steep = plankTarget(0.5, 0.2, 0.5, 0.8, 0.1);
    expect(targetOffset(steep, landmark(0.55, 0.5), 1.78)).toBeCloseTo((0.05 * 1.78) / 0.1, 4);
  });

  it('noBodyNoTarget', () => {
    expect(lockTarget([])).toBeNull();
    expect(lockTarget(pose())).not.toBeNull();
  });

  it('theTargetRemembersWhichSideItWasLockedFrom', () => {
    const l = pose();
    l[PoseIdx.R_SHOULDER] = landmark(0.25, 0.5, 0.2);
    expect(lockTarget(l)!.side).toBe('L');
  });

  it('theHipIsJudgedOnTheTargetsSideEvenIfTheBetterSeenSideFlips', () => {
    // locked from the left side; later the right side becomes the better-seen one and its hip sits elsewhere
    const target = lockTarget(pose())!;
    expect(target.side).toBe('L');
    const flipped = pose();
    flipped[PoseIdx.R_SHOULDER] = landmark(0.25, 0.5, 1);
    flipped[PoseIdx.R_ELBOW] = landmark(0.25, 0.62, 1);
    flipped[PoseIdx.R_HIP] = landmark(0.5, 0.8, 1);
    flipped[PoseIdx.R_ANKLE] = landmark(0.8, 0.58, 1);
    flipped[PoseIdx.L_SHOULDER] = landmark(0.25, 0.5, 0.6);
    expect(plankHip(flipped, undefined, target.side)!.y).toBe(f32(0.54)); // the left hip, not the right one at y=0.80
    expect(plankHip(flipped)!.y).toBe(f32(0.8)); // whereas the better-seen side is now the right
  });
});
