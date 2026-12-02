// The session's flows, with a fake clock and real grading (the poses are GradingTest's plank and a standing body).
import { describe, expect, it } from 'vitest';
import { instantOfEpochMilli, landmark, PoseIdx, type Landmark } from '../../../core/index.ts';
import { formatElapsed, formatTime, Session, statusText, type SessionStore, type Sounds } from './session.ts';

function body(points: Record<number, [number, number]>): Landmark[] {
  const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
  for (const [i, [x, y]] of Object.entries(points)) l[Number(i)] = landmark(x, y);
  return l;
}
const PLANK = body({ 0: [0.15, 0.5], 11: [0.25, 0.5], 13: [0.25, 0.62], 23: [0.5, 0.54], 27: [0.8, 0.58] });
const STANDING = body({ 0: [0.5, 0.1], 11: [0.5, 0.2], 13: [0.5, 0.35], 23: [0.5, 0.5], 27: [0.5, 0.9] });

function setup() {
  let t = 1_000_000;
  const played: string[] = [];
  const sounds: Sounds = {
    startQuietLoop: () => played.push('loop'),
    stopQuietLoop: () => played.push('loop-off'),
    loudCluck: () => played.push('cluck'),
    squawk: () => played.push('squawk'),
    startWarning: () => played.push('bwaaak'),
    stopWarning: () => played.push('bwaaak-off'),
  };
  const saved = { sessions: [] as Parameters<SessionStore['appendSession']>[0][], recordings: [] as Parameters<SessionStore['saveRecording']>[0][] };
  const store: SessionStore = {
    appendSession: async (r) => void saved.sessions.push(r),
    saveRecording: async (r) => void saved.recordings.push(r),
  };
  const s = new Session({ now: () => t, wallNow: () => instantOfEpochMilli(1_764_000_000_000 + t), sounds, store, appVersion: 'test' });
  /** Frames every 100 ms (the clock ticks along) from now for [ms]. */
  const feed = (ms: number, pose: Landmark[] | null) => {
    for (let k = 0; k < ms; k += 100) {
      t += 100;
      s.onPose(pose, 4 / 3);
      s.tick();
    }
  };
  return { s, played, saved, feed, now: () => t, advance: (ms: number) => (t += ms) };
}

describe('Session', () => {
  it('starts by itself on a held plank, clucks, squawks at the goal, and ends back-dated when you get up', () => {
    const { s, played, saved, feed } = setup();
    s.openSession(true);
    expect(s.state.phase).toBe('READY');
    feed(1_500, PLANK);
    expect(s.state.phase).toBe('PLANKING');
    const startedAt = s.state.elapsedMs;
    expect(startedAt).toBeLessThan(1_000);
    feed(62_000, PLANK);
    expect(played.filter((p) => p === 'cluck')).toHaveLength(5);
    expect(played).toContain('squawk');
    feed(5_000, STANDING);
    expect(s.state.phase).toBe('DONE');
    expect(saved.sessions).toHaveLength(1);
    const rec = saved.sessions[0]!;
    expect(rec.completed).toBe(true);
    // back-dated to the last plank frame, not the end of the grace
    expect(rec.durationMs).toBeGreaterThan(61_000);
    expect(rec.durationMs).toBeLessThan(63_000);
    expect(s.state.card?.recording?.frames.length).toBeGreaterThan(200);
    expect(saved.recordings).toHaveLength(1);
    expect(s.state.cameraOn).toBe(false);
    s.dismissDone();
    expect(s.state.phase).toBe('HOME');
  });

  it('an early stop is logged as incomplete and goes back to waiting', () => {
    const { s, saved, feed } = setup();
    s.openSession(false);
    s.startPlank();
    feed(30_000, null);
    s.endPlank();
    expect(s.state.phase).toBe('READY');
    expect(saved.sessions[0]!.completed).toBe(false);
    expect(saved.sessions[0]!.durationMs).toBe(30_000);
    expect(saved.recordings).toHaveLength(0); // no camera, no replay
  });

  it('a button start does not end while you get into position, then ends when you get up', () => {
    const { s, saved, feed } = setup();
    s.openSession(true);
    s.startPlank();
    feed(10_000, STANDING); // still getting down
    expect(s.state.phase).toBe('PLANKING');
    feed(70_000, PLANK);
    feed(5_000, STANDING);
    expect(s.state.phase).toBe('DONE');
    expect(saved.sessions[0]!.completed).toBe(true);
  });

  it('an unfinished plank pauses when the form is lost, and carries on when it comes back', () => {
    const { s, played, feed } = setup();
    s.openSession(true);
    feed(1_500, PLANK);
    feed(10_000, PLANK);
    feed(4_400, null); // something in front of the camera
    expect(s.state.pose?.resumeInMs).not.toBeNull();
    expect(played.at(-1)).toBe('loop-off');
    feed(2_000, PLANK);
    expect(s.state.phase).toBe('PLANKING');
    expect(s.state.pose?.resumeInMs).toBeNull();
    expect(played.at(-1)).toBe('loop');
  });

  it('leaving the app ends the plank and closes the session', () => {
    const { s, saved, feed } = setup();
    s.openSession(true);
    feed(1_500, PLANK);
    feed(5_000, PLANK);
    s.onAppStopped();
    expect(s.state.phase).toBe('HOME');
    expect(saved.sessions[0]!.completed).toBe(false);
  });

  it('logs frames and events in the Android pose log format', () => {
    const { s, feed } = setup();
    s.openSession(true);
    feed(1_500, PLANK);
    const log = s.poseLog.render();
    expect(log).toContain('# camera=front on=true app=web-test');
    expect(log).toMatch(/\n\d+,READY,PERFECT,/);
    expect(log).toContain('TRACKER_STARTED');
    expect(log).toContain('PLANK_START');
  });
});

describe('statusText and times', () => {
  it('tells you what to do', () => {
    const { s, feed } = setup();
    s.openSession(true);
    expect(statusText(s.state)).toMatch(/^Prop the phone/);
    feed(300, STANDING);
    expect(statusText(s.state)).toBe('Get into plank position.');
    feed(300, PLANK);
    expect(statusText(s.state)).toBe('Hold it... then keep your hips in the green.');
  });

  it('counts down rounding up and up rounding down', () => {
    expect(formatTime(60_000)).toBe('1:00');
    expect(formatTime(59_001)).toBe('1:00');
    expect(formatTime(59_000)).toBe('0:59');
    expect(formatElapsed(61_999)).toBe('1:01');
  });
});
