// Port of android/core/.../Exercise.kt.
import { f32 } from './jvm.ts';
import { PoseIdx } from './plank-pose.ts';

/**
 * An exercise the session can track. For now it is what the get-into-position screen shows as the target: a ghost
 * skeleton [template] drawn where the player is expected to be. Judging and timing stay with the plank for now and move
 * onto the exercise when a second one arrives.
 */
export interface Exercise {
  readonly id: string;
  readonly name: string;
  /**
   * Joint positions (MediaPipe pose indices) in the picture as the player sees it, 0..1 across and down the frame,
   * with the head on the left. The screen mirrors it when the player faces the other way. Floats.
   */
  readonly template: ReadonlyMap<number, readonly [number, number]>;
}

const xy = (x: number, y: number): readonly [number, number] => [f32(x), f32(y)];

/** A forearm plank, side-on: forearms forward under the shoulders, body in one straight line down to the feet. */
const PLANK: Exercise = {
  id: 'plank',
  name: 'Plank',
  template: new Map([
    [PoseIdx.NOSE, xy(0.2, 0.5)],
    [PoseIdx.L_SHOULDER, xy(0.29, 0.51)], [PoseIdx.R_SHOULDER, xy(0.3, 0.505)],
    [PoseIdx.L_ELBOW, xy(0.29, 0.63)], [PoseIdx.R_ELBOW, xy(0.3, 0.625)],
    [PoseIdx.L_WRIST, xy(0.2, 0.64)], [PoseIdx.R_WRIST, xy(0.21, 0.635)],
    [PoseIdx.L_HIP, xy(0.55, 0.54)], [PoseIdx.R_HIP, xy(0.56, 0.535)],
    [PoseIdx.L_KNEE, xy(0.7, 0.555)], [PoseIdx.R_KNEE, xy(0.71, 0.55)],
    [PoseIdx.L_ANKLE, xy(0.85, 0.575)], [PoseIdx.R_ANKLE, xy(0.86, 0.57)],
  ]),
};

export const Exercises = {
  PLANK,
  all: [PLANK] as readonly Exercise[],
  byId(id: string | null | undefined): Exercise {
    return Exercises.all.find((e) => e.id === id) ?? PLANK;
  },
};
