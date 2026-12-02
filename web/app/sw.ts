/// <reference lib="webworker" />
// The service worker (web/SPEC.md §9). Built to /sw.js by build/plugins.ts, which puts the list of every built file in
// place of the placeholder below.
//
// Each build is one cache, named after its commit and time. The new worker downloads the whole build while the old one
// keeps serving, then waits: it takes over only when the page asks it to (the update bar) or when every window of the app
// has closed. It never takes over on its own, because a page left mid-plank on an old build whose files have been
// replaced could break, and a reload would throw the plank away.
//
// Files are answered from the cache first. Each one belongs to exactly this build, so it never needs refreshing, and
// refreshing it would fetch the 5.8 MB pose model again on every open.

const sw = self as unknown as ServiceWorkerGlobalScope;
declare const __AF_BUILD__: string;

const CACHE = `aura-farm-${__AF_BUILD__}`;
const PRECACHE = '__AF_PRECACHE__' as unknown as string[];

/** A response that went through a redirect cannot be handed to a navigation; rebuild it as a plain one (from ai-den). */
async function unredirect(res: Response): Promise<Response> {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // All or nothing: a build with a file missing must not install. The old worker carries on and the next check
      // tries again.
      await Promise.all(
        PRECACHE.map(async (url) => {
          const res = await fetch(url, { cache: 'reload' });
          if (!res.ok) throw new Error(`Precache failed: ${url} ${res.status}`);
          await cache.put(url, await unredirect(res));
        }),
      );
    })(),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('aura-farm-') && k !== CACHE).map((k) => caches.delete(k)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith('/push/')) return; // the reminder routes (§10) always go to the server

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // The app is one page, so every navigation gets it, whatever the path or query.
      const key = req.mode === 'navigate' ? '/' : url.pathname;
      const cached = await cache.match(key);
      if (cached) return cached;
      try {
        return await fetch(req);
      } catch {
        return new Response('Offline. Open Aura Farm once with a connection so it can be stored on this device.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })(),
  );
});
