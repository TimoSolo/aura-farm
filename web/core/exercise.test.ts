// Port of android/core/src/test/.../ExerciseTest.kt.
import { describe, expect, it } from 'vitest';
import { Exercises } from './exercise.ts';
import { f32 } from './jvm.ts';
import { gradePlank, landmark, PoseIdx } from './plank-pose.ts';

function landmarks(mirror: boolean) {
  const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
  for (const [i, [x, y]] of Exercises.PLANK.template) l[i] = landmark(mirror ? f32(1 - x) : x, y);
  return l;
}

describe('ExerciseTest', () => {
  // The ghost the player is asked to match has to be a plank our own detector accepts, facing either way.
  it('theTemplateIsAPerfectPlank', () => {
    expect(gradePlank(landmarks(false), f32(4 / 3))).toBe('PERFECT');
    expect(gradePlank(landmarks(true), f32(4 / 3))).toBe('PERFECT');
  });

  it('unknownExercisesFallBackToThePlank', () => expect(Exercises.byId('somewhere-newer')).toBe(Exercises.PLANK));
});
