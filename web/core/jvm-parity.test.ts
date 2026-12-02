// Checks jvm.ts and time.ts against answers from a real JVM (testdata/java-reference.txt, written by
// testdata/JavaReference.java): number formatting, float parsing, exp and hypot rounded to float, Instant text, and
// java.time zone rules across DST changes. These are what the ported rules and file formats stand on.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { f32, formatFixed, parseFloatStrict } from './jvm.ts';
import { atZone, formatInstant, localDate, localTime, parseInstant, toLocalDateTime } from './time.ts';

const rows = readFileSync(resolve(import.meta.dirname, 'testdata/java-reference.txt'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split(' '));
const tagged = (tag: string) => rows.filter((r) => r[0] === tag).map((r) => r.slice(1));

const view = new DataView(new ArrayBuffer(8));
const floatOfBits = (hex: string) => (view.setUint32(0, parseInt(hex, 16)), view.getFloat32(0));
const bitsOfFloat = (v: number) => (view.setFloat32(0, v), view.getUint32(0).toString(16));
const doubleOfBits = (hex: string) => (view.setBigUint64(0, BigInt('0x' + hex)), view.getFloat64(0));

/** Collects the rows where the port disagrees, so a failure shows all of them at once. */
function mismatches<T extends string[]>(data: T[], check: (r: T) => string | null): string[] {
  return data.map(check).filter((m): m is string => m !== null);
}

describe('jvm.ts against Java', () => {
  it('formats a Float as String.format("%.Nf") does', () => {
    const bad = mismatches(tagged('F'), ([bits, digits, want]) => {
      const got = formatFixed(floatOfBits(bits!), Number(digits));
      return got === want ? null : `${floatOfBits(bits!)} %.${digits}f: java ${want}, port ${got}`;
    });
    expect(bad).toEqual([]);
  });

  it('formats a Double as String.format("%.Nf") does', () => {
    const bad = mismatches(tagged('D'), ([bits, digits, want]) => {
      const got = formatFixed(doubleOfBits(bits!), Number(digits));
      return got === want ? null : `${doubleOfBits(bits!)} %.${digits}f: java ${want}, port ${got}`;
    });
    expect(bad).toEqual([]);
  });

  it('parses decimals to the same Float as Float.parseFloat', () => {
    const bad = mismatches(tagged('P'), ([s, bits]) => {
      const got = bitsOfFloat(parseFloatStrict(s!));
      return got === bits ? null : `${s}: java ${bits}, port ${got}`;
    });
    expect(bad).toEqual([]);
  });

  it('rounds exp to the same Float as kotlin.math.exp(Float)', () => {
    const bad = mismatches(tagged('E'), ([x, want]) => {
      const got = bitsOfFloat(f32(Math.exp(floatOfBits(x!))));
      return got === want ? null : `exp(${floatOfBits(x!)}): java ${want}, port ${got}`;
    });
    expect(bad).toEqual([]);
  });

  it('gives the same hypot, as a Float and as a Double', () => {
    const bad = mismatches(tagged('H'), ([p, q, wantF, wantD]) => {
      const h = Math.hypot(floatOfBits(p!), floatOfBits(q!));
      const okF = bitsOfFloat(f32(h)) === wantF;
      const okD = h === doubleOfBits(wantD!);
      return okF && okD ? null : `hypot(${floatOfBits(p!)}, ${floatOfBits(q!)}): float ${okF}, double ${okD}`;
    });
    // A double-precision hypot may differ in the last bit between runtimes; the float the Kotlin uses must not.
    expect(bad.filter((m) => m.includes('float false'))).toEqual([]);
  });
});

describe('time.ts against java.time', () => {
  it('parses and writes Instants as Instant.parse and toString do, keeping every digit', () => {
    const bad = mismatches(tagged('I'), ([text, sec, nano]) => {
      const i = parseInstant(text!);
      const ok = i.epochSecond === Number(sec) && i.nano === Number(nano) && formatInstant(i) === text;
      return ok ? null : `${text}: got ${i.epochSecond}.${i.nano} -> ${formatInstant(i)}`;
    });
    expect(bad).toEqual([]);
  });

  it('finds the local date and time of an instant in a zone', () => {
    const bad = mismatches(tagged('Z'), ([zone, sec, date, h, m, s]) => {
      const got = toLocalDateTime({ epochSecond: Number(sec), nano: 0 }, zone!);
      const ok = got.date === date && got.time.hour === Number(h) && got.time.minute === Number(m) && got.time.second === Number(s);
      return ok ? null : `${zone} ${sec}: java ${date} ${h}:${m}:${s}, port ${got.date} ${got.time.hour}:${got.time.minute}:${got.time.second}`;
    });
    expect(bad).toEqual([]);
  });

  it('places a local time in a zone as atZone does, through DST gaps and overlaps', () => {
    const bad = mismatches(tagged('A'), ([zone, date, h, m, sec]) => {
      const [y, mo, d] = date!.split('-').map(Number) as [number, number, number];
      const got = atZone({ date: localDate(y, mo, d), time: localTime(Number(h), Number(m)) }, zone!).epochSecond;
      return got === Number(sec) ? null : `${zone} ${date} ${h}:${m}: java ${sec}, port ${got}`;
    });
    expect(bad).toEqual([]);
  });
});
