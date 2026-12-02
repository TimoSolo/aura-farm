// The app's files, in IndexedDB (web/SPEC.md §9): the same two things Android keeps in filesDir, as the same text, so
// every format in docs/DATA.md holds and a backup is the same on both sides:
//   sessions.csv          the session log (SessionStore.kt)
//   planks/<ms>.txt       one recording per plank, named by its start time in ms (PlankStore.kt)
// One object store, keyed by those paths. Every access is wrapped: storage can be unavailable (a private window, a
// browser that cleared it), and a failed save must never stop a plank.
import {
  PlankRecordingCodec,
  SessionCsv,
  toEpochMilli,
  type Instant,
  type PlankRecording,
  type SessionRecord,
} from '../../core/index.ts';

const DB_NAME = 'aura-farm';
const STORE = 'files';
const SESSIONS = 'sessions.csv';

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e: unknown) => {
    dbPromise = null; // try again next time
    throw e;
  });
  return dbPromise;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function read(path: string): Promise<string | null> {
  const d = await db();
  const v = await request(d.transaction(STORE).objectStore(STORE).get(path));
  return typeof v === 'string' ? v : null;
}

async function write(path: string, text: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(text, path);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Appends one line to sessions.csv in a single transaction, writing the header first if the log is new. */
async function appendLine(path: string, header: string, lineText: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const current = await request(store.get(path));
  const text = typeof current === 'string' && current.length ? current : header + '\n';
  store.put(text + lineText + '\n', path);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const plankPath = (startedAt: Instant) => `planks/${toEpochMilli(startedAt)}.txt`;

export const Storage = {
  /** SessionStore.append */
  async appendSession(r: SessionRecord): Promise<void> {
    try {
      await appendLine(SESSIONS, SessionCsv.HEADER, SessionCsv.format(r));
    } catch (e) {
      console.warn('Could not save the session', e);
      throw e;
    }
  },

  /** SessionStore.readAll */
  async readSessions(): Promise<SessionRecord[]> {
    try {
      return SessionCsv.parseAll((await read(SESSIONS)) ?? '');
    } catch {
      return [];
    }
  },

  /** PlankStore.save */
  async saveRecording(r: PlankRecording): Promise<void> {
    try {
      await write(plankPath(r.startedAt), PlankRecordingCodec.encode(r));
    } catch (e) {
      console.warn('Could not save the plank replay', e);
      throw e;
    }
  },

  /** PlankStore.load: null when there is no recording for that plank (it predates recording, or it is unreadable). */
  async loadRecording(startedAt: Instant): Promise<PlankRecording | null> {
    try {
      const text = await read(plankPath(startedAt));
      return text === null ? null : PlankRecordingCodec.decode(text);
    } catch {
      return null;
    }
  },
};
