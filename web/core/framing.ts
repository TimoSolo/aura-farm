// Port of android/core/.../Framing.kt.
import { f32 } from './jvm.ts';
import { PoseIdx, type Landmark } from './plank-pose.ts';

/**
 * True when the head is off the edge of the image (or hard against it): the phone is too close, or the person
 * is too big for the shot. Judged from the nose; call it only when a body has actually been found.
 */
export function headOutOfFrame(landmarks: readonly Landmark[], margin: number = f32(0.03)): boolean {
  if (landmarks.length < PoseIdx.COUNT) return false;
  const m = f32(margin);
  const nose = landmarks[PoseIdx.NOSE]!;
  const far = f32(1 - m);
  return nose.x < m || nose.x > far || nose.y < m || nose.y > far;
}
