// The deterministic hash behind every wobble, sparkle and tree (BoneArt.kt rnd), in 32-bit integer arithmetic exactly as
// Kotlin's Int does it, so a skeleton or a field drawn on the web is the same drawing as on Android.

/** A cheap deterministic hash to a float in 0..1, so every wobble stays the same from frame to frame. */
export function rnd(seed: number): number {
  let x = Math.imul(seed | 0, -1640531527);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d);
  x ^= x >>> 12;
  x = Math.imul(x, 0x297a2d39);
  x ^= x >>> 15;
  return Math.fround((x & 0xffffff) / 16777216);
}
