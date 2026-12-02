// Port of android/core/src/test/.../BackupTest.kt.
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Backup } from './backup.ts';
import { SessionCsv, type SessionRecord } from './session-log.ts';
import { parseInstant } from './time.ts';

const rec = (t: string, ms = 60_000): SessionRecord => ({ exercise: 'plank', startedAt: parseInstant(t), durationMs: ms, completed: true });
const csv = (...r: SessionRecord[]) => SessionCsv.HEADER + '\n' + r.map((x) => SessionCsv.format(x) + '\n').join('');

describe('BackupTest', () => {
  it('roundTrips', () => {
    const bytes = Backup.write(
      { sessionsCsv: csv(rec('2026-11-03T09:00:00Z')), planks: new Map([['1762160400000.txt', '#plank v1 ...\n1,2,3']]) },
      '0.5.4',
    );
    const back = Backup.read(bytes)!;
    expect(back).not.toBeNull();
    expect(back.sessionsCsv).toBe(csv(rec('2026-11-03T09:00:00Z')));
    expect(back.planks).toEqual(new Map([['1762160400000.txt', '#plank v1 ...\n1,2,3']]));
  });

  it('somethingThatIsNotABackupIsRejected', () => {
    expect(Backup.read(zipSync({ 'holiday.jpg': new Uint8Array([1, 2, 3]) }))).toBeNull();
    expect(Backup.read(new Uint8Array([1, 2, 3]))).toBeNull(); // not a zip at all
  });

  it('oddlyNamedEntriesAreIgnoredSoNothingCanEscapeTheFolder', () => {
    const bytes = zipSync({ 'planks/../../evil.txt': strToU8('x'), 'planks/123.txt': strToU8('ok') });
    expect(Backup.read(bytes)!.planks).toEqual(new Map([['123.txt', 'ok']]));
  });

  it('mergeKeepsBothAndDoesNotDuplicate', () => {
    const onPhone = csv(rec('2026-11-04T09:00:00Z'), rec('2026-11-05T09:00:00Z'));
    const backup = csv(rec('2026-11-03T09:00:00Z'), rec('2026-11-04T09:00:00Z'));
    const [merged, added] = Backup.mergeSessions(onPhone, backup);
    expect(added).toBe(1);
    expect(merged).toBe(csv(rec('2026-11-03T09:00:00Z'), rec('2026-11-04T09:00:00Z'), rec('2026-11-05T09:00:00Z')));
  });

  it('mergeIntoAnEmptyPhoneRestoresEverything', () => {
    const backup = csv(rec('2026-11-03T09:00:00Z'), rec('2026-11-04T09:00:00Z'));
    expect(Backup.mergeSessions('', backup)).toEqual([backup, 2]);
  });
});
