import { describe, expect, it } from 'vitest';
import { rnd } from './rnd.ts';

describe('rnd', () => {
  it("matches BoneArt.kt's rnd bit for bit (answers from Java's Int arithmetic)", () => {
    const java: [number, number][] = [
      [0, 0x0], [1, 0x3f2b4527], [2, 0x3f7030f6], [7, 0x3f7b073c], [131, 0x3f5ba4c1], [977, 0x3f1477ec],
      [-5, 0x3f737e2b], [123456, 0x3f0fb1b2], [2147483647, 0x3ec75ce8], [-2147483648, 0x3f74f1b9], [900, 0x3f266a9e],
      [1000003, 0x3f4b4d80],
    ];
    const view = new DataView(new ArrayBuffer(4));
    for (const [seed, bits] of java) {
      view.setUint32(0, bits);
      expect(rnd(seed), `rnd(${seed})`).toBe(view.getFloat32(0));
    }
  });
});
