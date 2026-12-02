// Port of android/core/.../AuraMeter.kt. [value] and [streak] are Floats in Kotlin; rounded the same way here.
import { f32 } from './jvm.ts';

/**
 * The gold aura around a perfect plank. Two signals, both 0..1:
 *  - [value]: the glow itself. Builds within a few seconds of perfect form and fades quickly when it isn't.
 *  - [streak]: how long the form has been held. Builds slowly (so it is still growing at 60 seconds) and drains
 *    steadily; it drives the size of the glow and the number of sparkles.
 */
export class AuraMeter {
  private _value = 0;
  private _streak = 0;
  private lastMs: number | null = null;

  constructor(
    private readonly riseTauMs = 2_000,
    private readonly fallTauMs = 600,
    private readonly streakRiseTauMs = 15_000,
    private readonly streakFallTauMs = 4_000,
  ) {}

  get value(): number {
    return this._value;
  }

  get streak(): number {
    return this._streak;
  }

  update(nowMs: number, perfect: boolean): number {
    const dt = f32(this.lastMs === null ? 0 : Math.max(nowMs - this.lastMs, 0));
    this.lastMs = nowMs;
    const target = perfect ? 1 : 0;
    const step = (from: number, tau: number) =>
      f32(from + f32(f32(target - from) * f32(1 - f32(Math.exp(f32(-dt / f32(tau)))))));
    this._value = step(this._value, target > this._value ? this.riseTauMs : this.fallTauMs);
    this._streak = step(this._streak, target > this._streak ? this.streakRiseTauMs : this.streakFallTauMs);
    return this._value;
  }

  reset(): void {
    this._value = 0;
    this._streak = 0;
    this.lastMs = null;
  }
}
