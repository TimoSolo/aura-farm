// Port of android/core/src/test/.../SessionLogTest.kt.
import { describe, expect, it } from 'vitest';
import { completedSessionTimes, SessionCsv, type SessionRecord } from './session-log.ts';
import { localDate, localTime, parseInstant } from './time.ts';

const rec: SessionRecord = { exercise: 'plank', startedAt: parseInstant('2026-11-03T23:30:00Z'), durationMs: 60_000, completed: true };

describe('SessionLogTest', () => {
  it('roundTrip', () => expect(SessionCsv.parse(SessionCsv.format(rec))).toEqual(rec));

  it('skipsHeaderBlankAndGarbage', () => {
    const text = [SessionCsv.HEADER, '', 'nonsense', SessionCsv.format(rec), 'a,b,c,d'].join('\n');
    expect(SessionCsv.parseAll(text)).toEqual([rec]);
    expect(SessionCsv.parse(SessionCsv.HEADER)).toBeNull();
  });

  it('onlyCompletedSessionsCount', () => {
    const incomplete = { ...rec, startedAt: parseInstant('2026-11-02T10:00:00Z'), completed: false };
    const days = completedSessionTimes([rec, incomplete], 'UTC');
    expect(days).toEqual(new Map([[localDate(2026, 11, 3), [localTime(23, 30)]]]));
  });

  it('daysAndTimesUseLocalZone', () => {
    // 23:30Z is already the next day in Auckland (UTC+13 in November)
    const days = completedSessionTimes([rec], 'Pacific/Auckland');
    expect(days).toEqual(new Map([[localDate(2026, 11, 4), [localTime(12, 30)]]]));
  });

  it('multipleSessionsInADayAreSortedByTime', () => {
    const evening = { ...rec, startedAt: parseInstant('2026-11-03T18:00:00Z') };
    const morning = { ...rec, startedAt: parseInstant('2026-11-03T07:15:00Z') };
    const days = completedSessionTimes([evening, morning], 'UTC');
    expect(days.get(localDate(2026, 11, 3))).toEqual([localTime(7, 15), localTime(18, 0)]);
  });
});
