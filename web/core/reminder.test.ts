// Port of android/core/src/test/.../ReminderTest.kt.
import { describe, expect, it } from 'vitest';
import { nextSlot, REMINDER_SLOTS, ReminderCopy, shouldSend } from './reminder.ts';
import { atZone, localDate, localTime, plusDays, toEpochMilli } from './time.ts';

const zone = 'Asia/Kuala_Lumpur';
const at = (h: number, m = 0, day = 10) => toEpochMilli(atZone({ date: localDate(2026, 11, day), time: localTime(h, m) }, zone));

describe('ReminderTest', () => {
  it('beforeSixTheMorningIsNext', () => expect(nextSlot(at(3), zone)).toEqual({ slot: 'MORNING', atMs: at(6) }));

  it('afterTheMorningTheMiddayIsNext', () =>
    expect(nextSlot(at(6, 0) + 30_000, zone)).toEqual({ slot: 'MIDDAY', atMs: at(13) }));

  it('afterMiddayTheStreakSaverIsNext', () =>
    expect(nextSlot(at(15), zone)).toEqual({ slot: 'STREAK_SAVER', atMs: at(21) }));

  it('afterTheStreakSaverTomorrowMorning', () =>
    expect(nextSlot(at(21, 0) + 30_000, zone)).toEqual({ slot: 'MORNING', atMs: at(6, 0, 11) }));

  it('nothingIsSentOnceTodayIsDone', () => {
    for (const slot of REMINDER_SLOTS) expect(shouldSend(slot, { days: 5, doneToday: true })).toBe(false);
  });

  it('theStreakSaverNeedsAStreak', () => {
    expect(shouldSend('STREAK_SAVER', { days: 0, doneToday: false })).toBe(false);
    expect(shouldSend('STREAK_SAVER', { days: 3, doneToday: false })).toBe(true);
    expect(shouldSend('MORNING', { days: 0, doneToday: false })).toBe(true);
    expect(shouldSend('MIDDAY', { days: 0, doneToday: false })).toBe(true);
  });

  it('theStreakSaverNamesTheStreak', () => {
    const t = ReminderCopy.pick('STREAK_SAVER', { days: 12, doneToday: false }, localDate(2026, 11, 10));
    expect(t.body).toContain('12');
    expect(t.body).not.toContain('%');
  });

  it('aLineNeverRepeatsOnConsecutiveDays', () => {
    for (const slot of REMINDER_SLOTS) {
      for (let d = 0; d < 30; d++) {
        const a = ReminderCopy.pick(slot, { days: 5, doneToday: false }, plusDays(localDate(2026, 11, 1), d));
        const b = ReminderCopy.pick(slot, { days: 5, doneToday: false }, plusDays(localDate(2026, 11, 1), d + 1));
        expect(a.title, `${slot} repeated '${a.title}' on consecutive days`).not.toBe(b.title);
      }
    }
  });
});
