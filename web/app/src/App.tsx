import { useEffect, useState } from 'preact/hooks';
import { instantOfEpochMilli } from '../../core/index.ts';
import { PoseCheck } from './pose/PoseCheck.tsx';
import { Session, type Phase } from './session/session.ts';
import { SessionScreen, sharedDetector } from './session/SessionScreen.tsx';
import { WebSounds } from './session/sounds.ts';
import { Storage } from './storage.ts';
import { applyUpdate, isStoredOffline, onUpdateState, updateState } from './update.ts';

const sounds = new WebSounds();
/** The one session for the app's life (Android's CoachViewModel). */
export const session = new Session({
  now: () => Math.round(performance.now()),
  wallNow: () => instantOfEpochMilli(Date.now()),
  sounds,
  store: Storage,
  appVersion: __AF_BUILD__,
});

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

/**
 * Opens a session from the tap on Start session. The tap is what browsers require to start audio and, on iPhone, to ask
 * for the motion sensor (web/SPEC.md §7, §8), so both happen here; the camera is asked for as the session opens.
 */
function startSession() {
  sounds.unlock();
  const DOE = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  if (typeof DOE?.requestPermission === 'function') void DOE.requestPermission().catch(() => {});
  session.openSession(!!navigator.mediaDevices?.getUserMedia);
  void sharedDetector().catch(() => {}); // start fetching the model straight away
}

type Screen = 'home' | 'pose-check';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [phase, setPhase] = useState<Phase>(session.state.phase);
  useEffect(() => session.subscribe(() => setPhase(session.state.phase)), []);
  useEffect(() => {
    window.AF.phase = phase === 'HOME' ? (screen === 'pose-check' ? 'pose-check' : 'home') : 'session';
  }, [phase, screen]);
  // Leaving the app winds the session up, as on Android (there is no way to keep timing in the background).
  useEffect(() => {
    const on = () => {
      if (document.hidden) session.onAppStopped();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  if (phase !== 'HOME') return <SessionScreen session={session} />;
  if (screen === 'pose-check') return <PoseCheck onBack={() => setScreen('home')} />;
  return <Home onStart={startSession} onPoseCheck={() => setScreen('pose-check')} />;
}

/** The home screen. The calendar, streak and cards arrive in W4. */
function Home({ onStart, onPoseCheck }: { onStart: () => void; onPoseCheck: () => void }) {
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
        <button class="hud-button big" onClick={onStart}>
          <span>Start session</span>
        </button>
        <div class="hud-panel">
          <p>The web version is being built.</p>
          <p>Your streak and calendar arrive in a later update.</p>
        </div>
        <button class="hud-button blue" onClick={onPoseCheck}>
          <span>Pose check</span>
        </button>
      </div>
      <footer class="home-footer">
        <span>{offline ? 'Stored on this device: opens offline' : 'Not stored for offline use yet'}</span>
        <span class="build">{__AF_BUILD__}</span>
      </footer>
    </main>
  );
}
