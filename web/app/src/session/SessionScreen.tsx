// The session screen (android/app/.../SessionScreen.kt and WinBeat.kt): waiting for the plank (READY), timing it
// (PLANKING), and the win beat when it is complete (DONE). With the camera on it shows the picture and the skeleton,
// starts and ends the plank by itself, and the start sequence turns the camera into the field with the player as a
// skeleton in it; the buttons are always there as a fallback.
//
// Everything that moves every frame (the field, the camera's zoom-away, the overlays) is drawn from one animation loop
// through refs; the controls re-render only when the session's state changes.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Exercises } from '../../../core/index.ts';
import { prepare } from '../draw/canvas.ts';
import { drawPositionOverlay, drawScene, StartStages } from '../draw/field-world.ts';
import { drawPoseOverlay, type OverlayMemory } from '../draw/pose-scene.ts';
import { drawWinEgg } from '../draw/win-egg.ts';
import { keepScreenOn, openCamera, stopCamera } from '../pose/camera.ts';
import { createPoseDetector, type PoseDetector } from '../pose/detector.ts';
import { PoseLoop } from '../pose/loop.ts';
import {
  CameraRoundButton,
  CloseIcon,
  FlipIcon,
  HintPill,
  HudBanner,
  HudButton,
  HudTag,
  HudTimer,
  ModeStrip,
  RecordPill,
  ShutterButton,
  StopCapsule,
} from './hud.tsx';
import { formatElapsed, formatTime, statusText, type Session, type SessionState } from './session.ts';
import { LEVEL, readView, rotationMatrix, WorldViewTracker, type WorldView } from './world-view.ts';

/** One detector for the app's life: the model and WASM are loaded once. */
let detectorPromise: Promise<PoseDetector> | null = null;
let modelProgress = 0;
/** How much of the model has been fetched, 0..1. */
export const modelLoadProgress = () => modelProgress;
export function sharedDetector(): Promise<PoseDetector> {
  detectorPromise ??= createPoseDetector((p) => (modelProgress = p)).catch((e: unknown) => {
    detectorPromise = null;
    throw e;
  });
  return detectorPromise;
}

function useSessionState(session: Session): SessionState {
  const [state, setState] = useState(session.state);
  useEffect(() => session.subscribe(() => setState(session.state)), [session]);
  return state;
}

/** A value that eases towards a target over a fixed time, like Compose's tween animations. */
class Tween {
  private from = 0;
  private to = 0;
  private start = 0;
  private dur = 1;
  constructor(public value = 0) {
    this.from = this.to = value;
  }
  set(target: number, ms: number, now: number) {
    if (target === this.to) return;
    this.from = this.get(now);
    this.to = target;
    this.start = now;
    this.dur = ms;
  }
  get(now: number): number {
    const t = Math.min(1, (now - this.start) / this.dur);
    this.value = this.from + (this.to - this.from) * t;
    return this.value;
  }
}

const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isTouch = () => navigator.maxTouchPoints > 0;
const SILENT_HINT_KEY = 'af.silentHintShown';

function silentHintDue(): boolean {
  try {
    return isIPhone() && !localStorage.getItem(SILENT_HINT_KEY);
  } catch {
    return false;
  }
}

function useLandscape(): boolean {
  const [landscape, setLandscape] = useState(() => matchMedia('(orientation: landscape)').matches);
  useEffect(() => {
    const mq = matchMedia('(orientation: landscape)');
    const on = () => setLandscape(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return landscape;
}

function useWindowSize() {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: innerWidth, h: innerHeight });
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);
  return size;
}

export function SessionScreen({ session }: { session: Session }) {
  const state = useSessionState(session);
  const landscape = useLandscape();
  const size = useWindowSize();
  const [showSilentHint] = useState(silentHintDue);
  const [loading, setLoading] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // A camera session turns the screen sideways: locked where the browser allows it (Android, installed or full screen);
  // on iPhone, which cannot lock, the camera waits for the phone to be turned (web/SPEC.md §7).
  const [lockFailed, setLockFailed] = useState(false);
  useEffect(() => {
    if (!state.cameraOn) return;
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    let locked = false;
    o?.lock?.('landscape')
      .then(() => (locked = true))
      .catch(() => setLockFailed(true));
    if (!o?.lock) setLockFailed(true);
    return () => {
      if (locked) o.unlock?.();
    };
  }, [state.cameraOn]);
  const mustTurn = state.cameraOn && !landscape && isTouch() && lockFailed;

  if (state.phase === 'DONE' && state.card) {
    return <WinBeat elapsedMs={state.card.record.durationMs} onDone={() => session.dismissDone()} />;
  }

  const onCam = state.cameraOn;
  const planking = state.phase === 'PLANKING';
  const reached = planking && state.elapsedMs >= state.goalMs;
  // in landscape with the camera on, the frame takes the left of the screen at full height and the controls the rest
  const frameW = Math.min(size.w, size.h * (state.pose?.aspect ?? 4 / 3));
  const panelW = size.w - frameW;
  const sidePanel = landscape && onCam && panelW >= 180;
  const status = loading ?? statusText(state, showSilentHint);
  const hold = state.pose?.holdProgress ?? 0;
  const timerText = reached ? '+' + formatElapsed(state.elapsedMs - state.goalMs) : formatTime(state.goalMs - state.elapsedMs);
  const primaryLabel = state.phase === 'READY' ? 'Start plank' : reached ? 'Done' : 'Stop';
  const primaryClick = () => (state.phase === 'READY' ? session.startPlank() : session.endPlank());
  const close = () => session.closeSession();
  const flip = () => session.flipCamera();
  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(session.poseLog.render());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // nothing to do: the clipboard is not available here
    }
  };

  return (
    <main class={'session' + (onCam ? ' on-cam' : '')}>
      {onCam && !mustTurn && (
        <CameraLayer session={session} state={state} onLoading={setLoading} onSilentHintShown={() => markSilentHint()} />
      )}
      {mustTurn && <TurnSideways onClose={close} />}
      {!mustTurn &&
        (sidePanel ? (
          <div class="side-hud" style={{ '--panel': `${panelW}px` }}>
            <div class="side-top">
              {planking && <RecordPill text={timerText} reached={reached} />}
              <HintPill text={status} />
              {!planking && hold > 0 && <progress class="hold" value={hold} max={1} />}
            </div>
            {planking ? (
              <div class="side-stop">
                <StopCapsule onClick={() => session.endPlank()} />
              </div>
            ) : (
              <div class="side-panel">
                <div class="side-col">
                  <div class="side-row">
                    <CameraRoundButton onClick={close} size={52} label="Close">
                      <CloseIcon />
                    </CameraRoundButton>
                    <CameraRoundButton onClick={flip} size={52} label="Switch camera">
                      <FlipIcon />
                    </CameraRoundButton>
                  </div>
                  <ShutterButton onClick={() => session.startPlank()} />
                  <div class="side-log">
                    {session.hasPoseLog && (
                      <CameraRoundButton onClick={copyLog} size={44} label="Copy log">
                        <b>{copied ? 'OK' : 'LOG'}</b>
                      </CameraRoundButton>
                    )}
                  </div>
                </div>
                <ModeStrip names={Exercises.all.map((e) => e.name)} selected={0} />
              </div>
            )}
          </div>
        ) : (
          <div class="col-hud">
            <div class="col-top">
              {!onCam && !landscape && <img class="col-chicken" src="/chicken.svg" alt="" />}
              {landscape ? (
                <div class="col-row">
                  <HudButton label={primaryLabel} onClick={primaryClick} style={state.phase === 'READY' || reached ? 'primary' : 'stop'} />
                  {state.phase === 'READY' && <HudButton label="Close" onClick={close} />}
                  {onCam && <HudButton label={state.frontCamera ? 'Rear cam' : 'Front cam'} onClick={flip} />}
                  {planking && <HudTimer text={timerText} reached={reached} />}
                </div>
              ) : (
                planking && <HudTimer text={timerText} reached={reached} />
              )}
              <HudTag text={status} />
              {state.phase === 'READY' && onCam && hold > 0 && <progress class="hold" value={hold} max={1} />}
            </div>
            {!landscape && (
              <div class="col-bottom">
                <HudButton
                  label={primaryLabel}
                  onClick={primaryClick}
                  style={state.phase === 'READY' || reached ? 'primary' : 'stop'}
                  wide
                />
                <div class="col-extras">
                  {state.phase === 'READY' && <HudButton label="Close" onClick={close} />}
                  {onCam && <HudButton label={state.frontCamera ? 'Rear cam' : 'Front cam'} onClick={flip} />}
                  {onCam && !planking && session.hasPoseLog && <HudButton label={copied ? 'Copied' : 'Copy log'} onClick={copyLog} />}
                </div>
              </div>
            )}
          </div>
        ))}
    </main>
  );
}

function markSilentHint() {
  try {
    localStorage.setItem(SILENT_HINT_KEY, '1');
  } catch {
    // a per-viewer nicety only
  }
}

/** iPhone cannot lock the screen sideways, so the session asks for the phone to be turned, and waits. */
function TurnSideways({ onClose }: { onClose: () => void }) {
  return (
    <div class="turn-sideways">
      <img src="/chicken.svg" alt="" />
      <HudBanner text="Turn your phone sideways" />
      <p>The camera starts once the phone is on its side, propped so it sees you side-on.</p>
      <HudButton label="Close" onClick={onClose} />
    </div>
  );
}

/**
 * The camera, the pose loop and the layers of the start sequence: the field, the camera picture (which bounces and zooms
 * away once the plank starts), the "looking for you" overlay, and the skeleton on top.
 */
function CameraLayer(props: {
  session: Session;
  state: SessionState;
  onLoading: (text: string | null) => void;
  onSilentHintShown: () => void;
}) {
  const { session } = props;
  const worldRef = useRef<HTMLCanvasElement>(null);
  const camRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const positionRef = useRef<HTMLCanvasElement>(null);
  const poseRef = useRef<HTMLCanvasElement>(null);
  const clockRef = useRef<HTMLDivElement>(null);
  const front = props.state.frontCamera;

  // The camera and the pose loop. Restarted when the camera is flipped.
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let loop: PoseLoop | null = null;
    let wake: WakeLockSentinel | null = null;
    (async () => {
      try {
        if (modelProgress < 1) {
          props.onLoading('Fetching the chicken…');
          const timer = setInterval(() => {
            if (modelProgress < 1) props.onLoading(`Fetching the chicken… ${Math.round(modelProgress * 100)}%`);
            else props.onLoading('Waking the chicken…');
          }, 200);
          try {
            await sharedDetector();
          } finally {
            clearInterval(timer);
          }
        }
        const detector = await sharedDetector();
        if (cancelled) return;
        stream = await openCamera(front ? 'user' : 'environment');
        if (cancelled) return stopCamera(stream);
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        props.onLoading(null);
        props.onSilentHintShown();
        session.logEvent(`CAMERA_BOUND video=${v.videoWidth}x${v.videoHeight} front=${front} delegate=${detector.delegate}`);
        wake = await keepScreenOn();
        loop = new PoseLoop(v, detector, (f) => session.onPose(f.landmarks, f.aspect));
        loop.start();
      } catch (e) {
        if (cancelled) return;
        props.onLoading(null);
        session.logEvent(`CAMERA_FAILED ${(e as Error).name ?? ''} ${(e as Error).message ?? e}`);
        session.cameraUnavailable(); // carry on with the buttons
      }
    })();
    return () => {
      cancelled = true;
      loop?.stop();
      stopCamera(stream);
      void wake?.release().catch(() => {});
    };
  }, [front]);

  // The phone's orientation steers the field (deviceorientation; the permission was asked on the tap that opened the session).
  const viewRef = useRef<WorldView>(LEVEL);
  const sensorOn = useRef(false);
  useEffect(() => {
    const tracker = new WorldViewTracker();
    let lastLog = 0;
    const on = (e: DeviceOrientationEvent) => {
      if (!sensorOn.current || e.alpha === null || e.beta === null || e.gamma === null) return;
      const angle = screen.orientation?.angle ?? 0;
      const raw = readView(rotationMatrix(e.alpha, e.beta, e.gamma), angle);
      viewRef.current = tracker.update(raw);
      const now = performance.now();
      if (now - lastLog > 500) {
        lastLog = now;
        const v = viewRef.current;
        session.logEvent(
          `VIEW angle=${angle} abg=${e.alpha.toFixed(0)},${e.beta.toFixed(0)},${e.gamma.toFixed(0)} ` +
            `screen_up=${raw.screenUp[0].toFixed(2)},${raw.screenUp[1].toFixed(2)} ` +
            `yaw=${v.yaw.toFixed(0)} pitch=${v.pitch.toFixed(0)}(abs ${raw.pitchAbs.toFixed(0)}) roll=${v.roll.toFixed(0)}`,
        );
      }
    };
    addEventListener('deviceorientation', on);
    return () => removeEventListener('deviceorientation', on);
  }, []);

  // The clock ticks the session about every 100 ms (Android's TICK_MS).
  useEffect(() => {
    const id = setInterval(() => session.tick(), 100);
    return () => clearInterval(id);
  }, []);

  // The animation loop: the start sequence and every layer, every frame.
  const stateRef = useRef(props.state);
  stateRef.current = props.state;
  useEffect(() => {
    const progress = new Tween(0);
    const ghost = new Tween(1);
    const finding = new Tween(1);
    const memory: OverlayMemory = { facingRight: false };
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const st = stateRef.current;
      const pose = st.pose;
      // the start sequence runs once the plank starts, and winds back when it ends
      if (st.phase === 'PLANKING') progress.set(1, 2400, now);
      else progress.set(0, 450, now);
      const s = new StartStages(progress.get(now));
      // the target ghost shows until a plank is found, then fades away; the finding-you overlay clears once a body is seen
      const inPosition = pose?.grade === 'OK' || pose?.grade === 'PERFECT';
      const bodyFound = pose != null && pose.grade !== 'NO_BODY';
      ghost.set(st.phase !== 'READY' || inPosition ? 0 : bodyFound ? 0.55 : 1, 450, now);
      finding.set(bodyFound ? 0 : 1, 350, now);
      sensorOn.current = s.worldAlpha > 0 || progress.value > 0.02;
      const view = sensorOn.current ? viewRef.current : LEVEL;

      const world = worldRef.current;
      if (world) {
        world.style.opacity = String(s.worldAlpha);
        if (s.worldAlpha > 0) {
          const c = prepare(world);
          if (c) drawScene(c.ctx, c.w, c.h, 'farm', view, now / 1000);
        }
      }
      if (camRef.current) {
        camRef.current.style.transform = `scale(${s.cameraScale})`;
        camRef.current.style.opacity = String(s.cameraAlpha);
      }
      if (frameRef.current && pose) frameRef.current.style.setProperty('--ar', String(pose.aspect));
      const position = positionRef.current;
      if (position) {
        const a = s.overlayAlpha * finding.get(now);
        position.style.opacity = String(a);
        if (a > 0.01) {
          const c = prepare(position);
          if (c) drawPositionOverlay(c.ctx, c.w, c.h, s.found, now / 1000, pose?.aspect ?? 4 / 3);
        } else {
          prepare(position);
        }
      }
      const poseCanvas = poseRef.current;
      if (poseCanvas) {
        const c = prepare(poseCanvas);
        if (c) drawPoseOverlay(c.ctx, c.w, c.h, pose, st.frontCamera, s.avatar, view, now, ghost.get(now), memory);
      }
      if (clockRef.current) {
        clockRef.current.textContent = pose
          ? `t=${(pose.logMs / 1000).toFixed(1)}s  y${view.yaw.toFixed(0)} p${view.pitch.toFixed(0)} r${view.roll.toFixed(0)}`
          : '';
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div class="sx-layers">
      <canvas ref={worldRef} class="sx-fill" />
      <div ref={camRef} class="sx-fill sx-camera">
        <div ref={frameRef} class="sx-frame">
          <video ref={videoRef} class={front ? 'mirror' : ''} playsInline muted />
        </div>
      </div>
      <canvas ref={positionRef} class="sx-fill" />
      <canvas ref={poseRef} class="sx-fill" />
      <div ref={clockRef} class="sx-clock" />
    </div>
  );
}

const BEAT_MS = 2400;

/**
 * What happens when a plank is completed: a win beat in the field (a golden egg pops, sparkles, "Plank complete!"). On
 * Android the card follows; on the web it arrives with W4, so for now the beat ends with a Done button.
 */
function WinBeat({ elapsedMs, onDone }: { elapsedMs: number; onDone: () => void }) {
  const worldRef = useRef<HTMLCanvasElement>(null);
  const eggRef = useRef<HTMLCanvasElement>(null);
  const [bannerIn, setBannerIn] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const w = prepare(worldRef.current);
      if (w) drawScene(w.ctx, w.w, w.h, 'farm', LEVEL, now / 1000);
      const e = prepare(eggRef.current);
      if (e) drawWinEgg(e.ctx, e.w, e.h, Math.min(1, (now - start) / BEAT_MS), now / 1000);
    };
    raf = requestAnimationFrame(frame);
    const banner = setTimeout(() => setBannerIn(true), 350);
    const done = setTimeout(() => setOver(true), BEAT_MS);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(banner);
      clearTimeout(done);
    };
  }, []);
  return (
    <main class="win-beat" onClick={() => setOver(true)}>
      <canvas ref={worldRef} class="sx-fill" />
      <canvas ref={eggRef} class="sx-fill" />
      <div class={'win-banner' + (bannerIn ? ' in' : '')}>
        <HudBanner text="Plank complete!" />
        <HudTimer text={formatElapsed(elapsedMs)} reached />
        {over && <HudButton label="Done" onClick={onDone} style="primary" />}
      </div>
    </main>
  );
}
