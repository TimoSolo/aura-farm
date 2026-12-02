// Vite plugins for the web app. They run in Node at build time (and in the dev server).
import { execFileSync } from 'node:child_process';
import { createReadStream, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import type { Plugin } from 'vite';
import { injectPrecache, precacheList } from './precache.ts';
import { parseVector, toSvg } from './vector.ts';

const ANDROID_RES = resolve(import.meta.dirname, '../../android/app/src/main/res');
const drawable = (name: string) => join(ANDROID_RES, 'drawable', name + '.xml');

const ICON_SOURCES = [drawable('ic_launcher_background'), drawable('ic_launcher_foreground')];
const CHICKEN_SOURCE = drawable('ic_chicken');

// The adaptive icon is 108 units with its art inside the middle 66. A maskable icon may lose everything outside a
// circle of 40% of its size round the centre, which the whole 108 square satisfies (the letters' far corners are 40.5
// units out, against 43.2). The whole square also makes the best plain icon: any tighter crop cuts the sparkles off.

function png(svg: string, size: number): Buffer {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

/** The icons and the mascot, drawn from the Android vector drawables. */
export function androidAssets(): Plugin {
  const make = (): Record<string, string | Buffer> => {
    const layers = ICON_SOURCES.map((f, i) => parseVector(readFileSync(f, 'utf8'), `icon${i}g`));
    const icon = toSvg(layers);
    return {
      'icon.svg': icon,
      'icon-192.png': png(icon, 192),
      'icon-512.png': png(icon, 512),
      'icon-maskable-512.png': png(icon, 512),
      'apple-touch-icon.png': png(icon, 180),
      'chicken.svg': toSvg([parseVector(readFileSync(CHICKEN_SOURCE, 'utf8'), 'chick')]),
    };
  };
  const type = (name: string) => (name.endsWith('.svg') ? 'image/svg+xml' : 'image/png');

  return {
    name: 'aura-farm:android-assets',
    configureServer(server) {
      server.watcher.add([...ICON_SOURCES, CHICKEN_SOURCE]);
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0]?.slice(1) ?? '';
        const files = make();
        const body = files[name];
        if (body === undefined) return next();
        res.setHeader('Content-Type', type(name));
        res.end(body);
      });
    },
    buildStart() {
      for (const f of [...ICON_SOURCES, CHICKEN_SOURCE]) this.addWatchFile(f);
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(make())) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

const MEDIAPIPE_WASM = resolve(import.meta.dirname, '../node_modules/@mediapipe/tasks-vision/wasm');
const ANDROID_RAW = resolve(import.meta.dirname, '../../android/app/src/main/res/raw');

/**
 * The files the app loads at run time, served from our own origin (never a CDN, so it works offline and nothing
 * is fetched from Google; web/SPEC.md §3, §11): the model, read in place from the Android app so the two cannot drift,
 * and MediaPipe's WebAssembly from its npm package.
 */
export const POSE_FILES: Record<string, string> = {
  'models/pose_landmarker_lite.task': resolve(import.meta.dirname, '../../android/app/src/main/assets/pose_landmarker_lite.task'),
  'mediapipe/vision_wasm_internal.js': join(MEDIAPIPE_WASM, 'vision_wasm_internal.js'),
  'mediapipe/vision_wasm_internal.wasm': join(MEDIAPIPE_WASM, 'vision_wasm_internal.wasm'),
  // the chicken's four sounds, read in place from the Android app too
  'sounds/cluck_quiet_loop.wav': join(ANDROID_RAW, 'cluck_quiet_loop.wav'),
  'sounds/cluck_loud.wav': join(ANDROID_RAW, 'cluck_loud.wav'),
  'sounds/squawk.wav': join(ANDROID_RAW, 'squawk.wav'),
  'sounds/bwaaak.wav': join(ANDROID_RAW, 'bwaaak.wav'),
};

const CONTENT_TYPES: Record<string, string> = {
  '.task': 'application/octet-stream',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
};

export function poseAssets(): Plugin {
  return {
    name: 'aura-farm:pose-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0]?.slice(1) ?? '';
        const file = POSE_FILES[name];
        if (!file) return next();
        res.setHeader('Content-Type', CONTENT_TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream');
        res.setHeader('Content-Length', String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, file] of Object.entries(POSE_FILES)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      }
    },
  };
}

/** A name for this build's cache: the commit and the time, so every deploy installs as a new service worker. */
export function buildStamp(): string {
  let commit = 'nogit';
  try {
    commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--', '.'], { encoding: 'utf8' }).trim();
    if (dirty) commit += '-dirty';
  } catch {
    // not a git checkout: the time alone still makes the name unique
  }
  const time = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `${commit}-${time}`;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/**
 * Builds app/sw.ts as /sw.js (a fixed name, not hashed: the browser checks that URL for updates) and, once every file
 * is written, puts the list of them into it to precache.
 */
export function serviceWorker(entry: string): Plugin {
  let outDir = '';
  return {
    name: 'aura-farm:service-worker',
    apply: 'build',
    config() {
      return {
        build: {
          rollupOptions: {
            output: {
              entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
            },
          },
        },
      };
    },
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      const input = config.build.rollupOptions.input;
      if (!input || typeof input !== 'object' || Array.isArray(input) || input.sw !== entry) {
        throw new Error('vite.config.ts must list the service worker as build.rollupOptions.input.sw');
      }
    },
    generateBundle(_options, bundle) {
      const sw = bundle['sw.js'];
      if (!sw || sw.type !== 'chunk') throw new Error('The service worker was not built as sw.js');
      if (sw.imports.length || sw.exports.length) {
        throw new Error('sw.js must be a single classic script: it may not import or export anything');
      }
    },
    closeBundle() {
      const files = walk(outDir).map((f) => relative(outDir, f).split(sep).join('/'));
      const swPath = join(outDir, 'sw.js');
      writeFileSync(swPath, injectPrecache(readFileSync(swPath, 'utf8'), precacheList(files)));
    },
  };
}
