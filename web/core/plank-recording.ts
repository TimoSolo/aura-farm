// Port of android/core/.../PlankRecording.kt. Reads and writes exactly the format in docs/DATA.md, so a recording made
// by either app opens in the other. Joint values are Float32Arrays: Kotlin's FloatArray.
import {
  f32,
  formatFixed,
  isNotBlank,
  lines,
  parseBooleanStrict,
  parseFloatOrNull,
  parseFloatStrict,
  parseLongStrict,
} from './jvm.ts';
import { type Landmark } from './plank-pose.ts';
import { plankTarget, type PlankTarget } from './plank-target.ts';
import { LOGGED } from './pose-log.ts';
import { formatInstant, parseInstant, type Instant } from './time.ts';

/**
 * One sampled moment of a plank, for replaying it later on the summary card.
 * [tMs] is relative to the plank's start (negative = the lead-in), [grade] is 0 no body, 1 not a plank, 2 ok, 3 perfect,
 * [hipDeg] is null when the hip angle could not be measured, and [joints] holds the x,y of [LOGGED] joints
 * (NaN for a joint that was not visible) or is null when no body was seen. [aura] and [hipDeg] are floats.
 */
export interface RecFrame {
  readonly tMs: number;
  readonly grade: number;
  readonly aura: number;
  readonly hipDeg: number | null;
  readonly joints: Float32Array | null;
}

export function recFrame(tMs: number, grade: number, aura: number, hipDeg: number | null, joints: Float32Array | null): RecFrame {
  return { tMs, grade, aura: f32(aura), hipDeg: hipDeg === null ? null : f32(hipDeg), joints };
}

/** Where a plank happened: the background of its session and its card. Add a location here and in the app's drawing. */
export type Scene = 'farm';
export const SCENES: readonly Scene[] = ['farm'];

/** The scene saved as [id]; planks from before locations existed, and ids this version does not know, are on the farm. */
export function sceneFromId(id: string | null | undefined): Scene {
  return SCENES.find((s) => s === id) ?? 'farm';
}

/** A finished plank, kept so its card can be replayed. [mirror] is true for the front camera (the preview is mirrored). */
export interface PlankRecording {
  readonly startedAt: Instant;
  /** A float. */
  readonly aspect: number;
  readonly mirror: boolean;
  readonly goalMs: number;
  readonly durationMs: number;
  readonly completed: boolean;
  readonly frames: readonly RecFrame[];
  /** The green goal zone as it was when the plank started, drawn on the form tile. */
  readonly target: PlankTarget | null;
  /** The location, drawn behind the skeleton on the card. */
  readonly scene: Scene;
}

/** x,y for each of [LOGGED]. Older recordings hold only the first 26 (no eyes, ears or mouth) and are padded. */
export const JOINT_VALUES = 2 * LOGGED.length;
const LEGACY_VALUES = 26;

/** Plain text, one file per plank: a `#plank` header line, then `t_ms,grade,aura,hip,x0,y0,...` rows. */
export const PlankRecordingCodec = {
  JOINT_VALUES,

  encode(r: PlankRecording): string {
    const t = r.target;
    const target = t
      ? ` target=${formatFixed(t.ax, 4)};${formatFixed(t.ay, 4)};${formatFixed(t.bx, 4)};${formatFixed(t.by, 4)};${formatFixed(t.halfWidth, 4)};${t.side}`
      : '';
    let out =
      `#plank v1 startedAt=${formatInstant(r.startedAt)} aspect=${formatFixed(r.aspect, 4)} mirror=${r.mirror} ` +
      `goalMs=${r.goalMs} durationMs=${r.durationMs} completed=${r.completed} scene=${r.scene}${target}\n`;
    for (const fr of r.frames) {
      out += `${fr.tMs},${fr.grade},${formatFixed(fr.aura, 2)},${fr.hipDeg === null ? '' : formatFixed(fr.hipDeg, 1)}`;
      for (let k = 0; k < JOINT_VALUES; k++) {
        out += ',';
        const v = fr.joints?.[k];
        if (v !== undefined && !Number.isNaN(v)) out += formatFixed(v, 3);
      }
      out += '\n';
    }
    return out;
  },

  /** Null if the text is not a recording. Malformed rows are skipped. */
  decode(text: string): PlankRecording | null {
    const rows = lines(text).filter(isNotBlank);
    const head = rows.shift();
    if (head === undefined || !head.startsWith('#plank v1')) return null;
    const kv = new Map<string, string>();
    for (const p of head.split(' ').slice(2)) {
      const i = p.indexOf('=');
      if (i >= 0) kv.set(p.slice(0, i), p.slice(i + 1));
    }
    const need = (key: string) => {
      const v = kv.get(key);
      if (v === undefined) throw new Error(`Missing ${key}`);
      return v;
    };
    try {
      const frames: RecFrame[] = [];
      for (const line of rows) {
        const p = line.split(',');
        if (p.length !== 4 + JOINT_VALUES && p.length !== 4 + LEGACY_VALUES) continue;
        const rest = p.slice(4);
        const joints = rest.every((v) => v === '')
          ? null
          : Float32Array.from({ length: JOINT_VALUES }, (_, k) => {
              const v = p[4 + k];
              return v === undefined ? NaN : (parseFloatOrNull(v) ?? NaN);
            });
        frames.push({
          tMs: parseLongStrict(p[0]!),
          grade: parseLongStrict(p[1]!),
          aura: parseFloatStrict(p[2]!),
          hipDeg: parseFloatOrNull(p[3]!),
          joints,
        });
      }
      const target = kv.get('target')?.split(';');
      return {
        startedAt: parseInstant(need('startedAt')),
        aspect: parseFloatStrict(need('aspect')),
        mirror: parseBooleanStrict(need('mirror')),
        goalMs: parseLongStrict(need('goalMs')),
        durationMs: parseLongStrict(need('durationMs')),
        completed: parseBooleanStrict(need('completed')),
        frames,
        scene: sceneFromId(kv.get('scene')),
        target:
          target && target.length === 6
            ? plankTarget(
                parseFloatStrict(target[0]!),
                parseFloatStrict(target[1]!),
                parseFloatStrict(target[2]!),
                parseFloatStrict(target[3]!),
                parseFloatStrict(target[4]!),
                sideOf(target[5]!),
              )
            : null,
      };
    } catch {
      return null;
    }
  },
};

/** Kotlin keeps the first character of the side, whatever it is; a recording only ever holds L or R. */
function sideOf(s: string): 'L' | 'R' {
  if (s.length === 0) throw new Error('Empty side');
  return s[0] === 'L' ? 'L' : 'R';
}

/**
 * Collects samples (about 4 a second) from the moment a session opens, so that when the plank starts the seconds
 * before it are still there as lead-in. Keeps only the most recent [capacity] samples.
 */
export class PlankRecorder {
  private samples: RecFrame[] = [];
  private lastMs: number | null = null;

  constructor(
    private readonly capacity = 500,
    private readonly minIntervalMs = 250,
    private readonly leadInMs = 10_000,
  ) {}

  get size(): number {
    return this.samples.length;
  }

  clear(): void {
    this.samples = [];
    this.lastMs = null;
  }

  /** [tMs] is on any steady clock; [grade] is 0..3, see [RecFrame]. Skipped if the last sample was too recent. */
  add(tMs: number, grade: number, aura: number, hipDeg: number | null, joints: Float32Array | null): void {
    if (this.lastMs !== null && tMs - this.lastMs < this.minIntervalMs) return;
    this.lastMs = tMs;
    this.samples.push(recFrame(tMs, grade, aura, hipDeg, joints));
    while (this.samples.length > this.capacity) this.samples.shift();
  }

  /** The samples from [leadInMs] before [plankStartMs] up to [untilMs], with times made relative to the plank start. */
  framesFor(plankStartMs: number, untilMs: number): RecFrame[] {
    return this.samples
      .filter((s) => s.tMs >= plankStartMs - this.leadInMs && s.tMs <= untilMs)
      .map((s) => ({ ...s, tMs: s.tMs - plankStartMs }));
  }
}

/** The joint values for a pose, in [LOGGED] order; a joint below [minVisibility] is NaN. */
export function jointsOf(landmarks: readonly Landmark[], minVisibility: number = f32(0.3)): Float32Array {
  const out = new Float32Array(JOINT_VALUES);
  LOGGED.forEach((idx, k) => {
    const l = landmarks[idx];
    const ok = l !== undefined && l.visibility >= minVisibility;
    out[2 * k] = ok ? l.x : NaN;
    out[2 * k + 1] = ok ? l.y : NaN;
  });
  return out;
}
