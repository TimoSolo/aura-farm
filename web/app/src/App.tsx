import { useEffect, useState } from 'preact/hooks';
import { applyUpdate, isStoredOffline, onUpdateState, updateState } from './update.ts';

function useUpdateState() {
  const [state, setState] = useState(updateState);
  useEffect(() => onUpdateState(() => setState(updateState())), []);
  return state;
}

/** "A new version is ready". Pass [suppressed] while a session is on: it must never show mid-plank. */
export function UpdateBar({ suppressed = false }: { suppressed?: boolean }) {
  const state = useUpdateState();
  const [busy, setBusy] = useState(false);
  if (state === 'none' || suppressed) return null;
  return (
    <div class="update-bar" role="status">
      <span>A new version is ready</span>
      <button
        class="hud-button blue"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          applyUpdate();
        }}
      >
        <span>{busy ? 'Updating…' : 'Update'}</span>
      </button>
    </div>
  );
}

/** The home screen. For now (milestone W0) an installable shell: the session arrives in W3. */
export function App() {
  const [offline, setOffline] = useState(isStoredOffline);
  useEffect(() => {
    // The service worker takes control after the first load finishes caching.
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const update = () => setOffline(isStoredOffline());
    sw?.addEventListener('controllerchange', update);
    return () => sw?.removeEventListener('controllerchange', update);
  }, []);

  return (
    <main class="home">
      <UpdateBar />
      <div class="home-body">
        <img class="mascot" src="/chicken.svg" alt="Coach Chicken, a rubber chicken in a bow tie" />
        <h1 class="title">Aura Farm</h1>
        <div class="hud-panel">
          <p>The web version is being built.</p>
          <p>Planking arrives in a later update.</p>
        </div>
      </div>
      <footer class="home-footer">
        <span>{offline ? 'Stored on this device: opens offline' : 'Not stored for offline use yet'}</span>
        <span class="build">{__AF_BUILD__}</span>
      </footer>
    </main>
  );
}
