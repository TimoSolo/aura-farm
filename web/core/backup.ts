// Port of android/core/.../Backup.kt. The zip holds the same entries under the same names as Android's, so a backup
// from either app restores into the other (web/SPEC.md §4, docs/DATA.md). java.util.zip is replaced by fflate.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { SessionCsv, type SessionRecord } from './session-log.ts';
import { compareInstants, formatInstant } from './time.ts';

/** What a backup file holds: the session log and each plank's replay, as text. Plank names keep their order. */
export interface BackupContents {
  readonly sessionsCsv: string;
  readonly planks: ReadonlyMap<string, string>;
}

const SESSIONS = 'sessions.csv';
const PLANKS_DIR = 'planks/';
const PLANK_NAME = /^\d{1,16}\.txt$/;

/**
 * The backup file is a plain zip: `sessions.csv`, one `planks/<start time in ms>.txt` per saved replay, and a short
 * `about.txt`. Restoring merges: nothing that is already on the phone is overwritten or removed.
 */
export const Backup = {
  write(contents: BackupContents, appVersion: string): Uint8Array {
    const files: Zippable = {
      'about.txt': strToU8(
        `Aura Farm backup, app ${appVersion}.\nRestore it from the app's menu; it merges, it never removes what is already there.\n`,
      ),
      [SESSIONS]: strToU8(contents.sessionsCsv),
    };
    for (const [name, text] of contents.planks) {
      if (PLANK_NAME.test(name)) files[PLANKS_DIR + name] = strToU8(text);
    }
    return zipSync(files);
  },

  /** Null if [input] is not a backup (no session log and no replays, or not a zip). Entries with unexpected names are ignored. */
  read(input: Uint8Array): BackupContents | null {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(input);
    } catch {
      return null;
    }
    let sessions: string | null = null;
    const planks = new Map<string, string>();
    for (const [name, bytes] of Object.entries(entries)) {
      if (name.endsWith('/')) continue; // a directory
      if (name === SESSIONS) {
        sessions = strFromU8(bytes);
      } else if (name.startsWith(PLANKS_DIR) && PLANK_NAME.test(name.slice(PLANKS_DIR.length))) {
        planks.set(name.slice(PLANKS_DIR.length), strFromU8(bytes));
      }
    }
    return sessions === null && planks.size === 0 ? null : { sessionsCsv: sessions ?? '', planks };
  },

  /** The union of two session logs (a session is identified by its start time and exercise), oldest first, and how many came only from [incoming]. */
  mergeSessions(existing: string, incoming: string): [string, number] {
    const have = SessionCsv.parseAll(existing);
    const key = (r: SessionRecord) => `${formatInstant(r.startedAt)}|${r.exercise}`;
    const keys = new Set(have.map(key));
    const added = SessionCsv.parseAll(incoming).filter((r) => {
      const k = key(r);
      if (keys.has(k)) return false;
      keys.add(k);
      return true;
    });
    // A stable sort, as Kotlin's sortedBy.
    const all = [...have, ...added].sort((a, b) => compareInstants(a.startedAt, b.startedAt));
    return [SessionCsv.HEADER + '\n' + all.map((r) => SessionCsv.format(r) + '\n').join(''), added.length];
  },
};
