import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { androidColor, parseVector, toSvg } from './vector.ts';

const res = (name: string) =>
  readFileSync(resolve(import.meta.dirname, '../../android/app/src/main/res/drawable', name + '.xml'), 'utf8');

describe('androidColor', () => {
  it('reads alpha first, as Android writes it', () => {
    expect(androidColor('#26FFF3C4')).toEqual({ color: '#FFF3C4', opacity: 0.149 });
    expect(androidColor('#FF082F7A')).toEqual({ color: '#082F7A', opacity: 1 });
    expect(androidColor('#0b4db0')).toEqual({ color: '#0B4DB0', opacity: 1 });
    expect(androidColor('#8F00')).toEqual({ color: '#FF0000', opacity: 0.533 });
  });
  it('refuses what it cannot read', () => {
    expect(() => androidColor('@color/navy')).toThrow();
  });
});

describe('parseVector', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:pathData="M0,0 L108,0 L108,108 Z">
        <aapt:attr name="android:fillColor">
            <gradient android:startX="0" android:startY="0" android:endX="108" android:endY="108" android:type="linear">
                <item android:offset="0" android:color="#FF1976E8" />
                <item android:offset="1" android:color="#805CD6FF" />
            </gradient>
        </aapt:attr>
    </path>
    <path android:fillColor="#FF0B4DB0" android:fillType="evenOdd" android:pathData="M1,1 L2,2 Z" />
    <path android:pathData="M3,3 L4,4" android:strokeColor="#26FFF3C4" android:strokeWidth="10.0" android:strokeLineJoin="round" android:strokeLineCap="round" />
</vector>`;

  it('converts fills, gradients, strokes and fill rules', () => {
    const v = parseVector(xml, 'x');
    expect(v.width).toBe(108);
    expect(v.defs).toEqual([
      '<linearGradient id="x0" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="108" y2="108">' +
        '<stop offset="0" stop-color="#1976E8"/><stop offset="1" stop-color="#5CD6FF" stop-opacity="0.502"/></linearGradient>',
    ]);
    expect(v.paths).toEqual([
      '<path d="M0,0 L108,0 L108,108 Z" fill="url(#x0)"/>',
      '<path d="M1,1 L2,2 Z" fill="#0B4DB0" fill-rule="evenodd"/>',
      '<path d="M3,3 L4,4" fill="none" stroke="#FFF3C4" stroke-opacity="0.149" stroke-width="10.0" ' +
        'stroke-linejoin="round" stroke-linecap="round"/>',
    ]);
  });

  it('fails on anything it does not understand rather than drawing it wrong', () => {
    expect(() => parseVector(xml.replace('<path android:fillColor', '<group/><path android:fillColor'))).toThrow(/Unsupported/);
    expect(() => parseVector(xml.replace('android:fillType', 'android:fillAlpha'))).toThrow(/fillAlpha/);
    expect(() => parseVector(xml.replace('android:type="linear"', 'android:type="radial"'))).toThrow(/radial/);
  });

  it('reads the real launcher icon and mascot', () => {
    const bg = parseVector(res('ic_launcher_background'), 'b');
    const fg = parseVector(res('ic_launcher_foreground'), 'f');
    expect(bg.paths).toHaveLength(2);
    expect(bg.defs).toHaveLength(1);
    expect(fg.paths).toHaveLength(18);
    expect(parseVector(res('ic_chicken')).paths).toHaveLength(28);

    const svg = toSvg([bg, fg], [14, 14, 80, 80]);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="14 14 80 80"><defs>/);
    expect(svg.indexOf('fill="url(#b0)"')).toBeLessThan(svg.indexOf('stroke="#FFF3C4"'));
  });
});
