// Port of android/core/src/test/.../PlankCardTest.kt (the recording codec, the recorder and the card).
import { describe, expect, it } from 'vitest';
import { f32 } from './jvm.ts';
import { CardTrack } from './plank-card.ts';
import { plankTarget } from './plank-target.ts';
import {
  JOINT_VALUES,
  PlankRecorder,
  PlankRecordingCodec,
  recFrame,
  sceneFromId,
  type PlankRecording,
  type RecFrame,
} from './plank-recording.ts';
import { instantsEqual, parseInstant } from './time.ts';

function rec(frames: RecFrame[], durationMs = 20_000): PlankRecording {
  return {
    startedAt: parseInstant('2026-11-04T05:19:13Z'),
    aspect: f32(1.3333),
    mirror: true,
    goalMs: 60_000,
    durationMs,
    completed: false,
    frames,
    target: null,
    scene: 'farm',
  };
}

const frame = (tMs: number, grade = 3, hip: number | null = 175, joints: Float32Array | null = null) =>
  recFrame(tMs, grade, 0.5, hip, joints);

const between = (v: number, lo: number, hi: number, what: string) => {
  expect(v, what).toBeGreaterThanOrEqual(lo);
  expect(v, what).toBeLessThanOrEqual(hi);
};

describe('PlankCardTest', () => {
  it('codecRoundTrips', () => {
    const j = Float32Array.from({ length: JOINT_VALUES }, (_, i) => f32(i) / f32(30));
    j[3] = NaN;
    const r = rec([frame(-500, 1, null), frame(0, 3, 172.5, j)]);
    const back = PlankRecordingCodec.decode(PlankRecordingCodec.encode(r))!;
    expect(back).not.toBeNull();
    expect(instantsEqual(back.startedAt, r.startedAt)).toBe(true);
    expect(back.mirror).toBe(true);
    expect(back.frames).toHaveLength(2);
    expect(back.frames[0]!.tMs).toBe(-500);
    expect(back.frames[0]!.hipDeg).toBeNull();
    expect(back.frames[0]!.joints).toBeNull();
    expect(back.frames[1]!.hipDeg).toBe(f32(172.5));
    expect(Number.isNaN(back.frames[1]!.joints![3]!)).toBe(true);
    expect(Math.abs(back.frames[1]!.joints![6]! - 0.2)).toBeLessThanOrEqual(0.001);
  });

  it('oldRecordingsWithoutTheHeadPointsStillLoad', () => {
    const old =
      '#plank v1 startedAt=2026-11-04T05:19:13Z aspect=1.3333 mirror=true goalMs=60000 durationMs=5000 completed=true\n' +
      '0,3,0.50,172.0,' + Array.from({ length: 26 }, () => '0.5').join(',') + '\n';
    const back = PlankRecordingCodec.decode(old)!;
    const j = back.frames[0]!.joints!;
    expect(j.length).toBe(JOINT_VALUES);
    expect(j[25]).toBeCloseTo(0.5, 3);
    expect(Number.isNaN(j[26]!)).toBe(true); // the eyes, ears and mouth were not recorded
  });

  it('theLocationIsKeptAndOldRecordingsAreOnTheFarm', () => {
    const r = rec([frame(0)]);
    expect(PlankRecordingCodec.decode(PlankRecordingCodec.encode(r))!.scene).toBe('farm');
    expect(PlankRecordingCodec.encode(r).split('\n')[0]).toContain('scene=farm');
    const old =
      '#plank v1 startedAt=2026-11-04T05:19:13Z aspect=1.3333 mirror=true goalMs=60000 durationMs=5000 completed=true\n0,3,0.50,172.0\n';
    expect(PlankRecordingCodec.decode(old)!.scene).toBe('farm');
    expect(sceneFromId('somewhere-from-a-newer-version')).toBe('farm');
  });

  it('decodeRejectsGarbage', () => {
    expect(PlankRecordingCodec.decode('')).toBeNull();
    expect(PlankRecordingCodec.decode('hello')).toBeNull();
  });

  it('recorderKeepsTheLeadInOnly', () => {
    const r = new PlankRecorder(500, 250, 10_000);
    for (let ms = 0; ms <= 30_000; ms += 100) r.add(ms, 3, 0, 170, null);
    const frames = r.framesFor(20_000, 25_000);
    between(frames[0]!.tMs, -10_000, -9_500, 'first');
    between(frames.at(-1)!.tMs, 4_500, 5_000, 'last');
    for (let i = 1; i < frames.length; i++) expect(frames[i]!.tMs - frames[i - 1]!.tMs).toBeGreaterThanOrEqual(250);
  });

  it('smoothingCalmsNoise', () => {
    const frames = Array.from({ length: 81 }, (_, i) => frame(i * 250, 3, i % 2 === 0 ? 170 : 180));
    const track = new CardTrack(rec(frames, 20_000));
    expect(Math.abs(track.hip[40]! - 175)).toBeLessThanOrEqual(2);
  });

  it('missingHipStaysMissing', () => {
    const frames = Array.from({ length: 21 }, (_, i) => frame(i * 250, 3, i === 10 ? null : 175));
    const track = new CardTrack(rec(frames, 5_000));
    expect(Number.isNaN(track.hip[10]!)).toBe(true);
    expect(Number.isNaN(track.hip[9]!)).toBe(false);
  });

  it('timerStopsBeforeTheBodyDiverges', () => {
    // 12 s of a steady plank, then the hip collapses over the last 2 s
    const frames = Array.from({ length: 57 }, (_, i) => {
      const t = i * 250;
      const hip = t < 12_000 ? 175 : f32(175 - f32((t - 12_000) / 10));
      return frame(t, hip > 160 ? 3 : 1, hip);
    });
    between(new CardTrack(rec(frames, 14_000)).stopS, 11.0, 13.6, 'stop');
  });

  it('stopIsTheLastPerfectFrameNotTheLastOkOne', () => {
    const frames = Array.from({ length: 61 }, (_, i) => frame(i * 250, i < 40 ? 3 : 2, 170)); // perfect to 9.75 s, then ok
    expect(new CardTrack(rec(frames, 15_000)).stopS).toBeCloseTo(9.75, 2);
  });

  it('targetSurvivesTheCodec', () => {
    const r: PlankRecording = {
      ...rec([]),
      aspect: f32(1.5),
      mirror: false,
      durationMs: 1000,
      completed: true,
      target: plankTarget(0.1, 0.2, 0.9, 0.5, 0.07, 'L'),
    };
    const back = PlankRecordingCodec.decode(PlankRecordingCodec.encode(r))!;
    expect(back.target!.side).toBe('L');
    expect(Math.abs(back.target!.bx - 0.9)).toBeLessThanOrEqual(0.001);
  });

  it('statsCoverThePlankOnly', () => {
    const frames = Array.from({ length: 61 }, (_, k) => {
      const i = k - 20;
      return frame(i * 250, i < 0 ? 1 : 3, 176);
    });
    const s = new CardTrack(rec(frames, 10_000)).stats;
    expect(Math.abs(s.perfectFraction - 1)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(s.avgHipDeg! - 176)).toBeLessThanOrEqual(0.5);
    between(s.bestStreakMs, 8_000, 10_000, 'best streak');
  });
});
