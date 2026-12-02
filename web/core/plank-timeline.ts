// Port of android/core/.../PlankTimeline.kt.

/** A one-off sound to play at a point in the session. The quiet cluck loop is not a cue: it runs throughout. */
export type Cue = 'LOUD_CLUCK' | 'SQUAWK';

export const DEFAULT_DURATION_MS = 60_000;
export const DEFAULT_LOUD_EVERY_MS = 10_000;

/**
 * Pure description of what happens when during a plank.
 * A loud cluck every [loudEveryMs], then a squawk (instead of a cluck) at [durationMs].
 */
export class PlankTimeline {
  constructor(
    readonly durationMs = DEFAULT_DURATION_MS,
    readonly loudEveryMs = DEFAULT_LOUD_EVERY_MS,
  ) {
    if (!(durationMs > 0 && loudEveryMs > 0)) throw new Error('durationMs and loudEveryMs must be positive');
  }

  /** Cues that fall in the half-open interval (prevMs, nowMs]. */
  cuesBetween(prevMs: number, nowMs: number): Cue[] {
    const cues: Cue[] = [];
    let t = (Math.floor(prevMs / this.loudEveryMs) + 1) * this.loudEveryMs;
    while (t <= nowMs && t < this.durationMs) {
      cues.push('LOUD_CLUCK');
      t += this.loudEveryMs;
    }
    if (prevMs < this.durationMs && nowMs >= this.durationMs) cues.push('SQUAWK');
    return cues;
  }

  isComplete(elapsedMs: number): boolean {
    return elapsedMs >= this.durationMs;
  }

  remainingMs(elapsedMs: number): number {
    return Math.max(this.durationMs - elapsedMs, 0);
  }
}
