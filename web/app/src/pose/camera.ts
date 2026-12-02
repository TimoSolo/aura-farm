// The camera (web/SPEC.md §5): front by default with a flip, as on Android. The picture MediaPipe sees is never
// mirrored; the front camera's preview is mirrored on screen only (CSS), and the recording's mirror= flag follows that.
// 4:3, as Android asks CameraX for (RATIO_4_3): it is the sensor's own shape on phones, and in landscape it leaves the
// side of the screen for the controls. The layout follows whatever shape the camera actually gives.

export type Facing = 'user' | 'environment';

export async function openCamera(facing: Facing): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 }, aspectRatio: { ideal: 4 / 3 } },
  });
}

export function stopCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}

/** How many cameras there are; only known once permission has been given. */
export async function cameraCount(): Promise<number> {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length;
  } catch {
    return 0;
  }
}

/** Keeps the screen on while the camera is on (web/SPEC.md §7). The browser drops it when the page is hidden. */
export async function keepScreenOn(): Promise<WakeLockSentinel | null> {
  try {
    return (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    return null;
  }
}
