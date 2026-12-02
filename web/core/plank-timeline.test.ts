// Port of android/core/src/test/.../PlankTimelineTest.kt.
import { describe, expect, it } from 'vitest';
import { PlankTimeline, type Cue } from './plank-timeline.ts';

const t = new PlankTimeline();
const clucks = (n: number): Cue[] => Array.from({ length: n }, () => 'LOUD_CLUCK');

describe('PlankTimelineTest', () => {
  it('noCuesAtStart', () => expect(t.cuesBetween(0, 0)).toEqual([]));

  it('noCueBeforeFirstTen', () => expect(t.cuesBetween(0, 9_999)).toEqual([]));

  it('loudClucksEveryTenSeconds', () => {
    expect(t.cuesBetween(9_900, 10_000)).toEqual(['LOUD_CLUCK']);
    expect(t.cuesBetween(49_900, 50_100)).toEqual(['LOUD_CLUCK']);
  });

  it('cueBoundaryIsHalfOpen', () => {
    // exactly on a boundary fires once, in the tick that reaches it
    expect(t.cuesBetween(9_000, 10_000)).toEqual(['LOUD_CLUCK']);
    expect(t.cuesBetween(10_000, 10_500)).toEqual([]);
  });

  it('squawkReplacesCluckAtSixty', () => expect(t.cuesBetween(59_900, 60_000)).toEqual(['SQUAWK']));

  it('squawkFiresOnlyOnce', () => expect(t.cuesBetween(60_000, 61_000)).toEqual([]));

  it('fiveClucksThenSquawkAcrossWholeSession', () => {
    expect(t.cuesBetween(0, 60_000)).toEqual([...clucks(5), 'SQUAWK']);
  });

  it('lateTickStillCatchesSkippedCues', () => expect(t.cuesBetween(8_000, 25_000)).toEqual(clucks(2)));

  it('noDuplicatesWhenTickedInSmallSteps', () => {
    const all = Array.from({ length: 650 }, (_, i) => t.cuesBetween(i * 100, (i + 1) * 100)).flat();
    expect(all).toEqual([...clucks(5), 'SQUAWK']);
  });

  it('completionAndRemaining', () => {
    expect(t.isComplete(59_999)).toBe(false);
    expect(t.isComplete(60_000)).toBe(true);
    expect(t.remainingMs(59_999)).toBe(1);
    expect(t.remainingMs(70_000)).toBe(0);
  });

  it('nothingPlaysAfterTheGoalSoThePlankCanKeepGoing', () => {
    expect(t.cuesBetween(61_000, 125_000)).toEqual([]);
    expect(t.cuesBetween(60_000, 90_000)).toEqual([]);
  });
});
