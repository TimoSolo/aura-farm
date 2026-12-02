// The session: a port of the session half of android/app/.../CoachViewModel.kt (home, calendar and days come in W4).
// No DOM here: the clock, the sounds and the storage are handed in, so the flows are tested in vitest
// (session.test.ts) as well as tried on phones.
import {
  AuraMeter,
  gradePlank,
  gradeReading,
  headOutOfFrame,
  jointsOf,
  lockTarget,
  PlankRecorder,
  PlankTimeline,
  PlankTracker,
  plankHip,
  plankMetrics,
  PoseLog,
  targetContains,
  targetOffset,
  type Instant,
  type Landmark,
  type PlankGrade,
  type PlankRecording,
  type PlankTarget,
  type SessionRecord,
} from '../../../core/index.ts';

/** READY: in a session, waiting for the plank. PLANKING: timing. DONE: reached the goal. HOME: no session. */
export type Phase = 'HOME' | 'READY' | 'PLANKING' | 'DONE';

const GRADE_ORDINAL: Record<PlankGrade, number> = { NO_BODY: 0, NOT_PLANK: 1, OK: 2, PERFECT: 3 };

/** The latest camera reading, for drawing the skeleton, the goal zone and the status line. */
export interface PoseUi {
  readonly landmarks: readonly Landmark[];
  readonly aspect: number;
  readonly grade: PlankGrade;
  readonly holdProgress: number;
  /** While the plank is lapsing and has been warned about: how long until it ends, ms. Otherwise null. */
  readonly endsInMs: number | null;
  /** While an unfinished plank is paused (the form was lost for longer than the grace): how long is left to come back, ms. */
  readonly resumeInMs: number | null;
  /** The camera-session clock, the same as the log's t_ms (shown on screen so a screen recording lines up). */
  readonly logMs: number;
  /** 0..1 gold glow: builds within seconds while the plank is perfect. */
  readonly aura: number;
  /** 0..1 how long the perfect form has been held (slow): drives the glow size and the sparkle count. */
  readonly streak: number;
  /** 'L' or 'R': the side of the body the grading and the green zone are judged on; null if no body. */
  readonly judgedSide: 'L' | 'R' | null;
  /** The green goal zone, once a plank has been seen. */
  readonly target: PlankTarget | null;
  /** Whether the hip is inside [target] (null when there's no target or no body). */
  readonly hipInZone: boolean | null;
  /** The head is off the edge of the image: the phone is too close. */
  readonly headOutOfFrame: boolean;
  /** The ankles are not in the shot (the knees or only the hips were usable): the phone is too close for the person's length. */
  readonly feetOutOfFrame: boolean;
}

/** Everything one summary card needs: the logged session, and its replay if one was recorded. */
export interface CardData {
  readonly record: SessionRecord;
  readonly recording: PlankRecording | null;
}

export interface SessionState {
  readonly phase: Phase;
  /** Plank time so far (while PLANKING) or the length of the plank just finished (DONE). */
  readonly elapsedMs: number;
  readonly goalMs: number;
  readonly cameraOn: boolean;
  readonly frontCamera: boolean;
  readonly pose: PoseUi | null;
  /** The card of the plank just finished (shown after the win beat). */
  readonly card: CardData | null;
}

export interface Sounds {
  startQuietLoop(): void;
  stopQuietLoop(): void;
  loudCluck(): void;
  squawk(): void;
  /** The long building "bwaaaak!" played through the grace period; cut off if you get back into plank. */
  startWarning(): void;
  stopWarning(): void;
}

export interface SessionStore {
  appendSession(r: SessionRecord): Promise<void>;
  saveRecording(r: PlankRecording): Promise<void>;
}

export interface SessionDeps {
  /** A steady clock in ms (SystemClock.elapsedRealtime). */
  now(): number;
  /** The wall clock (Instant.now). */
  wallNow(): Instant;
  sounds: Sounds;
  store: SessionStore;
  /** Clears any reminder still showing once today's plank is in (W5); a no-op until then. */
  onCompleted?: () => void;
  appVersion: string;
}

export class Session {
  private readonly timeline = new PlankTimeline();
  private readonly recorder = new PlankRecorder();
  private readonly tracker = new PlankTracker();
  private readonly aura = new AuraMeter();
  readonly poseLog = new PoseLog();
  private plankStartCameraMs = 0;
  private plankTarget: PlankTarget | null = null;
  private lastAspect = 1;
  private target: PlankTarget | null = null;
  private targetFrozen = false;
  private cameraStartedAt = 0;
  private startedAt: Instant = { epochSecond: 0, nano: 0 };
  private startedRealtime = 0;
  /** Where the clock last ticked from, while it runs; null when it is stopped (not planking, or paused). */
  private tickPrev: number | null = null;
  private listeners = new Set<() => void>();

  private _state: SessionState;

  constructor(private readonly deps: SessionDeps) {
    this._state = {
      phase: 'HOME',
      elapsedMs: 0,
      goalMs: this.timeline.durationMs,
      cameraOn: false,
      frontCamera: true,
      pose: null,
      card: null,
    };
  }

  get state(): SessionState {
    return this._state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private update(patch: Partial<SessionState>) {
    this._state = { ...this._state, ...patch };
    for (const l of this.listeners) l();
  }

  private cameraMs() {
    return this.deps.now() - this.cameraStartedAt;
  }

  /** What the phone's sensors and screen say, into the pose log. */
  logEvent(text: string) {
    this.poseLog.addEvent(Math.round(this.cameraMs()), text);
  }

  /** True once the camera has recorded anything this run, so the log can be copied after the session ends. */
  get hasPoseLog() {
    return this.poseLog.size > 0;
  }

  // --- session ---

  /** Home -> session. [camera] false when the camera was refused or is missing: the buttons still work. */
  openSession(camera: boolean) {
    if (this._state.phase !== 'HOME') return;
    this.tracker.reset();
    this.resetGoal();
    this.recorder.clear();
    this.cameraStartedAt = this.deps.now();
    this.poseLog.clear(
      `camera=${this._state.frontCamera ? 'front' : 'back'} on=${camera} app=web-${this.deps.appVersion} (t_ms is the on-screen t= clock)`,
    );
    this.update({ phase: 'READY', elapsedMs: 0, cameraOn: camera, pose: null });
  }

  private resetGoal() {
    this.aura.reset();
    this.target = null;
    this.targetFrozen = false;
  }

  /** Leave the session without planking. */
  closeSession() {
    if (this._state.phase !== 'READY') return;
    this.tracker.reset();
    this.resetGoal();
    this.update({ phase: 'HOME', cameraOn: false, pose: null });
  }

  /** The camera could not start after all (refused, missing): carry on with the buttons. */
  cameraUnavailable() {
    if (this._state.phase === 'READY' || this._state.phase === 'PLANKING') this.update({ cameraOn: false, pose: null });
  }

  flipCamera() {
    this.logEvent(`FLIP_CAMERA now=${this._state.frontCamera ? 'back' : 'front'}`);
    this.update({ frontCamera: !this._state.frontCamera, pose: null });
  }

  /** Start timing: the button, or the camera seeing a held plank. */
  startPlank() {
    if (this._state.phase !== 'READY') return;
    this.startedAt = this.deps.wallNow();
    this.startedRealtime = this.deps.now();
    this.logEvent('PLANK_START');
    this.plankStartCameraMs = this.cameraMs();
    this.plankTarget = this.target;
    this.targetFrozen = this.target !== null; // the green zone stops following you once the timer runs
    // Button start while the camera is on: let the tracker know, so getting up is still noticed.
    if (this._state.cameraOn && !this.tracker.active) this.tracker.startedExternally();
    this.deps.sounds.startQuietLoop();
    this.update({ phase: 'PLANKING', elapsedMs: 0 });
    this.tickPrev = 0;
  }

  /**
   * Advances the clock and plays the cues. The screen calls it about every 100 ms (Android's TICK_MS) while a session is
   * open; it does nothing unless the clock is running.
   */
  tick() {
    if (this.tickPrev === null || this._state.phase !== 'PLANKING') return;
    const elapsed = this.deps.now() - this.startedRealtime;
    for (const cue of this.timeline.cuesBetween(this.tickPrev, elapsed)) {
      if (cue === 'LOUD_CLUCK') {
        this.deps.sounds.loudCluck();
      } else {
        this.deps.sounds.stopQuietLoop(); // goal reached; the plank carries on in silence
        this.deps.sounds.squawk();
      }
    }
    this.tickPrev = elapsed;
    this.update({ elapsedMs: elapsed });
  }

  /**
   * End the plank: the Stop/Done button, the camera seeing you get up, or the app leaving the foreground.
   * Reaching the goal counts (-> DONE); ending earlier is logged as incomplete and returns to READY.
   * [endedAt] (on the steady clock) back-dates the end to when the plank was last held (camera-detected end).
   */
  endPlank(endedAt: number | null = null) {
    if (this._state.phase !== 'PLANKING') return;
    this.tickPrev = null;
    this.deps.sounds.stopQuietLoop();
    // A camera-detected end lets the warning finish on its own; any other end silences it.
    if (endedAt === null) this.deps.sounds.stopWarning();
    const now = this.deps.now();
    // Stopped (or left the app) while paused: the plank ended when the form was lost, so the pause can't complete it.
    const endAt = endedAt ?? (this.tracker.isPaused ? now - this.tracker.lapseMs(now) : now);
    const elapsed = Math.min(Math.max(endAt - this.startedRealtime, 0), now - this.startedRealtime);
    const completed = this.timeline.isComplete(elapsed);
    const record: SessionRecord = { exercise: 'plank', startedAt: this.startedAt, durationMs: elapsed, completed };
    // A failed save must not lose the session or stop the app; the storage reports its own errors.
    void this.deps.store.appendSession(record).catch(() => {});
    this.logEvent(`PLANK_END completed=${completed} elapsedMs=${elapsed}`);
    if (completed) this.deps.onCompleted?.(); // today's plank is in: any reminder still showing is stale
    const recording: PlankRecording | null =
      this._state.cameraOn && this.recorder.size > 0
        ? {
            startedAt: this.startedAt,
            aspect: this.lastAspect,
            mirror: this._state.frontCamera,
            goalMs: this.timeline.durationMs,
            durationMs: elapsed,
            completed,
            frames: this.recorder.framesFor(this.plankStartCameraMs, this.cameraMs()),
            target: this.plankTarget,
            scene: 'farm', // the only location so far
          }
        : null;
    if (recording) void this.deps.store.saveRecording(recording).catch(() => {});
    this.tracker.reset();
    this.resetGoal();
    this.update({
      phase: completed ? 'DONE' : 'READY',
      elapsedMs: elapsed,
      cameraOn: this._state.cameraOn && !completed,
      pose: null,
      card: completed ? { record, recording } : null,
    });
  }

  dismissDone() {
    if (this._state.phase === 'DONE') this.update({ phase: 'HOME', elapsedMs: 0, card: null });
  }

  /** The app left the foreground: there is no foreground service, so wind the session up. */
  onAppStopped() {
    this.endPlank();
    this.closeSession();
  }

  // --- camera ---

  /** Called for every analysed camera frame. */
  onPose(landmarks: readonly Landmark[] | null, aspect: number) {
    const before = this._state;
    if (!before.cameraOn || (before.phase !== 'READY' && before.phase !== 'PLANKING')) return;
    const now = this.deps.now();
    const grade: PlankGrade = landmarks === null ? 'NO_BODY' : gradePlank(landmarks, aspect, undefined, this.target);
    const isPlank = gradeReading(grade) === 'PLANK';
    // An unfinished plank pauses instead of ending when the form is lost for the grace (a cat in front of the
    // camera looks like getting up), and carries on if the form comes back; see PlankTracker.
    const holdOpen =
      before.phase === 'PLANKING' &&
      !this.timeline.isComplete(Math.max(now - this.tracker.lapseMs(now) - this.startedRealtime, 0));
    const event = this.tracker.update(now, gradeReading(grade), holdOpen);
    const auraNow = this.aura.update(now, grade === 'PERFECT');

    // The green goal zone follows you while you settle into position, then freezes once the timer runs.
    if (landmarks !== null && isPlank && !this.targetFrozen) {
      this.target = lockTarget(landmarks, aspect);
      if (before.phase === 'PLANKING' && this.target !== null) this.targetFrozen = true;
    } else if (!isPlank && !this.targetFrozen && this.tracker.smoothed < Math.fround(0.3)) {
      this.target = null;
    }
    const target = this.target;
    const hip = landmarks ? plankHip(landmarks, undefined, target?.side ?? null) : null;
    const offset = target && hip ? targetOffset(target, hip, aspect) : null;

    const camMs = Math.round(this.cameraMs());
    this.poseLog.addFrame(camMs, before.phase, landmarks, aspect, grade, this.tracker.smoothed, auraNow, offset);
    this.lastAspect = aspect;
    const metrics = landmarks ? plankMetrics(landmarks, aspect) : null;
    const hipDeg = metrics && metrics.lower !== 'H' ? Math.fround(metrics.hipAngleDeg) : null;
    // no body: whatever the model guessed is noise
    this.recorder.add(camMs, GRADE_ORDINAL[grade], auraNow, hipDeg, grade === 'NO_BODY' || !landmarks ? null : jointsOf(landmarks));

    switch (event) {
      case 'STARTED':
        this.logEvent('TRACKER_STARTED');
        if (before.phase === 'READY') this.startPlank();
        break;
      case 'WARNING':
        this.logEvent('TRACKER_WARNING');
        if (before.phase === 'PLANKING') this.deps.sounds.startWarning();
        break;
      case 'RECOVERED':
        this.logEvent('TRACKER_RECOVERED');
        this.deps.sounds.stopWarning();
        break;
      case 'PAUSED':
        this.logEvent('TRACKER_PAUSED');
        // the clock stops where it is and the loop goes quiet; the warning finishes on its own
        this.tickPrev = null;
        this.deps.sounds.stopQuietLoop();
        break;
      case 'RESUMED':
        this.logEvent('TRACKER_RESUMED');
        this.deps.sounds.stopWarning();
        if (before.phase === 'PLANKING') {
          // the plank carries on as if never lost: the clock still counts from the original start
          if (!this.timeline.isComplete(before.elapsedMs)) this.deps.sounds.startQuietLoop();
          this.tickPrev = before.elapsedMs;
        }
        break;
      case 'ENDED':
        this.logEvent('TRACKER_ENDED');
        // The plank really ended when you first lost it, not when the grace period ran out.
        if (before.phase === 'PLANKING') this.endPlank(this.tracker.lastEndedLostAtMs);
        break;
    }

    const after = this._state;
    if (after.cameraOn && (after.phase === 'READY' || after.phase === 'PLANKING')) {
      const t = this.tracker;
      this.update({
        pose: {
          landmarks: landmarks ?? [],
          aspect,
          grade,
          holdProgress: t.holdProgress(now),
          endsInMs: t.isWarning ? Math.max(t.endGraceMs - t.lapseMs(now), 0) : null,
          resumeInMs: t.isPaused ? t.resumeLeftMs(now) : null,
          logMs: camMs,
          aura: auraNow,
          streak: this.aura.streak,
          judgedSide: metrics?.side ?? null,
          target,
          hipInZone: target && hip ? targetContains(target, hip, aspect) : null,
          headOutOfFrame: landmarks !== null && grade !== 'NO_BODY' && headOutOfFrame(landmarks),
          feetOutOfFrame: landmarks !== null && grade !== 'NO_BODY' && metrics !== null && metrics.lower !== 'A',
        },
      });
    }
  }
}

/** The status line (SessionScreen.kt statusText). [iphoneSilentHint] adds the silent-switch note the first time on iPhone. */
export function statusText(state: SessionState, iphoneSilentHint = false): string {
  const reached = state.phase === 'PLANKING' && state.elapsedMs >= state.goalMs;
  const pose = state.pose;
  const secs = (ms: number) => Math.floor((ms + 999) / 1000);
  if (state.phase === 'PLANKING' && reached) {
    return state.cameraOn
      ? 'Goal reached! Keep going, then get up or tap the stop button.'
      : 'Goal reached! Keep going, then tap Done.';
  }
  if (state.phase === 'PLANKING' && pose?.resumeInMs != null) {
    return `Paused. Get back into plank to carry on: ${secs(pose.resumeInMs)}s`;
  }
  if (state.phase === 'PLANKING' && pose?.endsInMs != null) return `Back into plank! Ending in ${secs(pose.endsInMs)}s`;
  if (state.phase === 'PLANKING' && pose?.hipInZone === false) return 'Planking. Aim your hips for the green zone.';
  if (state.phase === 'PLANKING') {
    return state.cameraOn ? 'Planking. Get up or tap the stop button to end early.' : 'Planking. Tap Stop to end early.';
  }
  const silent = iphoneSilentHint ? ' (The silent switch mutes the chicken.)' : '';
  if (!state.cameraOn) return 'Get into position, then tap Start plank.' + silent;
  if (pose === null || pose.grade === 'NO_BODY') {
    return 'Prop the phone so the camera sees you side-on, then plank (or tap the red button).' + silent;
  }
  if (pose.headOutOfFrame) return 'Your head is out of frame. Move the phone further back.';
  if (pose.feetOutOfFrame && state.phase === 'READY') {
    return pose.aspect < 1
      ? 'Your feet are out of frame. In portrait the phone needs to be about 2 m away, or turn it sideways.'
      : 'Your feet are out of frame. Move the phone further back.';
  }
  if (pose.grade === 'NOT_PLANK') return 'Get into plank position.';
  return 'Hold it... then keep your hips in the green.';
}

/** Countdown display: rounded up (MainActivity.kt formatTime). */
export function formatTime(remainingMs: number): string {
  const s = Math.floor((remainingMs + 999) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Elapsed display: rounded down (MainActivity.kt formatElapsed). */
export function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
