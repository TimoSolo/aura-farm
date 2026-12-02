// Port of android/core/src/test/.../AuraMeterTest.kt.
import { describe, expect, it } from 'vitest';
import { AuraMeter } from './aura-meter.ts';

function run(a: AuraMeter, from: number, to: number, perfect: boolean, step = 100): number {
  let v = a.value;
  for (let t = from; t <= to; t += step) v = a.update(t, perfect);
  return v;
}

const between = (v: number, lo: number, hi: number, what: string) => {
  expect(v, what).toBeGreaterThanOrEqual(lo);
  expect(v, what).toBeLessThanOrEqual(hi);
};

describe('AuraMeterTest', () => {
  it('startsAtZero', () => expect(new AuraMeter().value).toBe(0));

  it('buildsUpGraduallyWhilePerfect', () => {
    const a = new AuraMeter();
    const early = run(a, 0, 1_000, true);
    const mid = run(a, 1_100, 3_000, true);
    const late = run(a, 3_100, 10_000, true);
    between(early, 0.2, 0.5, 'early');
    expect(mid).toBeGreaterThan(early);
    expect(mid).toBeLessThan(late);
    expect(late).toBeGreaterThan(0.95);
  });

  it('fadesQuicklyWhenNoLongerPerfect', () => {
    const a = new AuraMeter();
    run(a, 0, 10_000, true);
    expect(run(a, 10_100, 12_000, false)).toBeLessThan(0.05);
  });

  it('aBriefLapseOnlyDipsIt', () => {
    const a = new AuraMeter();
    run(a, 0, 10_000, true);
    expect(run(a, 10_100, 10_300, false)).toBeGreaterThan(0.6);
  });

  it('resetClears', () => {
    const a = new AuraMeter();
    run(a, 0, 5_000, true);
    a.reset();
    expect(a.value).toBe(0);
  });

  it('theStreakKeepsGrowingThroughASixtySecondHold', () => {
    const a = new AuraMeter();
    run(a, 0, 10_000, true);
    between(a.streak, 0.4, 0.6, 'streak at 10s');
    const glowAt10 = a.value;
    run(a, 10_100, 30_000, true);
    between(a.streak, 0.8, 0.9, 'streak at 30s');
    run(a, 30_100, 60_000, true);
    expect(a.streak).toBeGreaterThan(0.95);
    expect(glowAt10, 'the glow itself saturates early').toBeGreaterThan(0.99);
  });

  it('theStreakDrainsMoreSlowlyThanTheGlowFades', () => {
    const a = new AuraMeter();
    run(a, 0, 60_000, true);
    run(a, 60_100, 62_000, false);
    expect(a.value).toBeLessThan(0.05);
    between(a.streak, 0.4, 0.7, 'streak');
    run(a, 62_100, 75_000, false);
    expect(a.streak).toBeLessThan(0.1);
  });

  it('resetClearsTheStreakToo', () => {
    const a = new AuraMeter();
    run(a, 0, 30_000, true);
    a.reset();
    expect(a.streak).toBe(0);
  });
});
