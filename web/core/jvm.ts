// What the Kotlin code gets from the JVM for free, reproduced so the port gives the same answers (web/SPEC.md §4).
//
// Float: Kotlin's Float is IEEE single precision, and android/core does much of its arithmetic in it (the tracker's
// filter, the aura, the green zone). JavaScript has only doubles, so each Float operation is written as f32(...) round
// the double result: for +, -, * and / of two floats that gives exactly the float result. exp and hypot are computed
// in double (as Kotlin does) then rounded, so they match unless the two runtimes' doubles differ in the last bit right on a
// float rounding boundary.
//
// Formatting: Java's "%.2f" rounds half-up from the shortest decimal form of the number, where toFixed rounds the exact
// binary value: Java writes 1.005 as "1.01", toFixed(2) gives "1.00". The file formats are written with Java's rule.

/** Rounds to the nearest 32-bit float: Kotlin's Float. */
export const f32 = Math.fround;

/** Float.MAX_VALUE */
export const FLOAT_MAX = 3.4028234663852886e38;

const DECIMAL = /^[+-]?(NaN|Infinity|((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?))[fFdD]?$/;

/**
 * Kotlin's String.toFloatOrNull (Java's Float.parseFloat): surrounding whitespace allowed, an optional f/d suffix.
 * Rounds the decimal to a double and then to a float, where Java goes straight to a float; the two differ only for
 * decimals that land exactly half-way between two floats once rounded to a double, which a 3-4 digit number cannot.
 */
export function parseFloatOrNull(s: string): number | null {
  const t = s.trim();
  if (!DECIMAL.test(t)) return null;
  return f32(Number(t.replace(/[fFdD]$/, '')));
}

/** Kotlin's String.toFloat: throws where [parseFloatOrNull] gives null. */
export function parseFloatStrict(s: string): number {
  const v = parseFloatOrNull(s);
  if (v === null) throw new Error(`Not a float: "${s}"`);
  return v;
}

/** Kotlin's String.toLong / toInt: an optional sign and digits, nothing else. Throws otherwise. */
export function parseLongStrict(s: string): number {
  if (!/^[+-]?\d+$/.test(s)) throw new Error(`Not an integer: "${s}"`);
  const v = Number(s);
  if (!Number.isSafeInteger(v)) throw new Error(`Integer out of range: "${s}"`);
  return v;
}

/** Kotlin's String.toBooleanStrict. */
export function parseBooleanStrict(s: string): boolean {
  if (s === 'true') return true;
  if (s === 'false') return false;
  throw new Error(`Not a boolean: "${s}"`);
}

/**
 * Java's String.format(Locale.ROOT, "%.{digits}f", v). A Kotlin Float is widened to a double first, as Java does,
 * so pass the float value itself.
 */
export function formatFixed(v: number, digits: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  const negative = v < 0 || Object.is(v, -0);
  // The shortest digits that identify the double, and where the decimal point goes.
  const [mantissa, exp] = Math.abs(v).toExponential().split('e') as [string, string];
  const sig = mantissa.replace('.', '');
  const point = Number(exp) + 1; // digits before the decimal point
  // All the digits as an integer string scaled by 10^digits, rounded half-up on the first dropped digit.
  const keep = point + digits;
  let whole: string;
  if (keep < 0) {
    whole = '0';
  } else {
    const padded = sig.padEnd(keep + 1, '0');
    whole = padded.slice(0, keep) || '0';
    if (Number(padded[keep]) >= 5) whole = increment(whole);
  }
  whole = whole.padStart(digits + 1, '0');
  const intPart = whole.slice(0, whole.length - digits).replace(/^0+(?=\d)/, '');
  const frac = whole.slice(whole.length - digits);
  return (negative ? '-' : '') + intPart + (digits > 0 ? '.' + frac : '');
}

function increment(digits: string): string {
  const d = [...digits];
  for (let i = d.length - 1; i >= 0; i--) {
    if (d[i] === '9') {
      d[i] = '0';
    } else {
      d[i] = String(Number(d[i]) + 1);
      return d.join('');
    }
  }
  return '1' + d.join('');
}

/** Math.floorMod */
export function floorMod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** Math.toDegrees (Java 9+: a multiplication by this constant). */
export function toDegrees(rad: number): number {
  return rad * 57.29577951308232;
}

/** Kotlin's String.lineSequence(): splits on \r\n, \n and \r. */
export function lines(text: string): string[] {
  return text.split(/\r\n|\n|\r/);
}

/** Kotlin's isNotBlank. */
export function isNotBlank(s: string): boolean {
  return s.trim().length > 0;
}
