// Port of android/core/src/test/.../FramingTest.kt.
import { describe, expect, it } from 'vitest';
import { headOutOfFrame } from './framing.ts';
import { landmark, PoseIdx } from './plank-pose.ts';

function withNose(x: number, y: number) {
  const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0.5, 0.5));
  l[PoseIdx.NOSE] = landmark(x, y);
  return l;
}

describe('FramingTest', () => {
  it('aHeadInTheMiddleIsFine', () => expect(headOutOfFrame(withNose(0.5, 0.4))).toBe(false));

  it('aHeadBeyondTheEdgeIsOut', () => {
    expect(headOutOfFrame(withNose(1.057, 0.539))).toBe(true); // from the real phone log: nose x above 1
    expect(headOutOfFrame(withNose(-0.1, 0.5))).toBe(true);
    expect(headOutOfFrame(withNose(0.5, 1.2))).toBe(true);
  });

  it('aHeadPressedAgainstTheEdgeCountsAsOut', () => {
    expect(headOutOfFrame(withNose(0.99, 0.5))).toBe(true);
    expect(headOutOfFrame(withNose(0.5, 0.01))).toBe(true);
  });

  it('aHeadJustInsideTheMarginIsFine', () => expect(headOutOfFrame(withNose(0.93, 0.5))).toBe(false));

  it('noLandmarksNoHint', () => expect(headOutOfFrame([])).toBe(false));
});
