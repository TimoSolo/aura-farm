// MediaPipe Pose in the browser (web/SPEC.md §5): the same pose_landmarker_lite model as Android, in VIDEO mode, one person.
// Everything it loads comes from our own origin (build/plugins.ts poseAssets).
import { PoseLandmarker } from '@mediapipe/tasks-vision';
import { landmark, type Landmark } from '../../../core/index.ts';

export type Delegate = 'GPU' | 'CPU';

const MODEL_URL = '/models/pose_landmarker_lite.task';
const FILESET: Parameters<typeof PoseLandmarker.createFromOptions>[0] = {
  wasmLoaderPath: '/mediapipe/vision_wasm_internal.js',
  wasmBinaryPath: '/mediapipe/vision_wasm_internal.wasm',
};

/** Downloads the model, reporting progress (0..1) when the size is known. */
async function fetchModel(onProgress: (fraction: number) => void): Promise<Uint8Array> {
  const res = await fetch(MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`Could not fetch the pose model (${res.status})`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) onProgress(Math.min(1, received / total));
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  onProgress(1);
  return out;
}

export interface PoseDetector {
  readonly delegate: Delegate;
  /**
   * The first person's landmarks, normalised as on Android (x right, y down, 0..1, possibly outside), in the
   * unmirrored picture; null when nobody is found; undefined when the frame was skipped because [timestampMs] did not
   * strictly increase (MediaPipe would throw; PoseAnalyzer.kt has the same guard).
   */
  detect(video: HTMLVideoElement, timestampMs: number): Landmark[] | null | undefined;
  close(): void;
}

async function create(model: Uint8Array, delegate: Delegate): Promise<PoseLandmarker> {
  return PoseLandmarker.createFromOptions(FILESET, {
    baseOptions: { modelAssetBuffer: model, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  });
}

/**
 * Loads the model and starts MediaPipe, on the GPU if it will start there, else on the CPU (Android runs on the CPU).
 * A GPU detector that fails on its first frames is replaced by a CPU one (see [detect]).
 */
export async function createPoseDetector(onProgress: (fraction: number) => void = () => {}): Promise<PoseDetector> {
  const model = await fetchModel(onProgress);
  let delegate: Delegate = 'GPU';
  let landmarker: PoseLandmarker;
  try {
    landmarker = await create(model, 'GPU');
  } catch {
    delegate = 'CPU';
    landmarker = await create(model, 'CPU');
  }
  let switching = false;
  let lastTs = -1;

  const detector: PoseDetector = {
    get delegate() {
      return delegate;
    },
    detect(video, timestampMs) {
      if (timestampMs <= lastTs || switching) return undefined;
      lastTs = timestampMs;
      try {
        const result = landmarker.detectForVideo(video, timestampMs);
        const first = result.landmarks[0];
        // Android: visibility().orElse(0f), presence().orElse(0f)
        return first ? first.map((p) => landmark(p.x, p.y, p.visibility ?? 0, p.presence ?? 0)) : null;
      } catch (e) {
        if (delegate === 'GPU' && !switching) {
          switching = true;
          landmarker.close();
          void create(model, 'CPU').then((l) => {
            landmarker = l;
            delegate = 'CPU';
            switching = false;
          });
          return null;
        }
        throw e;
      }
    },
    close() {
      landmarker.close();
    },
  };
  return detector;
}
