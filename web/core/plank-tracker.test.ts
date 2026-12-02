// Port of android/core/src/test/.../PlankTrackerTest.kt (PlankTrackerTest and CatRunReplayTest).
import { describe, expect, it } from 'vitest';
import { fixture } from './fixtures.testutil.ts';
import type { PoseReading } from './plank-pose.ts';
import { PlankTracker, type TrackerEvent } from './plank-tracker.ts';

const PLANK: PoseReading = 'PLANK';
const NOT_PLANK: PoseReading = 'NOT_PLANK';

/** Frames arrive ~every 100ms here (the real camera is faster, which only smooths things further). */
class Run {
  readonly events: [number, TrackerEvent][] = [];
  constructor(readonly tracker = new PlankTracker()) {}

  feed(from: number, to: number, reading: PoseReading, step = 100) {
    for (let t = from; t <= to; t += step) {
      const e = this.tracker.update(t, reading);
      if (e) this.events.push([t, e]);
    }
  }

  feedPattern(from: number, to: number, reading: (i: number) => PoseReading, step = 100) {
    let i = 0;
    for (let t = from; t <= to; t += step) {
      const e = this.tracker.update(t, reading(i++));
      if (e) this.events.push([t, e]);
    }
  }

  feedOpen(from: number, to: number, reading: PoseReading, step = 100) {
    for (let t = from; t <= to; t += step) {
      const e = this.tracker.update(t, reading, true);
      if (e) this.events.push([t, e]);
    }
  }

  get kinds() {
    return this.events.map((e) => e[1]);
  }

  at(e: TrackerEvent) {
    return this.events.find((x) => x[1] === e)![0];
  }
}

const between = (v: number, lo: number, hi: number) => {
  expect(v).toBeGreaterThanOrEqual(lo);
  expect(v).toBeLessThanOrEqual(hi);
};

describe('PlankTrackerTest', () => {
  // --- starting ---

  it('startsAfterAHeldPlank', () => {
    const r = new Run();
    r.feed(0, 3_000, PLANK);
    expect(r.kinds).toEqual(['STARTED']);
    between(r.at('STARTED'), 800, 2_200);
    expect(r.tracker.active).toBe(true);
  });

  it('aBlipDoesNotStart', () => {
    const r = new Run();
    r.feed(0, 200, PLANK);
    r.feed(300, 5_000, NOT_PLANK);
    expect(r.events).toEqual([]);
    expect(r.tracker.active).toBe(false);
  });

  it('halfBadFramesWhileGettingIntoPositionDoNotStart', () => {
    const r = new Run();
    r.feedPattern(0, 10_000, (i) => (i % 2 === 0 ? PLANK : NOT_PLANK));
    expect(r.events).toEqual([]);
  });

  // --- the low-pass filter: scattered bad frames inside a plank ---

  it('aThirdOfFramesBeingBadNeverEndsAPlank', () => {
    // the real-phone failure: a good plank with scattered NOT_PLANK frames kept "restarting" a lapse
    const r = new Run();
    r.feed(0, 1_500, PLANK);
    r.feedPattern(1_600, 60_000, (i) => (i % 3 === 0 ? NOT_PLANK : PLANK));
    expect(r.kinds).toEqual(['STARTED']);
    expect(r.tracker.active).toBe(true);
  });

  it('clustersOfBadFramesUnderAHalfSecondAreIgnored', () => {
    const r = new Run();
    r.feed(0, 1_500, PLANK);
    for (let k = 0; k < 20; k++) {
      // every 2s: 0.4s of bad frames
      const t0 = 2_000 + k * 2_000;
      r.feed(t0, t0 + 400, NOT_PLANK);
      r.feed(t0 + 500, t0 + 1_900, PLANK);
    }
    expect(r.kinds).toEqual(['STARTED']);
  });

  // --- a real lapse ---

  it('aRealLapseWarnsThenEndsThreeSecondsAfterTheLastGoodFrame', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 12_000, NOT_PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'ENDED']);
    expect(r.at('WARNING')).toBe(6_000); // 1s after the last good frame
    expect(r.at('ENDED')).toBe(8_000); // 3s after it
    expect(r.tracker.lastEndedLostAtMs).toBe(5_000); // back-dated to when the plank was last held
    expect(r.tracker.active).toBe(false);
  });

  it('aBriefDropoutRaisesNothing', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 5_600, NOT_PLANK); // 0.6s
    r.feed(5_700, 15_000, PLANK);
    expect(r.kinds).toEqual(['STARTED']);
    expect(r.tracker.active).toBe(true);
  });

  it('gettingBackWithinTheGraceSilencesTheWarning', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 6_500, NOT_PLANK); // lapse, warned at 6.0s
    r.feed(6_600, 12_000, PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'RECOVERED']);
    expect(r.tracker.active).toBe(true);
    expect(r.tracker.isWarning).toBe(false);
  });

  it('warnsAgainOnTheNextLapse', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 6_500, NOT_PLANK);
    r.feed(6_600, 12_000, PLANK);
    r.feed(12_100, 13_500, NOT_PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'RECOVERED', 'WARNING']);
  });

  it('needsAFreshStartAfterEnding', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 9_000, NOT_PLANK); // ended
    r.feed(9_100, 9_500, PLANK);
    expect(r.tracker.active).toBe(false);
    r.feed(9_600, 12_000, PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'ENDED', 'STARTED']);
  });

  it('lapseIsReportedWhileItHappens', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 6_200, NOT_PLANK);
    expect(r.tracker.lapseMs(6_200)).toBe(1_200);
    expect(r.tracker.isWarning).toBe(true);
    expect(r.tracker.endGraceMs).toBe(3_000);
  });

  // --- started from a button ---

  it('buttonStartDoesNotEndWhileGettingIntoPosition', () => {
    const r = new Run();
    r.tracker.startedExternally();
    expect(r.tracker.active).toBe(true);
    r.feed(0, 30_000, NOT_PLANK); // far past the grace period, still getting down
    expect(r.events).toEqual([]);
    expect(r.tracker.active).toBe(true);
  });

  it('buttonStartThenPlankSeenThenGettingUpEnds', () => {
    const r = new Run();
    r.tracker.startedExternally();
    r.feed(0, 5_000, NOT_PLANK);
    r.feed(5_100, 20_000, PLANK);
    r.feed(20_100, 30_000, NOT_PLANK);
    expect(r.kinds).toEqual(['WARNING', 'ENDED']);
    expect(r.tracker.lastEndedLostAtMs).toBe(20_000);
  });

  it('aSingleFalsePlankFrameDoesNotArmAButtonStart', () => {
    const r = new Run();
    r.tracker.startedExternally();
    r.feed(1_000, 1_100, PLANK); // blip
    r.feed(1_200, 30_000, NOT_PLANK);
    expect(r.events).toEqual([]);
    expect(r.tracker.active).toBe(true);
  });

  it('resetDisarms', () => {
    const t = new PlankTracker();
    t.startedExternally();
    t.reset();
    expect(t.active).toBe(false);
    expect(t.update(0, NOT_PLANK)).toBeNull();
  });

  // --- signals for the UI ---

  it('holdProgressRisesToOneOnceStarted', () => {
    const r = new Run();
    expect(r.tracker.holdProgress(0)).toBe(0);
    let last = 0;
    let t = 0;
    while (!r.tracker.active) {
      r.tracker.update(t, PLANK);
      const p = r.tracker.holdProgress(t);
      expect(p, `progress went backwards at ${t}: ${last} -> ${p}`).toBeGreaterThanOrEqual(last);
      last = p;
      t += 100;
    }
    expect(r.tracker.holdProgress(t)).toBe(1);
  });

  it('smoothedSignalTracksPlankiness', () => {
    const r = new Run();
    r.feed(0, 3_000, PLANK);
    expect(r.tracker.smoothed).toBeGreaterThan(0.95);
    r.feed(3_100, 6_000, NOT_PLANK);
    expect(r.tracker.smoothed).toBeLessThan(0.1);
  });

  // --- the resume window (an unfinished plank pauses instead of ending) ---

  it('anUnfinishedPlankPausesAndResumesWhenFormComesBack', () => {
    const r = new Run();
    r.feedOpen(0, 5_000, PLANK);
    r.feedOpen(5_100, 9_500, NOT_PLANK); // 4.4 s away: past the 3 s grace
    r.feedOpen(9_600, 12_000, PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'PAUSED', 'RESUMED']);
    expect(r.tracker.active).toBe(true);
    expect(r.tracker.isPaused).toBe(false);
  });

  it('aPauseThatOutlastsTheWindowEndsBackDated', () => {
    const r = new Run();
    r.feedOpen(0, 5_000, PLANK);
    r.feedOpen(5_100, 15_000, NOT_PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'PAUSED', 'ENDED']);
    between(r.at('ENDED') - r.at('PAUSED'), 4_900, 5_100);
    expect(r.tracker.lastEndedLostAtMs).toBe(5_000); // dated from the last plank frame
    expect(r.tracker.active).toBe(false);
  });

  it('withoutHoldOpenTheGraceStillEndsThePlank', () => {
    const r = new Run();
    r.feed(0, 5_000, PLANK);
    r.feed(5_100, 15_000, NOT_PLANK);
    expect(r.kinds).toEqual(['STARTED', 'WARNING', 'ENDED']);
  });
});

/**
 * A real 0.6.3 session (cat_run.csv): a good plank, then a cat in front of the camera for ~3.6 s while the plank was held.
 * The 3 s grace ended it 50 ms before good frames came back; the resume window must carry it on instead.
 */
describe('CatRunReplayTest', () => {
  const rows: [number, PoseReading][] = fixture('cat_run.csv')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('t_ms'))
    .map((line) => {
      const f = line.split(',');
      const reading: PoseReading =
        f[2] === 'PERFECT' || f[2] === 'OK' ? 'PLANK' : f[2] === 'NOT_PLANK' ? 'NOT_PLANK' : 'NO_BODY';
      return [Number(f[0]), reading];
    });

  function replay(holdOpen: boolean): [number, TrackerEvent][] {
    const t = new PlankTracker();
    const out: [number, TrackerEvent][] = [];
    for (const [ms, reading] of rows) {
      const e = t.update(ms, reading, holdOpen);
      if (e) out.push([ms, e]);
    }
    return out;
  }

  it('theGraceAloneEndsThePlankWhenTheCatWalksIn', () => {
    const ended = replay(false).find((e) => e[1] === 'ENDED');
    expect(ended).toBeDefined();
    between(ended![0], 38_000, 39_500);
  });

  it('theResumeWindowCarriesThePlankOnPastTheCat', () => {
    const events = replay(true);
    expect(events.some((e) => e[1] === 'ENDED'), `events: ${events}`).toBe(false);
    const paused = events.filter((e) => e[1] === 'PAUSED');
    const resumed = events.filter((e) => e[1] === 'RESUMED');
    expect(paused).toHaveLength(1);
    expect(resumed).toHaveLength(1);
    between(paused[0]![0], 38_000, 39_500);
    expect(resumed[0]![0] - paused[0]![0]).toBeLessThan(2_000);
  });
});
