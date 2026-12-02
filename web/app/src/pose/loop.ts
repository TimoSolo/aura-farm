// The frame loop (web/SPEC.md §5): one detection per new video frame, using the frame's own time (its capture or
// presentation time, which is on the page's clock and keeps increasing when the camera is flipped to a new stream; a
// stream's mediaTime starts again from 0). The detector skips a frame whose time does not strictly increase. A frame that
// arrives while a detection is still running is skipped rather than queued.
import type { Landmark } from '../../../core/index.ts';
import type { PoseDetector } from './detector.ts';

export interface PoseFrame {
  /** The frame's time, ms, increasing. */
  readonly tMs: number;
  readonly landmarks: Landmark[] | null;
  /** Width / height of the picture MediaPipe saw. A float, as on Android. */
  readonly aspect: number;
  /** How long detection took, ms. */
  readonly detectMs: number;
}

type VideoWithFrames = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, meta: { captureTime?: number; presentationTime?: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export class PoseLoop {
  private running = false;
  private busy = false;
  private handle = 0;
  private readonly stamps: number[] = [];

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly detector: PoseDetector,
    private readonly onFrame: (f: PoseFrame) => void,
  ) {}

  /** Detections in the last second. */
  get fps(): number {
    const now = performance.now();
    while (this.stamps.length && now - this.stamps[0]! > 1000) this.stamps.shift();
    return this.stamps.length;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    const v = this.video as VideoWithFrames;
    if (v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(this.handle);
    else cancelAnimationFrame(this.handle);
  }

  private schedule(): void {
    if (!this.running) return;
    const v = this.video as VideoWithFrames;
    if (v.requestVideoFrameCallback) {
      this.handle = v.requestVideoFrameCallback((now, meta) => this.tick(meta.captureTime ?? meta.presentationTime ?? now));
    } else {
      this.handle = requestAnimationFrame((now) => this.tick(now));
    }
  }

  private tick(frameMs: number): void {
    try {
      const v = this.video;
      if (!this.running || this.busy || v.readyState < 2 || !v.videoWidth) return;
      const ts = Math.round(frameMs);
      this.busy = true;
      const t0 = performance.now();
      const landmarks = this.detector.detect(v, ts);
      if (landmarks === undefined) return; // skipped: the time did not increase
      const detectMs = performance.now() - t0;
      this.stamps.push(performance.now());
      this.onFrame({ tMs: ts, landmarks, aspect: Math.fround(v.videoWidth / v.videoHeight), detectMs });
    } finally {
      this.busy = false;
      this.schedule();
    }
  }
}
