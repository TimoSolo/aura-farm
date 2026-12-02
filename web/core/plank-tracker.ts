// Port of android/core/.../PlankTracker.kt. [smoothed] is a Float in Kotlin; every step of the filter is rounded the
// same way here (f32), so the two give the same events on the same frames.
import { f32 } from './jvm.ts';
import type { PoseReading } from './plank-pose.ts';

export type TrackerEvent = 'STARTED' | 'ENDED' | 'WARNING' | 'RECOVERED' | 'PAUSED' | 'RESUMED';

export interface PlankTrackerOptions {
  startHoldMs?: number;
  endGraceMs?: number;
  warnAfterMs?: number;
  filterTauMs?: number;
  startAbove?: number;
  lapseBelow?: number;
  recoverAbove?: number;
  /** How long a paused plank waits for the form to come back. 5 s: covers the cat (back ~0.8 s after the grace ran out) with room to spare. */
  resumeWindowMs?: number;
}

/**
 * Turns noisy per-frame [PoseReading]s into start/stop events with a low-pass filter.
 *
 * Each frame is 1 (plank) or 0 (not); an exponential moving average [smoothed] (time constant [filterTauMs]) is
 * the filter. Because it is an average rather than "N frames in a row", scattered bad frames inside a good plank
 * (a loose sleeve, a wobbly joint) barely move it, which is what a real plank looks like to a pose detector.
 *  - Start: [smoothed] stays at or above [startAbove] for [startHoldMs].
 *  - Lapse: [smoothed] falls below [lapseBelow]. The lapse is dated from the last frame that WAS a plank.
 *  - Warning: a single WARNING [warnAfterMs] into a lapse (if the current frame is still not a plank).
 *  - Recovered: [smoothed] climbs back to [recoverAbove] (hysteresis: higher than [lapseBelow]); RECOVERED is
 *    raised if a warning had been given, so it can be silenced.
 *  - Stop: the lapse lasts [endGraceMs]; [lastEndedLostAtMs] is then when the plank was last held.
 *  - Pause (only when the caller passes `holdOpen`, i.e. the plank has not reached its goal yet): instead of stopping,
 *    PAUSED, and the plank waits [resumeWindowMs] for the form to come back. If [smoothed] recovers, RESUMED and the
 *    plank carries on as if never lost; if not, ENDED, back-dated as above. Something in front of the camera can garble
 *    the pose for longer than the grace while the person is still planking, and the pose model cannot tell: a real
 *    0.6.3 run (cat_run.csv) had a cat in shot for ~3.6 s with confident but wrong joints (visibility 0.83-0.90), and
 *    the 3 s grace ended the plank 50 ms before good frames came back.
 */
export class PlankTracker {
  private readonly startHoldMs: number;
  readonly endGraceMs: number;
  private readonly warnAfterMs: number;
  private readonly filterTauMs: number;
  private readonly startAbove: number;
  private readonly lapseBelow: number;
  private readonly recoverAbove: number;
  readonly resumeWindowMs: number;

  private _active = false;
  private _smoothed = 0;
  private _lastEndedLostAtMs: number | null = null;

  private lastUpdateMs: number | null = null;
  private lastPlankAtMs: number | null = null;
  private armedSince: number | null = null;
  private lostSince: number | null = null;
  private warned = false;
  private awaitingFirstPlank = false;
  private pausedSince: number | null = null;

  constructor(o: PlankTrackerOptions = {}) {
    this.startHoldMs = o.startHoldMs ?? 1_000;
    this.endGraceMs = o.endGraceMs ?? 3_000;
    this.warnAfterMs = o.warnAfterMs ?? 1_000;
    this.filterTauMs = o.filterTauMs ?? 700;
    this.startAbove = f32(o.startAbove ?? 0.7);
    this.lapseBelow = f32(o.lapseBelow ?? 0.45);
    this.recoverAbove = f32(o.recoverAbove ?? 0.65);
    this.resumeWindowMs = o.resumeWindowMs ?? 5_000;
  }

  get active(): boolean {
    return this._active;
  }

  /** The low-passed "how plank-like is it" signal, 0..1. */
  get smoothed(): number {
    return this._smoothed;
  }

  /** Start of the lapse that ended the most recent plank (null until one has ended). */
  get lastEndedLostAtMs(): number | null {
    return this._lastEndedLostAtMs;
  }

  /** [holdOpen]: if the grace runs out, pause and wait for a comeback instead of ending (see the class comment). */
  update(nowMs: number, reading: PoseReading, holdOpen = false): TrackerEvent | null {
    const inPlank = reading === 'PLANK';
    const x = inPlank ? 1 : 0;
    const previous = this.lastUpdateMs;
    if (previous === null) {
      this._smoothed = x;
    } else {
      const dt = f32(Math.max(nowMs - previous, 0));
      const decay = f32(Math.exp(f32(-dt / f32(this.filterTauMs))));
      this._smoothed = f32(this._smoothed + f32(f32(x - this._smoothed) * f32(1 - decay)));
    }
    this.lastUpdateMs = nowMs;
    if (inPlank) this.lastPlankAtMs = nowMs;

    if (!this._active) {
      if (this._smoothed < this.startAbove) {
        this.armedSince = null;
        return null;
      }
      const since = this.armedSince ?? (this.armedSince = nowMs);
      if (nowMs - since >= this.startHoldMs) {
        this._active = true;
        this.armedSince = null;
        this.lostSince = null;
        this.warned = false;
        return 'STARTED';
      }
      return null;
    }

    if (this.awaitingFirstPlank) {
      // Started from a button: don't treat "not in position yet" as getting up. Armed once a plank has
      // been held for the same [startHoldMs] as a camera start, so a single stray frame can't arm it.
      if (this._smoothed < this.startAbove) {
        this.armedSince = null;
      } else {
        const since = this.armedSince ?? (this.armedSince = nowMs);
        if (nowMs - since >= this.startHoldMs) {
          this.awaitingFirstPlank = false;
          this.armedSince = null;
        }
      }
      return null;
    }

    const paused = this.pausedSince;
    if (paused !== null) {
      if (this._smoothed >= this.recoverAbove) {
        this.pausedSince = null;
        this.lostSince = null;
        this.warned = false;
        return 'RESUMED';
      }
      if (nowMs - paused >= this.resumeWindowMs) {
        this._active = false;
        this._lastEndedLostAtMs = this.lostSince;
        this.pausedSince = null;
        this.lostSince = null;
        this.warned = false;
        return 'ENDED';
      }
      return null;
    }

    if (this.lostSince === null) {
      if (this._smoothed < this.lapseBelow) {
        this.lostSince = this.lastPlankAtMs ?? nowMs;
        this.warned = false;
      }
    } else if (this._smoothed >= this.recoverAbove) {
      this.lostSince = null;
      const wasWarned = this.warned;
      this.warned = false;
      if (wasWarned) return 'RECOVERED';
    }

    const lost = this.lostSince;
    if (lost !== null) {
      if (nowMs - lost >= this.endGraceMs && holdOpen) {
        this.pausedSince = nowMs;
        return 'PAUSED';
      }
      if (nowMs - lost >= this.endGraceMs) {
        this._active = false;
        this._lastEndedLostAtMs = lost;
        this.lostSince = null;
        this.warned = false;
        return 'ENDED';
      }
      if (!inPlank && !this.warned && nowMs - lost >= this.warnAfterMs) {
        this.warned = true;
        return 'WARNING';
      }
    }
    return null;
  }

  /**
   * The plank was started some other way (a button). The tracker then watches for the plank to be
   * seen and only afterwards for it to end, so getting into position never counts as getting up.
   */
  startedExternally(): void {
    this.reset();
    this._active = true;
    this.awaitingFirstPlank = true;
  }

  /** True while a lapse has been warned about and the plank hasn't yet recovered or ended. */
  get isWarning(): boolean {
    return this._active && this.warned && this.lostSince !== null && this.pausedSince === null;
  }

  /** True while an unfinished plank is paused, waiting for the form to come back. */
  get isPaused(): boolean {
    return this._active && this.pausedSince !== null;
  }

  /** While paused: how long is left to get back into position (0 when not paused). */
  resumeLeftMs(nowMs: number): number {
    return this.pausedSince === null ? 0 : Math.max(this.resumeWindowMs - (nowMs - this.pausedSince), 0);
  }

  /** How long the current lapse has lasted (0 when the plank is fine). */
  lapseMs(nowMs: number): number {
    return this.lostSince === null ? 0 : nowMs - this.lostSince;
  }

  /** 0..1: how far we are towards starting (1 once a plank has started). */
  holdProgress(nowMs: number): number {
    if (this._active) return 1;
    if (this.armedSince !== null) {
      const p = Math.min(1, Math.max(0, f32(f32(nowMs - this.armedSince) / f32(this.startHoldMs))));
      return f32(0.5 + f32(0.5 * p));
    }
    return Math.min(0.5, Math.max(0, f32(f32(0.5 * this._smoothed) / this.startAbove)));
  }

  reset(): void {
    this._active = false;
    this._smoothed = 0;
    this.lastUpdateMs = null;
    this.lastPlankAtMs = null;
    this.armedSince = null;
    this.lostSince = null;
    this.warned = false;
    this.awaitingFirstPlank = false;
    this.pausedSince = null;
  }
}
