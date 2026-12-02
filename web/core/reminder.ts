// Port of android/core/.../Reminder.kt. On the web it runs in the Worker, which sends the reminders (web/SPEC.md §10).
import type { Streak } from './calendar-grid.ts';
import { floorMod } from './jvm.ts';
import {
  atZone,
  instantOfEpochMilli,
  localTime,
  plusDays,
  toEpochDay,
  toEpochMilli,
  toLocalDateTime,
  type LocalDate,
  type LocalTime,
} from './time.ts';

/** The three daily nudges. The streak saver only goes out to someone with a streak to lose. */
export type ReminderSlot = 'MORNING' | 'MIDDAY' | 'STREAK_SAVER';

export const REMINDER_SLOTS: readonly ReminderSlot[] = ['MORNING', 'MIDDAY', 'STREAK_SAVER'];

export const SLOT_TIME: Readonly<Record<ReminderSlot, LocalTime>> = {
  MORNING: localTime(6, 0),
  MIDDAY: localTime(13, 0),
  STREAK_SAVER: localTime(21, 0),
};

/** Today's plank done means no more nudges; the streak saver also needs a streak to save. */
export function shouldSend(slot: ReminderSlot, streak: Streak): boolean {
  return !streak.doneToday && (slot !== 'STREAK_SAVER' || streak.days > 0);
}

/**
 * The next slot to fire after [nowMs] in [zone], and when (epoch milliseconds): the earliest slot time still ahead,
 * else the first one tomorrow.
 */
export function nextSlot(nowMs: number, zone: string): { slot: ReminderSlot; atMs: number } {
  const today = toLocalDateTime(instantOfEpochMilli(nowMs), zone).date;
  for (const slot of REMINDER_SLOTS) {
    const atMs = toEpochMilli(atZone({ date: today, time: SLOT_TIME[slot] }, zone));
    if (atMs > nowMs) return { slot, atMs };
  }
  const first = REMINDER_SLOTS[0]!;
  return { slot: first, atMs: toEpochMilli(atZone({ date: plusDays(today, 1), time: SLOT_TIME[first] }, zone)) };
}

/** What the notification says. */
export interface ReminderText {
  readonly title: string;
  readonly body: string;
}

const text = (title: string, body: string): ReminderText => ({ title, body });

/** Plucky, cluck-flavoured copy. Varies by day so a line never repeats back to back, and a streak at stake is named. */
const POOLS: Record<ReminderSlot, readonly ReminderText[]> = {
  MORNING: [
    text('Cock-a-doodle-doo! 🐓', 'Good morning! Start the day with a minute of plank.'),
    text('Bawk! Rise and shine ☀️', 'The chicken is up. One minute of plank before the day gets going?'),
    text('Morning, champ! 🥚', 'Lay down a plank first thing and the rest of the day is a breeze.'),
    text('Cluck cluck, early bird 🐔', 'Get the plank done early. Sixty seconds!'),
  ],
  MIDDAY: [
    text('Lunchtime cluck 🐔', 'No plank yet today. A minute before lunch?'),
    text("Bawk bawk! Plank o'clock", 'Halfway through the day and the plank is still waiting.'),
    text('Psst. Cluck cluck.', 'Quick, a minute on the floor. The chicken is watching 👀'),
    text('The chicken is not useless!', 'Prove it. One minute of plank.'),
  ],
  STREAK_SAVER: [
    text('Squawk! Streak alert 🚨', "%d days on the line and today's plank isn't in. Sixty seconds and it's safe."),
    text("Don't let the eggs go cold 🥚", 'Your %d-day streak needs a plank tonight. One minute!'),
    text('Bawk bawk BAWK!', '%d days in a row, and tonight is the last call. Plank time!'),
    text('Streak scrambled? Not yet!', '%d days. A minute of plank keeps it whole.'),
  ],
};

export const ReminderCopy = {
  pick(slot: ReminderSlot, streak: Streak, date: LocalDate): ReminderText {
    const pool = POOLS[slot];
    const t = pool[floorMod(toEpochDay(date), pool.length)]!;
    return slot === 'STREAK_SAVER' ? { ...t, body: t.body.replace('%d', String(streak.days)) } : t;
  },
};
