// Converts an Android vector drawable (the XML in android/app/src/main/res/drawable) to SVG, so the web app draws its icon
// and mascot from the same files as the Android app instead of a copy that could drift (web/SPEC.md §3).
//
// It handles what tools/make_icon.py and tools/make_mascot.py write, and nothing more: <vector> with <path> children;
// fill and stroke colours as #RRGGBB or #AARRGGBB; stroke width, join and cap; fillType="evenOdd"; and a linear
// <gradient> given as an <aapt:attr name="android:fillColor"> child. Anything else throws, so a new feature in the
// generators fails the build instead of drawing wrong.

export interface VectorDrawable {
  width: number;
  height: number;
  /** SVG elements for <defs> (gradients). */
  defs: string[];
  /** SVG <path> elements, in drawing order. */
  paths: string[];
}

const ATTR = /android:(\w+)="([^"]*)"/g;

function attrs(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(ATTR)) out[m[1]!] = m[2]!;
  return out;
}

/** An Android colour (#RGB, #ARGB, #RRGGBB or #AARRGGBB) as SVG colour and opacity. */
export function androidColor(value: string): { color: string; opacity: number } {
  const hex = value.replace(/^#/, '');
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(full)) throw new Error(`Unsupported colour: ${value}`);
  const argb = full.length === 6 ? 'FF' + full : full;
  const opacity = parseInt(argb.slice(0, 2), 16) / 255;
  return { color: '#' + argb.slice(2).toUpperCase(), opacity: Math.round(opacity * 1000) / 1000 };
}

function paint(kind: 'fill' | 'stroke', value: string): string {
  const { color, opacity } = androidColor(value);
  return opacity === 1 ? ` ${kind}="${color}"` : ` ${kind}="${color}" ${kind}-opacity="${opacity}"`;
}

const KNOWN_PATH_ATTRS = new Set([
  'pathData', 'fillColor', 'strokeColor', 'strokeWidth', 'strokeLineJoin', 'strokeLineCap', 'fillType',
]);

export function parseVector(xml: string, idPrefix = 'g'): VectorDrawable {
  const vector = /<vector\b([^>]*)>/.exec(xml);
  if (!vector) throw new Error('Not a vector drawable: no <vector> element');
  const va = attrs(vector[1]!);
  const width = Number(va.viewportWidth);
  const height = Number(va.viewportHeight);
  if (!(width > 0 && height > 0)) throw new Error('Vector drawable has no viewport size');

  const body = xml.slice(vector.index + vector[0].length).replace(/<\/vector>\s*$/, '');
  const leftover = body
    .replace(/<path\b[^>]*?\/>/g, '')
    .replace(/<path\b[^>]*?>[\s\S]*?<\/path>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (leftover) throw new Error(`Unsupported vector drawable content: ${leftover.slice(0, 80)}`);

  const defs: string[] = [];
  const paths: string[] = [];
  for (const m of body.matchAll(/<path\b([^>]*?)(?:\/>|>([\s\S]*?)<\/path>)/g)) {
    const a = attrs(m[1]!);
    for (const key of Object.keys(a)) {
      if (!KNOWN_PATH_ATTRS.has(key)) throw new Error(`Unsupported path attribute: android:${key}`);
    }
    if (!a.pathData) throw new Error('Path without pathData');
    let out = `<path d="${a.pathData}"`;

    const inner = m[2]?.trim();
    if (inner) {
      const id = `${idPrefix}${defs.length}`;
      defs.push(gradient(inner, id));
      out += ` fill="url(#${id})"`;
    } else {
      out += a.fillColor ? paint('fill', a.fillColor) : ' fill="none"';
    }
    if (a.fillType) {
      if (a.fillType !== 'evenOdd' && a.fillType !== 'nonZero') throw new Error(`Unsupported fillType: ${a.fillType}`);
      if (a.fillType === 'evenOdd') out += ' fill-rule="evenodd"';
    }
    if (a.strokeColor) {
      out += paint('stroke', a.strokeColor);
      out += ` stroke-width="${a.strokeWidth ?? '0'}"`;
      if (a.strokeLineJoin) out += ` stroke-linejoin="${a.strokeLineJoin}"`;
      if (a.strokeLineCap) out += ` stroke-linecap="${a.strokeLineCap}"`;
    }
    paths.push(out + '/>');
  }
  return { width, height, defs, paths };
}

function gradient(inner: string, id: string): string {
  const attr = /^<aapt:attr\s+name="android:fillColor"\s*>([\s\S]*)<\/aapt:attr>$/.exec(inner);
  if (!attr) throw new Error(`Unsupported path child: ${inner.slice(0, 80)}`);
  const g = /<gradient\b([^>]*)>([\s\S]*?)<\/gradient>/.exec(attr[1]!);
  if (!g) throw new Error('aapt:attr without a <gradient>');
  const ga = attrs(g[1]!);
  if (ga.type !== 'linear') throw new Error(`Unsupported gradient type: ${ga.type}`);
  const stops = [...g[2]!.matchAll(/<item\b([^>]*)\/>/g)].map((s) => {
    const sa = attrs(s[1]!);
    const { color, opacity } = androidColor(sa.color ?? '');
    const op = opacity === 1 ? '' : ` stop-opacity="${opacity}"`;
    return `<stop offset="${sa.offset}" stop-color="${color}"${op}/>`;
  });
  return (
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ` +
    `x1="${ga.startX}" y1="${ga.startY}" x2="${ga.endX}" y2="${ga.endY}">${stops.join('')}</linearGradient>`
  );
}

/**
 * Stacks vector drawables of the same viewport (e.g. an adaptive icon's background and foreground) into one SVG.
 * [viewBox] crops it, in viewport units; the default is the whole viewport.
 */
export function toSvg(layers: VectorDrawable[], viewBox?: [number, number, number, number]): string {
  const first = layers[0];
  if (!first) throw new Error('No layers');
  const [x, y, w, h] = viewBox ?? [0, 0, first.width, first.height];
  const defs = layers.flatMap((l) => l.defs);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') +
    layers.flatMap((l) => l.paths).join('') +
    '</svg>'
  );
}
