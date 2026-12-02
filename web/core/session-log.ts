// Port of android/core/.../SessionLog.kt: the `sessions.csv` format in docs/DATA.md.
import { lines, parseBooleanStrict, parseLongStrict } from './jvm.ts';
import {
  compareLocalTimes,
  formatInstant,
  parseInstant,
  toLocalDateTime,
  type Instant,
  type LocalDate,
  type LocalTime,
} from './time.ts';

export interface SessionRecord {
  readonly exercise: string;
  readonly startedAt: Instant;
  readonly durationMs: number;
  readonly completed: boolean;
}

/** One line per session: `startedAt,exercise,durationMs,completed`. Same spirit as the prototype's CSV log. */
export const SessionCsv = {
  HEADER: 'startedAt,exercise,durationMs,completed',

  format(r: SessionRecord): string {
    return `${formatInstant(r.startedAt)},${r.exercise},${r.durationMs},${r.completed}`;
  },

  /** Returns null for the header, blank lines, or anything malformed. */
  parse(line: string): SessionRecord | null {
    const parts = line.trim().split(',');
    if (parts.length !== 4) return null;
    try {
      return {
        exercise: parts[1]!,
        startedAt: parseInstant(parts[0]!),
        durationMs: parseLongStrict(parts[2]!),
        completed: parseBooleanStrict(parts[3]!),
      };
    } catch {
      return null;
    }
  },

  parseAll(text: string): SessionRecord[] {
    return lines(text)
      .map((l) => SessionCsv.parse(l))
      .filter((r): r is SessionRecord => r !== null);
  },
};

/** Local start times of completed sessions, grouped by local day (in [zone]), each day's list sorted. */
export function completedSessionTimes(records: readonly SessionRecord[], zone: string): Map<LocalDate, LocalTime[]> {
  const out = new Map<LocalDate, LocalTime[]>();
  for (const r of records) {
    if (!r.completed) continue;
    const { date, time } = toLocalDateTime(r.startedAt, zone);
    const day = out.get(date);
    if (day) day.push(time);
    else out.set(date, [time]);
  }
  for (const times of out.values()) times.sort(compareLocalTimes);
  return out;
}
