// Port of android/core/src/test/.../RecordedVideoReplayTest.kt.
import { describe, expect, it } from 'vitest';
import { fixture } from './fixtures.testutil.ts';
import { f32 } from './jvm.ts';
import { landmark, plankMetrics, PoseIdx, readPlank, type Landmark } from './plank-pose.ts';
import { PlankTracker } from './plank-tracker.ts';

/**
 * Replays real MediaPipe landmarks recorded from a side-on plank tutorial video:
 * plank from the start, a zoom shot where the ankle leaves the frame (~15.8-16.8s),
 * then he lifts his hips from ~27s and stands by ~29s.
 */
describe('RecordedVideoReplayTest', () => {
  const aspect = f32(f32(1920) / f32(1080));
  const joints = [11, 12, 13, 14, 23, 24, 25, 26, 27, 28];

  const frames: { tMs: number; landmarks: Landmark[] }[] = fixture('plank_video_landmarks.csv')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .slice(1)
    .map((line) => {
      const v = line.split(',');
      const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
      joints.forEach((idx, k) => (l[idx] = landmark(Number(v[1 + 3 * k]), Number(v[2 + 3 * k]), Number(v[3 + 3 * k]))));
      return { tMs: Number(v[0]), landmarks: l };
    });

  const warnings: number[] = [];

  function replay(): [number | null, number | null, number | null] {
    const tracker = new PlankTracker();
    let started: number | null = null;
    let ended: number | null = null;
    warnings.length = 0;
    for (const f of frames) {
      switch (tracker.update(f.tMs, readPlank(f.landmarks, aspect))) {
        case 'STARTED':
          started ??= f.tMs;
          break;
        case 'ENDED':
          ended ??= f.tMs;
          break;
        case 'WARNING':
          warnings.push(f.tMs);
          break;
      }
    }
    return [started, ended, tracker.lastEndedLostAtMs];
  }

  const between = (v: number, lo: number, hi: number, what: string) => {
    expect(v, what).toBeGreaterThanOrEqual(lo);
    expect(v, what).toBeLessThanOrEqual(hi);
  };

  it('readsThePlankFromTheFirstFrames', () => {
    const early = frames.filter((f) => f.tMs < 10_000);
    expect(early.every((f) => readPlank(f.landmarks, aspect) === 'PLANK')).toBe(true);
  });

  it('startsAfterTheHold', () => {
    const [started] = replay();
    expect(started).not.toBeNull();
    between(started!, 1_000, 2_200, 'started');
  });

  it('theZoomShotStillReadsAsAPlankWithoutAnkles', () => {
    // ~12-17s: zoomed in, legs out of frame. Previously a second of NO_BODY; now measured from the torso.
    const zoom = frames.filter((f) => f.tMs >= 13_000 && f.tMs <= 16_500);
    expect(zoom.length).toBeGreaterThan(0);
    expect(zoom.some((f) => plankMetrics(f.landmarks, aspect)!.lower !== 'A')).toBe(true);
    expect(zoom.every((f) => readPlank(f.landmarks, aspect) === 'PLANK')).toBe(true);
  });

  it('theZoomShotDoesNotEndThePlank', () => {
    // ankle out of frame at ~15.8-16.8s reads as NO_BODY; the grace period must absorb it
    const [, ended] = replay();
    expect(ended === null || ended > 26_000, `ended at ${ended}`).toBe(true);
  });

  it('endsSoonAfterGettingUp', () => {
    const [, ended, lostAt] = replay();
    expect(ended).not.toBeNull();
    expect(lostAt).not.toBeNull();
    // the slow hip-lift (from ~26s) is noticed when the thigh stops carrying on from the torso (knee line check),
    // about a second before the shoulder-to-ankle line moves
    between(lostAt!, 26_000, 29_000, 'lapse began');
    between(ended!, 29_500, 32_500, 'ended');
    expect(ended! - lostAt!).toBeGreaterThanOrEqual(3_000);
  });

  it('warnsOnceWhenGettingUpAndNeverDuringThePlank', () => {
    replay();
    expect(warnings).toHaveLength(1);
    between(warnings[0]!, 27_500, 30_500, 'warned');
  });
});
