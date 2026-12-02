// What the service worker stores on install: every file of the build, so the app opens with no signal after the first
// visit (web/SPEC.md §9). Paths are relative to the build directory, with "/" separators.

/** Files the build writes that are not part of the app. */
const SKIP = new Set(['sw.js', '_headers', '_redirects', '.assetsignore']);

export function precacheList(files: string[]): string[] {
  const urls = new Set<string>();
  for (const file of files) {
    if (SKIP.has(file) || file.endsWith('.map')) continue;
    // The page itself is cached as "/": that is the URL a navigation asks for, and Cloudflare's static assets redirect
    // /index.html to it, which a service worker may not hand to a navigation.
    urls.add(file === 'index.html' ? '/' : '/' + file);
  }
  return [...urls].sort();
}

export const PRECACHE_PLACEHOLDER = '__AF_PRECACHE__';

/** Puts the list into the built service worker, in place of the placeholder string literal that app/sw.ts holds. */
export function injectPrecache(swSource: string, urls: string[]): string {
  const literal = new RegExp(`(["'\`])${PRECACHE_PLACEHOLDER}\\1`);
  if (!literal.test(swSource)) throw new Error(`The built service worker has no ${PRECACHE_PLACEHOLDER} placeholder`);
  return swSource.replace(literal, () => JSON.stringify(urls));
}
