// Service worker registration and the "new version" prompt (web/SPEC.md §9, learned in ai-den).
//
// An installed app has no reload button, so the home screen offers a bar when a new build is ready. It is a prompt and
// never an automatic reload, which could throw a plank away. A first install is not an update and stays quiet.

/** none: nothing to offer. waiting: a new build is downloaded and waiting. active: another window already switched to it. */
export type UpdateState = 'none' | 'waiting' | 'active';

let state: UpdateState = 'none';
let waiting: ServiceWorker | null = null;
let applying = false;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  if (state === next) return;
  state = next;
  for (const l of listeners) l();
}

export function updateState(): UpdateState {
  return state;
}

export function onUpdateState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Switches to the new build and reloads. Call it only from the bar's button, never mid-session. */
export function applyUpdate() {
  if (state === 'active') {
    location.reload();
  } else if (waiting) {
    applying = true;
    waiting.postMessage({ type: 'SKIP_WAITING' }); // the reload follows on controllerchange
  }
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // Read before registering: with no controller this is a first install, and the worker that takes over is not news.
  const hadController = !!sw.controller;

  sw.addEventListener('controllerchange', () => {
    if (applying) location.reload();
    else if (hadController) set('active');
  });

  const start = async () => {
    const reg = await sw.register('/sw.js', { updateViaCache: 'none' });
    // A worker that has installed while another controls the page is a waiting update.
    const watch = (w: ServiceWorker | null) => {
      if (!w) return;
      const check = () => {
        if (w.state === 'installed' && sw.controller) {
          waiting = w;
          set('waiting');
        }
      };
      check();
      w.addEventListener('statechange', check);
    };
    watch(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));

    const check = () => {
      if (navigator.onLine !== false) reg.update().catch(() => {});
    };
    check();
    // Coming back to the app is when a new version is most likely to be waiting.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) check();
    });
    addEventListener('online', check);
  };

  if (document.readyState === 'complete') void start().catch(() => {});
  else addEventListener('load', () => void start().catch(() => {}), { once: true });
}

/** Whether this build is stored on the device and opens offline. */
export function isStoredOffline(): boolean {
  return 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
}
