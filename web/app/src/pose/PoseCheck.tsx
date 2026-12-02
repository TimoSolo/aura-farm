// The pose check (milestone W2, web/SPEC.md §14): the camera, the raw landmarks, the live grade and the numbers behind it,
// the frame rate and the delegate. It is for checking pose detection on real phones against the Android app: the pose log
// it keeps is in the Android app's format, so the same plank can be compared row by row.
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  AuraMeter,
  gradePlank,
  gradeReading,
  lockTarget,
  plankHip,
  plankMetrics,
  PlankTracker,
  PoseLog,
  targetOffset,
  type Landmark,
  type PlankGrade,
  type PlankMetrics,
  type PlankTarget,
  type TrackerEvent,
} from '../../../core/index.ts';
import { cameraCount, keepScreenOn, openCamera, stopCamera, type Facing } from './camera.ts';
import { modelLoadProgress, sharedDetector } from '../session/SessionScreen.tsx';
import { type Delegate, type PoseDetector } from './detector.ts';
import { PoseLoop, type PoseFrame } from './loop.ts';

/** What the panel shows, refreshed a few times a second (the drawing runs every frame). */
interface Readout {
  grade: PlankGrade;
  metrics: PlankMetrics | null;
  offset: number | null;
  smoothed: number;
  aura: number;
  fps: number;
  detectMs: number;
  aspect: number;
  size: string;
  delegate: Delegate | null;
}

type Status =
  | { kind: 'loading'; progress: number }
  | { kind: 'running' }
  | { kind: 'paused' }
  | { kind: 'error'; message: string };

export const GRADE_COLOURS: Record<PlankGrade, string> = {
  PERFECT: '#ffc21a', // gold
  OK: '#ffe000', // yellow
  NOT_PLANK: '#9aa0ad', // grey
  NO_BODY: '#9aa0ad',
};

/** The skeleton's bones, as pairs of MediaPipe indices. */
const BONES: readonly [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [0, 11], [0, 12],
];

export function PoseCheck({ onBack }: { onBack: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [facing, setFacing] = useState<Facing>('user');
  const [cameras, setCameras] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: 'loading', progress: 0 });
  const [readout, setReadout] = useState<Readout | null>(null);
  const [events, setEvents] = useState<{ tMs: number; event: TrackerEvent }[]>([]);
  const [copied, setCopied] = useState(false);
  const [restart, setRestart] = useState(0);
  const detectorRef = useRef<PoseDetector | null>(null);
  const logRef = useRef(new PoseLog(4000));

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let loop: PoseLoop | null = null;
    let wake: WakeLockSentinel | null = null;
    const tracker = new PlankTracker();
    const aura = new AuraMeter();
    let target: PlankTarget | null = null;
    let last: Readout | null = null;
    let lastPanel = 0;
    let frames = 0;
    const evs: { tMs: number; event: TrackerEvent }[] = [];
    const log = logRef.current;

    const onFrame = (f: PoseFrame) => {
      frames++;
      const lms = f.landmarks;
      // As CoachViewModel.onPose: graded against the green zone, which follows a plank while you settle into it.
      const grade = lms ? gradePlank(lms, f.aspect, undefined, target) : 'NO_BODY';
      const isPlank = gradeReading(grade) === 'PLANK';
      const event = tracker.update(f.tMs, gradeReading(grade));
      const auraNow = aura.update(f.tMs, grade === 'PERFECT');
      if (lms && isPlank) target = lockTarget(lms, f.aspect);
      else if (!isPlank && tracker.smoothed < 0.3) target = null;
      const hip = lms ? plankHip(lms, undefined, target?.side ?? null) : null;
      const offset = target && hip ? targetOffset(target, hip, f.aspect) : null;
      log.addFrame(Math.round(f.tMs), 'CHECK', lms, f.aspect, grade, tracker.smoothed, auraNow, offset);
      if (event) {
        log.addEvent(Math.round(f.tMs), `TRACKER_${event}`);
        evs.unshift({ tMs: f.tMs, event });
        evs.length = Math.min(evs.length, 8);
        setEvents([...evs]);
      }
      draw(canvasRef.current, lms, grade, lms ? (plankMetrics(lms, f.aspect)?.side ?? null) : null, target);

      const v = videoRef.current!;
      last = {
        grade,
        metrics: lms ? plankMetrics(lms, f.aspect) : null,
        offset,
        smoothed: tracker.smoothed,
        aura: auraNow,
        fps: loop?.fps ?? 0,
        detectMs: f.detectMs,
        aspect: f.aspect,
        size: `${v.videoWidth}×${v.videoHeight}`,
        delegate: detectorRef.current?.delegate ?? null,
      };
      const now = performance.now();
      if (now - lastPanel > 200) {
        lastPanel = now;
        setReadout(last);
      }
    };

    window.AF.pose = {
      get grade() {
        return last?.grade ?? 'NO_BODY';
      },
      get fps() {
        return loop?.fps ?? 0;
      },
      get delegate() {
        return detectorRef.current?.delegate ?? null;
      },
      get frames() {
        return frames;
      },
      events: evs,
      log: () => log.render(),
    };

    (async () => {
      try {
        if (!detectorRef.current) {
          const progress = setInterval(() => !cancelled && setStatus({ kind: 'loading', progress: modelLoadProgress() }), 200);
          try {
            detectorRef.current = await sharedDetector();
          } finally {
            clearInterval(progress);
          }
        }
        if (cancelled) return;
        stream = await openCamera(facing);
        if (cancelled) return stopCamera(stream);
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setCameras(await cameraCount());
        log.clear(
          `web build=${__AF_BUILD__} delegate=${detectorRef.current.delegate} camera=${facing === 'user' ? 'front' : 'back'} ` +
            `video=${v.videoWidth}x${v.videoHeight}`,
        );
        wake = await keepScreenOn();
        loop = new PoseLoop(v, detectorRef.current, onFrame);
        loop.start();
        setStatus({ kind: 'running' });
        window.AF.phase = 'pose-check';
      } catch (e) {
        if (cancelled) return;
        const name = (e as { name?: string }).name;
        setStatus({
          kind: 'error',
          message:
            name === 'NotAllowedError'
              ? 'The camera was not allowed. Allow it for this site in the browser settings, then try again.'
              : name === 'NotFoundError'
                ? 'No camera was found.'
                : `Could not start: ${(e as Error).message ?? e}`,
        });
      }
    })();

    // Leaving the app stops the camera, not just hides it (web/SPEC.md §5).
    const onVisibility = () => {
      if (document.hidden) {
        cancelled = true;
        loop?.stop();
        stopCamera(stream);
        void wake?.release();
        setStatus({ kind: 'paused' });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      loop?.stop();
      stopCamera(stream);
      void wake?.release().catch(() => {});
      window.AF.phase = 'home';
    };
  }, [facing, restart]);

  // The detector is shared with the session and lives as long as the app (loaded once).

  const copyLog = async () => {
    const text = logRef.current.render();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      saveLog(text);
    }
  };

  const mirror = facing === 'user';
  const r = readout;
  const m = r?.metrics;

  return (
    <main class="pose-check">
      <div class="pc-stage">
        <div class={'pc-frame' + (mirror ? ' mirror' : '')} style={r ? { aspectRatio: String(r.aspect), '--ar': String(r.aspect) } : undefined}>
          <video ref={videoRef} playsInline muted />
          <canvas ref={canvasRef} />
        </div>
        {status.kind !== 'running' && (
          <div class="pc-overlay">
            {status.kind === 'loading' && (
              <p>{status.progress < 1 ? `Fetching the chicken… ${Math.round(status.progress * 100)}%` : 'Starting the pose model…'}</p>
            )}
            {status.kind === 'paused' && (
              <button class="hud-button" onClick={() => setRestart((n) => n + 1)}>
                <span>Start again</span>
              </button>
            )}
            {status.kind === 'error' && <p>{status.message}</p>}
          </div>
        )}
      </div>

      <section class="pc-panel">
        <div class="pc-grade" style={{ color: GRADE_COLOURS[r?.grade ?? 'NO_BODY'] }}>
          {(r?.grade ?? 'NO_BODY').replace('_', ' ')}
        </div>
        <dl class="pc-numbers">
          <dt>Side / leg</dt>
          <dd>{m ? `${m.side} / ${{ A: 'ankle', K: 'knee', H: 'hip only' }[m.lower]}` : '–'}</dd>
          <dt>Body °</dt>
          <dd>{m ? m.bodyAngleDeg.toFixed(1) : '–'}</dd>
          <dt>Hip °</dt>
          <dd>{m ? m.hipAngleDeg.toFixed(1) : '–'}</dd>
          <dt>Knee line °</dt>
          <dd>{m?.kneeLineDeg != null ? m.kneeLineDeg.toFixed(1) : '–'}</dd>
          <dt>Elbow drop / off</dt>
          <dd>{m ? `${m.elbowDropRatio.toFixed(2)} / ${m.elbowOffsetRatio.toFixed(2)}` : '–'}</dd>
          <dt>Min vis / pres</dt>
          <dd>{m ? `${m.minVisibility.toFixed(2)} / ${m.minPresence.toFixed(2)}` : '–'}</dd>
          <dt>Zone offset</dt>
          <dd>{r?.offset != null ? r.offset.toFixed(2) : '–'}</dd>
          <dt>Plank signal / aura</dt>
          <dd>{r ? `${r.smoothed.toFixed(2)} / ${r.aura.toFixed(2)}` : '–'}</dd>
          <dt>Pose fps</dt>
          <dd class={r && r.fps < 15 ? 'warn' : ''}>{r ? r.fps : '–'}</dd>
          <dt>Detect ms</dt>
          <dd>{r ? r.detectMs.toFixed(0) : '–'}</dd>
          <dt>Delegate</dt>
          <dd>{r?.delegate ?? '–'}</dd>
          <dt>Video</dt>
          <dd>{r ? `${r.size} (${r.aspect.toFixed(3)})` : '–'}</dd>
        </dl>
        <ol class="pc-events">
          {events.map((e) => (
            <li key={e.tMs}>
              {(e.tMs / 1000).toFixed(1)} s {e.event}
            </li>
          ))}
        </ol>
        <div class="pc-buttons">
          <button class="hud-button blue" onClick={onBack}>
            <span>Back</span>
          </button>
          {cameras > 1 && (
            <button class="hud-button blue" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}>
              <span>Flip</span>
            </button>
          )}
          <button class="hud-button" onClick={copyLog}>
            <span>{copied ? 'Copied' : 'Copy log'}</span>
          </button>
          <button class="hud-button" onClick={() => saveLog(logRef.current.render())}>
            <span>Save log</span>
          </button>
        </div>
      </section>
    </main>
  );
}

function saveLog(text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = `aura-farm-pose-log-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Draws the landmarks over the (unmirrored) picture; the frame's CSS mirrors video and drawing together. */
function draw(
  canvas: HTMLCanvasElement | null,
  lms: Landmark[] | null,
  grade: PlankGrade,
  side: 'L' | 'R' | null,
  target: PlankTarget | null,
) {
  if (!canvas) return;
  // The size comes from CSS; the backing store follows it (and the pixel ratio) on every frame (web/SPEC.md §6).
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const X = (x: number) => x * w;
  const Y = (y: number) => y * h;

  if (target) {
    // the green zone: half-width in image heights, drawn as a thick translucent line
    ctx.strokeStyle = 'rgb(60 220 110 / 0.35)';
    ctx.lineCap = 'round';
    ctx.lineWidth = target.halfWidth * 2 * h;
    ctx.beginPath();
    ctx.moveTo(X(target.ax), Y(target.ay));
    ctx.lineTo(X(target.bx), Y(target.by));
    ctx.stroke();
  }
  if (!lms) return;
  const colour = GRADE_COLOURS[grade];
  const near = side === 'L' ? new Set([11, 13, 15, 23, 25, 27]) : new Set([12, 14, 16, 24, 26, 28]);
  const unit = Math.max(2, Math.min(w, h) / 120);
  for (const [a, b] of BONES) {
    const p = lms[a]!;
    const q = lms[b]!;
    const seen = Math.min(p.visibility, q.visibility);
    ctx.globalAlpha = seen < 0.3 ? 0.25 : 1;
    ctx.strokeStyle = colour;
    ctx.lineWidth = near.has(a) && near.has(b) ? unit * 1.6 : unit * 0.8;
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.y));
    ctx.lineTo(X(q.x), Y(q.y));
    ctx.stroke();
  }
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const p = lms[i]!;
    ctx.globalAlpha = p.visibility < 0.3 ? 0.25 : 1;
    ctx.fillStyle = near.has(i) ? '#ffffff' : colour;
    ctx.beginPath();
    ctx.arc(X(p.x), Y(p.y), near.has(i) ? unit * 1.6 : unit, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
