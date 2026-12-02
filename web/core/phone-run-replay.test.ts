// Port of android/core/src/test/.../PhoneRunReplayTest.kt.
import { beforeAll, describe, expect, it } from 'vitest';
import { fixture } from './fixtures.testutil.ts';
import type { PoseReading } from './plank-pose.ts';
import { PlankTracker, type TrackerEvent } from './plank-tracker.ts';

const between = (v: number, lo: number, hi: number, what: string) => {
  expect(v, what).toBeGreaterThanOrEqual(lo);
  expect(v, what).toBeLessThanOrEqual(hi);
};

/**
 * Replays the per-frame verdicts of a real phone run through the tracker. The original build (a "frames in a row"
 * debounce) split the first ~30s plank in two with a false end at 21.4s, and gave false warnings and a false end at
 * 63.0s into the second plank, while the person was visibly still planking. These verdicts are even from the old,
 * stricter detector, so this is a worst case for the filter.
 */
describe('PhoneRunReplayTest', () => {
  const events: { t: number; event: TrackerEvent }[] = [];
  const lapseStarts: number[] = [];

  beforeAll(() => {
    const lines = fixture('phone_run1_verdicts.csv')
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#'))
      .slice(1);
    let tracker = new PlankTracker();
    for (const line of lines) {
      const [t, c] = line.split(',') as [string, string];
      const reading: PoseReading = c === 'P' ? 'PLANK' : c === 'N' ? 'NOT_PLANK' : 'NO_BODY';
      const e = tracker.update(Number(t), reading);
      if (e) events.push({ t: Number(t), event: e });
      if (e === 'ENDED') {
        lapseStarts.push(tracker.lastEndedLostAtMs!);
        tracker = new PlankTracker();
      }
    }
  });

  const of = (e: TrackerEvent) => events.filter((x) => x.event === e).map((x) => x.t);

  it('theFirstPlankIsOneUnbrokenPlankOfAboutThirtySeconds', () => {
    const started = of('STARTED')[0]!;
    between(started, 4_000, 6_000, 'started');
    // no warning and no end anywhere while the plank is actually being held (the old build ended it at 21.4s)
    expect(events.filter((x) => x.event !== 'STARTED' && x.t >= started && x.t <= 33_000)).toEqual([]);
    between(lapseStarts[0]! - started, 26_000, 30_000, 'held');
  });

  it('theFirstPlankEndsAfterTheRealGetUpBackDatedToIt', () => {
    between(lapseStarts[0]!, 32_000, 33_500, 'lapse began');
    between(of('ENDED')[0]!, 35_000, 36_500, 'ended');
  });

  it('noFalseEndsDuringTheSecondPlank', () => {
    const second = of('STARTED')[1]!;
    between(second, 38_000, 46_000, 'second plank started');
    expect(of('ENDED')).toHaveLength(2); // exactly the two real get-ups
    between(lapseStarts[1]!, 65_000, 67_000, 'second plank ended (back-dated)');
    between(lapseStarts[1]! - second, 21_000, 25_000, 'held');
  });

  it('noWarningsWhileTheSecondPlankIsHeldExceptABriefStrictDetectorLapse', () => {
    const second = of('STARTED')[1]!;
    const warnings = of('WARNING').filter((t) => t >= second && t <= 66_000);
    // the old strict detector really did lose the plank for a moment at ~62.9s; the warning is silenced by
    // RECOVERED half a second later. Everything else in the plank is quiet.
    expect(warnings.length).toBeLessThanOrEqual(1);
    if (warnings.length) {
      expect(of('RECOVERED').some((t) => t >= warnings[0]! && t <= warnings[0]! + 1_500)).toBe(true);
    }
  });
});
