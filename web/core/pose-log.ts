// Port of android/core/.../PoseLog.kt. The text it renders is the same as Android's, column for column, so logs from the
// two apps can be read side by side.
import { formatFixed } from './jvm.ts';
import { plankMetrics, type Landmark, type PlankGrade } from './plank-pose.ts';

/** Nose, shoulders, elbows, wrists, hips, knees, ankles, then the rest of the head: eyes, ears, mouth corners. */
export const LOGGED: readonly number[] = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 2, 5, 7, 8, 9, 10];
const NAMES = [
  'nose', 'lsho', 'rsho', 'lelb', 'relb', 'lwri', 'rwri', 'lhip', 'rhip', 'lkne', 'rkne', 'lank', 'rank',
  'leye', 'reye', 'lear', 'rear', 'lmou', 'rmou',
];
const HEADER =
  't_ms,phase,grade,plank_s,aura,tgt_off,aspect,side,lower,body_deg,hip_deg,knee_deg,elbow_drop,elbow_off,min_vis,min_pres,' +
  NAMES.map((n) => `${n}_x,${n}_y`).join(',');

const f = formatFixed;

/**
 * A compact, pasteable log of what the camera saw: one CSV row per (throttled) frame with the detector's
 * grade (NO_BODY / NOT_PLANK / OK / PERFECT), the filtered plank signal and aura, the hip's distance from the green target zone (tgt_off: 1 = the zone's edge), the numbers behind it, and the key joints, interleaved with `# event` lines.
 * Keeps only the most recent [capacity] lines.
 */
export class PoseLog {
  static readonly LOGGED = LOGGED;

  private lines: string[] = [];
  private meta = '';
  private lastFrameMs: number | null = null;

  constructor(
    private readonly capacity = 1000,
    private readonly minIntervalMs = 250,
  ) {}

  clear(meta = ''): void {
    this.lines = [];
    this.meta = meta;
    this.lastFrameMs = null;
  }

  addEvent(tMs: number, text: string): void {
    this.push(`# ${tMs} ${text}`);
  }

  /** Adds a row unless the previous one was less than [minIntervalMs] ago. */
  addFrame(
    tMs: number,
    phase: string,
    landmarks: readonly Landmark[] | null,
    aspect: number,
    grade: PlankGrade,
    smoothed = 0,
    aura = 0,
    targetOffset: number | null = null,
  ): void {
    if (this.lastFrameMs !== null && tMs - this.lastFrameMs < this.minIntervalMs) return;
    this.lastFrameMs = tMs;
    const m = landmarks ? plankMetrics(landmarks, aspect) : null;
    const joints = LOGGED.map((i) => {
      const l = landmarks?.[i];
      return l ? `${f(l.x, 3)},${f(l.y, 3)}` : ',';
    }).join(',');
    const metrics = m
      ? `${m.side},${m.lower},${f(m.bodyAngleDeg, 1)},${f(m.hipAngleDeg, 1)},${m.kneeLineDeg === null ? '' : f(m.kneeLineDeg, 1)},` +
        `${f(m.elbowDropRatio, 2)},${f(m.elbowOffsetRatio, 2)},${f(m.minVisibility, 2)},${f(m.minPresence, 2)}`
      : ',,,,,,,,';
    this.push(
      `${tMs},${phase},${grade},${f(smoothed, 2)},${f(aura, 2)},${targetOffset === null ? '' : f(targetOffset, 2)},` +
        `${f(aspect, 3)},${metrics},${joints}`,
    );
  }

  render(): string {
    let out = `# Aura Farm pose log. Rows: ${HEADER}\n`;
    out += `# Landmarks are normalised image coords (x right, y down), joints: ${NAMES.join(' ')}\n`;
    if (this.meta) out += `# ${this.meta}\n`;
    out += HEADER + '\n';
    for (const l of this.lines) out += l + '\n';
    return out;
  }

  get size(): number {
    return this.lines.length;
  }

  private push(line: string): void {
    this.lines.push(line);
    while (this.lines.length > this.capacity) this.lines.shift();
  }
}
