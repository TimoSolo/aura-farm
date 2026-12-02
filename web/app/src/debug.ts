// window.AF: a debug handle so the browser pane and the e2e run can check state without reading pixels (web/SPEC.md §12).
// It grows with the app: the live phase, the tracker state, the last grade and the frame rate arrive with the session.
import type { PlankGrade, TrackerEvent } from '../../core/index.ts';
import type { Delegate } from './pose/detector.ts';
import type { Session } from './session/session.ts';
import { isStoredOffline, updateState, type UpdateState } from './update.ts';

/** window.AF.pose: the live pose state while the pose check is open. */
export interface PoseDebug {
  readonly grade: PlankGrade;
  readonly fps: number;
  readonly delegate: Delegate | null;
  /** Frames detected since the camera started. */
  readonly frames: number;
  /** The latest tracker events, newest first. */
  readonly events: { tMs: number; event: TrackerEvent }[];
  /** The pose log, in the Android app's format. */
  log(): string;
}

export interface DebugHandle {
  build: string;
  phase: 'home' | 'pose-check' | 'session';
  pose?: PoseDebug;
  /** The session: its state (phase, elapsed, the latest pose) and its pose log. */
  session?: Session;
  readonly update: UpdateState;
  readonly offline: boolean;
}

declare global {
  interface Window {
    AF: DebugHandle;
  }
}

export function installDebugHandle() {
  window.AF = {
    build: __AF_BUILD__,
    phase: 'home',
    get update() {
      return updateState();
    },
    get offline() {
      return isStoredOffline();
    },
  };
}
