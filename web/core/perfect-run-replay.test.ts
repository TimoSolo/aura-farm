// Port of android/core/src/test/.../PerfectRunReplayTest.kt (both of its test classes).
import { describe, expect, it } from 'vitest';
import { AuraMeter } from './aura-meter.ts';
import { gradeReading, type PlankGrade } from './plank-pose.ts';
import { PlankTimeline } from './plank-timeline.ts';
import { PlankTracker, type TrackerEvent } from './plank-tracker.ts';

const between = (v: number, lo: number, hi: number, what: string) => {
  expect(v, what).toBeGreaterThanOrEqual(lo);
  expect(v, what).toBeLessThanOrEqual(hi);
};

/**
 * A real landscape run on a phone (build with the low-pass filter, tolerance, grades and green zone):
 * got into position, a 62 second plank graded PERFECT on every sampled row, then got up.
 * Replays that run's grade run-lengths (sampled at the log's ~4 Hz) through the tracker and aura.
 * Real timings from the log: STARTED 9.9s, WARNING 72.7s, ENDED 74.7s, plank back-dated to end at 71.7s (61.8s held).
 */
describe('PerfectRunReplayTest', () => {
  const stepMs = 265;

  function gradeAt(t: number): PlankGrade {
    if (t < 8_100) return 'NOT_PLANK'; // getting into position (portrait, then landscape)
    if (t < 9_000) return 'OK'; // 8.2s: in position, within tolerance
    if (t < 9_300) return 'PERFECT';
    if (t < 9_450) return 'OK'; // one blip at 9.26s
    if (t < 70_900) return 'PERFECT'; // the plank
    if (t < 71_700) return 'OK'; // hips start rising: the hip leaves the green zone
    return 'NOT_PLANK'; // up
  }

  const events: [number, TrackerEvent][] = [];
  const tracker = new PlankTracker();
  const aura = new AuraMeter();
  const auraAt = new Map<number, number>();
  for (let t = 0; t <= 76_000; t += stepMs) {
    const grade = gradeAt(t);
    const e = tracker.update(t, gradeReading(grade));
    if (e) events.push([t, e]);
    auraAt.set(t, aura.update(t, grade === 'PERFECT'));
  }

  const at = (e: TrackerEvent) => events.find((x) => x[1] === e)![0];
  const auraIn = (lo: number, hi: number) => [...auraAt].filter(([t]) => t >= lo && t <= hi).map(([, v]) => v);

  it('exactlyThreeEventsStartWarningEnd', () => {
    expect(events.map((e) => e[1])).toEqual(['STARTED', 'WARNING', 'ENDED']);
  });

  it('startsAboutASecondAfterGettingIntoPosition', () => between(at('STARTED'), 9_000, 10_800, 'started'));

  it('nothingFiresDuringTheWholePlank', () => {
    expect(events.filter(([t]) => t >= at('STARTED') + 1 && t <= 70_900)).toEqual([]);
  });

  it('theWarningAndEndComeAfterTheLapseNotBefore', () => {
    between(at('WARNING'), 72_000, 73_500, 'warning');
    between(at('ENDED'), 74_000, 75_500, 'ended');
    between(at('ENDED') - at('WARNING'), 1_500, 2_500, 'warning to end');
  });

  it('theEndIsBackDatedToWhenThePlankWasLastHeldAndEarnsTheEgg', () => {
    const lostAt = tracker.lastEndedLostAtMs!;
    between(lostAt, 71_000, 72_200, 'lapse began');
    const held = lostAt - at('STARTED');
    between(held, 60_000, 63_000, 'held');
    expect(new PlankTimeline().isComplete(held)).toBe(true); // reaches the 60s goal
  });

  it('theAuraBuildsToFullAndFadesAfterwards', () => {
    between(Math.max(...auraIn(10_000, 11_000)), 0.3, 0.7, 'aura at ~10.5s');
    expect(Math.min(...auraIn(19_000, 21_000))).toBeGreaterThan(0.95);
    expect(Math.min(...auraIn(40_000, 60_000))).toBeGreaterThan(0.99);
    expect(Math.max(...auraIn(74_000, 76_000))).toBeLessThan(0.05);
  });
});

/**
 * A second real landscape run: a 63s plank, PERFECT on ~94% of the sampled rows. The rest were isolated OK frames
 * (the elbow landmark wobbling) scattered through the plank, then the hips lifting at the end. The log's aura dipped
 * by only ~6% at each blip, which is one ~33ms camera frame, so the replay runs at camera frame rate with each blip
 * a single frame. The aura must ride through them and nothing may fire until the real lapse.
 */
describe('PerfectRunWithBlipsReplayTest', () => {
  const stepMs = 33;
  const blips = [39_900, 43_700, 49_200, 51_350, 56_500, 57_050, 64_050, 71_400, 71_650, 72_650];

  function gradeAt(t: number): PlankGrade {
    if (t < 8_100) return 'NOT_PLANK';
    if (t < 9_000) return 'OK';
    if (t < 73_100) return blips.some((b) => Math.floor(b / stepMs) === Math.floor(t / stepMs)) ? 'OK' : 'PERFECT';
    if (t < 73_900) return 'OK'; // the hips lift: out of the green zone, still planking
    return 'NOT_PLANK';
  }

  const events: [number, TrackerEvent][] = [];
  const tracker = new PlankTracker();
  const aura = new AuraMeter();
  let minAuraAfterBuildUp = 1;
  for (let t = 0; t <= 77_500; t += stepMs) {
    const g = gradeAt(t);
    const e = tracker.update(t, gradeReading(g));
    if (e) events.push([t, e]);
    const a = aura.update(t, g === 'PERFECT');
    if (t >= 20_000 && t <= 71_000) minAuraAfterBuildUp = Math.min(minAuraAfterBuildUp, a);
  }

  it('scatteredOkBlipsNeverRaiseAnEvent', () => {
    expect(events.map((e) => e[1])).toEqual(['STARTED', 'WARNING', 'ENDED']);
  });

  it('theAuraRidesThroughTheBlips', () => expect(minAuraAfterBuildUp).toBeGreaterThan(0.85));

  it('theEndIsBackDatedToTheLastHeldFrameAndEarnsTheEgg', () => {
    const lostAt = tracker.lastEndedLostAtMs!;
    const started = events.find((e) => e[1] === 'STARTED')![0];
    between(lostAt, 72_800, 74_200, 'lapse began');
    expect(new PlankTimeline().isComplete(lostAt - started)).toBe(true);
  });
});
