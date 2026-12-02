// window.AF: a debug handle so the browser pane and the e2e run can check state without reading pixels (web/SPEC.md §12).
// It grows with the app: the live phase, the tracker state, the last grade and the frame rate arrive with the session.
import { isStoredOffline, updateState, type UpdateState } from './update.ts';

export interface DebugHandle {
  build: string;
  phase: 'home';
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
