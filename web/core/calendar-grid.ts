// Port of android/core/.../CalendarGrid.kt. Dates are ISO strings ("2026-11-04"); see time.ts.
import { f32 } from './jvm.ts';
import { dayOfWeek, plusDays, SUNDAY, type LocalDate, type LocalTime } from './time.ts';

export interface CalendarDay {
  readonly date: LocalDate;
  /** Start times of completed sessions that day; empty if not trained. */
  readonly sessions: readonly LocalTime[];
  readonly isToday: boolean;
  readonly isFuture: boolean;
  readonly trained: boolean;
}

/** Where a session sits on the egg's inside: clock-face angle (0 = 12 o'clock, clockwise) and AM/PM. */
export interface ClockMark {
  /** A float. */
  readonly angleDegrees: number;
  readonly isAm: boolean;
}

export function clockMark(time: LocalTime): ClockMark {
  const hours12 = f32((time.hour % 12) + f32(time.minute / 60));
  return { angleDegrees: f32(f32(hours12 / 12) * 360), isAm: time.hour < 12 };
}

/**
 * The last [weeks] weeks ending with the week containing [today], Sunday-first.
 * Returns one list of 7 days per week, oldest week first.
 */
export function buildCalendar(
  today: LocalDate,
  sessionsByDay: ReadonlyMap<LocalDate, readonly LocalTime[]>,
  weeks = 5,
): CalendarDay[][] {
  if (!(weeks > 0)) throw new Error('weeks must be positive');
  const thisWeekStart = plusDays(today, -(dayOfWeek(today) % SUNDAY)); // previousOrSame(SUNDAY)
  const first = plusDays(thisWeekStart, -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = plusDays(first, w * 7 + d);
      const sessions = sessionsByDay.get(date) ?? [];
      return { date, sessions, isToday: date === today, isFuture: date > today, trained: sessions.length > 0 };
    }),
  );
}

/** The run of consecutive trained days. [doneToday] is false until today has a completed plank. */
export interface Streak {
  readonly days: number;
  readonly doneToday: boolean;
}

/**
 * The current streak: consecutive trained days ending today, or ending yesterday while today is still to do
 * (so the number stays put, but [Streak.doneToday] is false until today's plank is in).
 */
export function currentStreak(trainedDays: ReadonlySet<LocalDate>, today: LocalDate): Streak {
  const doneToday = trainedDays.has(today);
  let day = doneToday ? today : plusDays(today, -1);
  let n = 0;
  while (trainedDays.has(day)) {
    n++;
    day = plusDays(day, -1);
  }
  return { days: n, doneToday };
}
