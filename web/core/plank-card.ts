// Port of android/core/.../PlankCard.kt. This side works in doubles in Kotlin too; the stats it hands back are Floats.
import { f32 } from './jvm.ts';
import { JOINT_VALUES, type PlankRecording } from './plank-recording.ts';

export interface CardStats {
  /** Floats, or null when the hip angle was never measured. */
  readonly avgHipDeg: number | null;
  readonly minHipDeg: number | null;
  readonly maxHipDeg: number | null;
  /** 0..1 of the plank's time graded perfect (a float). */
  readonly perfectFraction: number;
  readonly bestStreakMs: number;
}

/**
 * Everything the summary card draws, prepared from a [PlankRecording]: the hip angle, grade, aura and joints smoothed
 * over time (so replaying looks calm rather than jittery), and where the plank stops being a plank.
 * Times are seconds relative to the plank start.
 */
export class CardTrack {
  readonly n: number;
  readonly t: Float64Array;
  readonly hip: Float64Array;
  /** 0 = not a plank, 0.5 = ok, 1 = perfect, smoothed: drives the colours. */
  readonly gradeScore: Float64Array;
  readonly aura: Float64Array;
  /** The slow-building bonus (0..1): grows over about 15 s of perfect form, fades over about 4 s without it. */
  readonly streak: Float64Array;
  /** Per frame: the smoothed joint values (NaN = missing), or null when no body was seen. */
  readonly joints: (Float64Array | null)[];
  /**
   * Where the timer stops: the last frame of perfect form that is still before the final curve out. It needs two
   * perfect samples in a row (a lone blip does not count), a smoothed grade of at least ok, and the smoothed hip
   * still near its usual angle, so the form does not read as dropped at the end. With no such frame, the last frame
   * that is ok with the hip near its usual angle.
   */
  readonly stopS: number;
  readonly startS: number;
  readonly endS: number;
  readonly stats: CardStats;

  constructor(readonly rec: PlankRecording) {
    const frames = rec.frames;
    const n = (this.n = frames.length);
    const t = (this.t = Float64Array.from(frames, (f) => f.tMs / 1000.0));
    const rawGrade = frames.map((f) => f.grade);
    const rawHip = Float64Array.from(frames, (f) => (f.hipDeg === null ? NaN : f.hipDeg));

    this.hip = gaussian(t, rawHip, 0.6, true);
    this.gradeScore = gaussian(
      t,
      Float64Array.from(rawGrade, (g) => (g === 3 ? 1.0 : g === 2 ? 0.5 : 0.0)),
      0.7,
      false,
    );
    this.aura = gaussian(t, Float64Array.from(frames, (f) => f.aura), 0.5, false);

    const streak = new Float64Array(n);
    let s = 0.0;
    for (let i = 0; i < n; i++) {
      const dt = i === 0 ? 0.0 : t[i]! - t[i - 1]!;
      const target = rawGrade[i] === 3 ? 1.0 : 0.0;
      s += (target - s) * (1 - Math.exp(-dt / (target > s ? 15.0 : 4.0)));
      streak[i] = s;
    }
    this.streak = streak;

    const sm = Array.from({ length: JOINT_VALUES }, (_, k) =>
      gaussian(t, Float64Array.from(frames, (f) => (f.joints ? f.joints[k]! : NaN)), 0.3, true),
    );
    this.joints = frames.map((f, i) => (f.joints === null ? null : Float64Array.from(sm, (col) => col[i]!)));

    const hip = this.hip;
    const gradeScore = this.gradeScore;
    const durS = rec.durationMs / 1000.0;
    const inPlank: number[] = [];
    for (let i = 0; i < n; i++) if (t[i]! >= 0 && t[i]! <= durS) inPlank.push(i);
    const hs = inPlank
      .map((i) => hip[i]!)
      .filter((v) => !Number.isNaN(v))
      .sort((a, b) => a - b);
    const thr = Math.max(160.0, (hs.length === 0 ? 170.0 : hs[Math.floor(hs.length / 2)]!) - 6.0);
    const nearUsual = (i: number) => Number.isNaN(hip[i]!) || hip[i]! >= thr;
    const lastWhere = (ok: (i: number) => boolean) => {
      for (let k = inPlank.length - 1; k >= 0; k--) if (ok(inPlank[k]!)) return inPlank[k]!;
      return null;
    };
    const perfectStop = lastWhere(
      (i) => i > 0 && rawGrade[i] === 3 && rawGrade[i - 1] === 3 && gradeScore[i]! >= 0.5 && nearUsual(i),
    );
    const okStop = perfectStop === null ? lastWhere((i) => rawGrade[i]! >= 2 && nearUsual(i)) : null;
    const stop = perfectStop !== null ? t[perfectStop]! : okStop !== null ? t[okStop]! : 0.0;
    const stopS = (this.stopS = Math.min(Math.max(stop, 1.0), Math.max(durS, 1.0)));

    this.startS = n === 0 ? 0.0 : t[0]!;
    this.endS = n === 0 ? 0.0 : t[n - 1]!;

    let perf = 0.0;
    let tot = 0.0;
    let run3 = 0.0;
    let best = 0.0;
    let sum = 0.0;
    let cnt = 0.0;
    let mn = Number.MAX_VALUE;
    let mx = 0.0;
    for (let i = 0; i < n; i++) {
      if (t[i]! < 0) continue;
      if (t[i]! >= stopS) break;
      const next = i < n - 1 ? t[i + 1]! : t[i]! + 0.25;
      const dt = Math.min(next - t[i]!, stopS - t[i]!);
      tot += dt;
      if (rawGrade[i] === 3) {
        perf += dt;
        run3 += dt;
        best = Math.max(best, run3);
      } else {
        run3 = 0.0;
      }
      const h = hip[i]!;
      if (!Number.isNaN(h)) {
        sum += h * dt;
        cnt += dt;
        mn = Math.min(mn, h);
        mx = Math.max(mx, h);
      }
    }
    this.stats = {
      avgHipDeg: cnt > 0 ? f32(sum / cnt) : null,
      minHipDeg: cnt > 0 ? f32(mn) : null,
      maxHipDeg: cnt > 0 ? f32(mx) : null,
      perfectFraction: tot > 0 ? f32(perf / tot) : 0,
      bestStreakMs: Math.trunc(best * 1000),
    };
  }

  /** Index of the last frame at or before [tSec] (0 if before the first). */
  indexAt(tSec: number): number {
    let lo = 0;
    let hi = this.n - 1;
    while (lo < hi) {
      const m = Math.floor((lo + hi + 1) / 2);
      if (this.t[m]! <= tSec) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
}

/** Symmetric Gaussian smoothing over time. NaN is "missing": it is ignored as input, and kept as NaN when [keepMissing]. */
export function gaussian(t: Float64Array, v: Float64Array, sigma: number, keepMissing: boolean): Float64Array {
  const n = v.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (keepMissing && Number.isNaN(v[i]!)) {
      out[i] = NaN;
      continue;
    }
    let s = 0.0;
    let w = 0.0;
    let j = i;
    while (j >= 0 && t[i]! - t[j]! < 3 * sigma) {
      if (!Number.isNaN(v[j]!)) {
        const d = t[i]! - t[j]!;
        const k = Math.exp((-d * d) / (2 * sigma * sigma));
        s += k * v[j]!;
        w += k;
      }
      j--;
    }
    j = i + 1;
    while (j < n && t[j]! - t[i]! < 3 * sigma) {
      if (!Number.isNaN(v[j]!)) {
        const d = t[j]! - t[i]!;
        const k = Math.exp((-d * d) / (2 * sigma * sigma));
        s += k * v[j]!;
        w += k;
      }
      j++;
    }
    out[i] = w > 0 ? s / w : NaN;
  }
  return out;
}
