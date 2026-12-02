// Port of android/core/src/test/.../CalendarGridTest.kt and StreakTest.kt.
import { describe, expect, it } from 'vitest';
import { buildCalendar, clockMark, currentStreak } from './calendar-grid.ts';
import { dayOfWeek, localDate, localTime, plusDays, SUNDAY } from './time.ts';

describe('CalendarGridTest', () => {
  // Wednesday
  const today = localDate(2026, 11, 4);

  it('fiveWeeksOfSevenDays', () => {
    const grid = buildCalendar(today, new Map());
    expect(grid).toHaveLength(5);
    expect(grid.every((w) => w.length === 7)).toBe(true);
  });

  it('weeksStartOnSunday', () => {
    const grid = buildCalendar(today, new Map());
    expect(grid.every((w) => dayOfWeek(w[0]!.date) === SUNDAY)).toBe(true);
    expect(grid.at(-1)![0]!.date).toBe(localDate(2026, 11, 1));
    expect(grid[0]![0]!.date).toBe(localDate(2026, 10, 4));
  });

  it('todayOnSundayIsFirstCellOfLastWeek', () => {
    const sunday = localDate(2026, 11, 1);
    expect(buildCalendar(sunday, new Map()).at(-1)![0]!.date).toBe(sunday);
  });

  it('marksTodayFutureAndTrained', () => {
    const morning = localTime(7, 30);
    const trained = new Map([
      [localDate(2026, 11, 3), [morning]],
      [localDate(2026, 10, 10), [morning]],
    ]);
    const days = buildCalendar(today, trained).flat();
    expect(days.filter((d) => d.isToday)).toHaveLength(1);
    expect(days.find((d) => d.isToday)!.date).toBe(today);
    expect(days.filter((d) => d.isFuture)).toHaveLength(3); // Thu, Fri, Sat
    expect(new Set(days.filter((d) => d.trained).map((d) => d.date))).toEqual(new Set(trained.keys()));
    expect(days.find((d) => d.isToday)!.trained).toBe(false);
  });

  it('sessionTimesCarriedOntoTheirDay', () => {
    const times = [localTime(7, 0), localTime(18, 30)];
    const day = buildCalendar(today, new Map([[today, times]])).flat().find((d) => d.isToday)!;
    expect(day.sessions).toEqual(times);
  });

  it('clockMarkAngles', () => {
    expect(clockMark(localTime(0, 0)).angleDegrees).toBe(0);
    expect(clockMark(localTime(3, 0)).angleDegrees).toBe(90);
    expect(clockMark(localTime(6, 0)).angleDegrees).toBe(180);
    expect(clockMark(localTime(18, 30)).angleDegrees).toBe(195);
    expect(clockMark(localTime(12, 0)).angleDegrees).toBe(0); // noon is also at the top
  });

  it('clockMarkAmPm', () => {
    expect(clockMark(localTime(0, 0)).isAm).toBe(true);
    expect(clockMark(localTime(11, 59)).isAm).toBe(true);
    expect(clockMark(localTime(12, 0)).isAm).toBe(false);
    expect(clockMark(localTime(23, 59)).isAm).toBe(false);
  });
});

describe('StreakTest', () => {
  const today = localDate(2026, 11, 4);
  const days = (...back: number[]) => new Set(back.map((b) => plusDays(today, -b)));

  it('noTrainingIsNoStreak', () => expect(currentStreak(new Set(), today)).toEqual({ days: 0, doneToday: false }));

  it('todayCountsOnceDone', () => expect(currentStreak(days(0, 1, 2, 3), today)).toEqual({ days: 4, doneToday: true }));

  it('theNumberHoldsUntilTodayIsDone', () =>
    expect(currentStreak(days(1, 2, 3), today)).toEqual({ days: 3, doneToday: false }));

  it('aGapEndsTheStreak', () => expect(currentStreak(days(0, 1, 3, 4), today)).toEqual({ days: 2, doneToday: true }));

  it('missingYesterdayAndTodayIsZero', () =>
    expect(currentStreak(days(2, 3), today)).toEqual({ days: 0, doneToday: false }));
});
