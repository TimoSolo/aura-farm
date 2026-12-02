// Port of android/core/src/test/.../PoseLogTest.kt.
import { describe, expect, it } from 'vitest';
import { landmark, PoseIdx, type Landmark } from './plank-pose.ts';
import { PoseLog } from './pose-log.ts';

function pose(): Landmark[] {
  const l = Array.from({ length: PoseIdx.COUNT }, () => landmark(0, 0, 0));
  l[11] = landmark(0.25, 0.5);
  l[13] = landmark(0.25, 0.62);
  l[23] = landmark(0.5, 0.54);
  l[27] = landmark(0.8, 0.58);
  return l;
}

const rows = (log: PoseLog) =>
  log.render().split('\n').filter((l) => l.trim() && !l.startsWith('#')).slice(1); // drop header
const header = (log: PoseLog) => log.render().split('\n').find((l) => l.startsWith('t_ms,'))!;

describe('PoseLogTest', () => {
  it('rowHasAColumnPerHeaderField', () => {
    const log = new PoseLog();
    log.addFrame(0, 'IDLE', pose(), 0.75, 'PERFECT');
    expect(rows(log)).toHaveLength(1);
    expect(rows(log)[0]!.split(',').length).toBe(header(log).split(',').length);
  });

  it('rowsCarryTheVerdictAndMetrics', () => {
    const log = new PoseLog();
    log.addFrame(1234, 'RUNNING', pose(), 1, 'PERFECT');
    const row = rows(log)[0]!;
    expect(row.startsWith('1234,RUNNING,PERFECT,0.00,0.00,,1.000,L,A,'), row).toBe(true);
    expect(row).toContain('0.250,0.500'); // left shoulder x,y
  });

  it('filterAndAuraAreLogged', () => {
    const log = new PoseLog();
    log.addFrame(500, 'PLANKING', pose(), 1, 'OK', Math.fround(0.83), Math.fround(0.4));
    expect(rows(log)[0]!.startsWith('500,PLANKING,OK,0.83,0.40,,1.000,'), rows(log)[0]).toBe(true);
  });

  it('targetOffsetIsLogged', () => {
    const log = new PoseLog();
    log.addFrame(500, 'PLANKING', pose(), 1, 'OK', 0, 0, Math.fround(0.42));
    expect(rows(log)[0]!.startsWith('500,PLANKING,OK,0.00,0.00,0.42,1.000,'), rows(log)[0]).toBe(true);
  });

  it('theLowestPresenceIsLoggedAfterTheLowestVisibility', () => {
    const log = new PoseLog();
    const p = pose();
    p[23] = landmark(0.5, 0.54, 0.9, 0.37);
    log.addFrame(0, 'PLANKING', p, 1, 'OK');
    const h = header(log).split(',');
    const row = rows(log)[0]!.split(',');
    expect(row[h.indexOf('min_pres')]).toBe('0.37');
    expect(h.indexOf('min_pres')).toBe(h.indexOf('min_vis') + 1);
  });

  it('framesAreThrottled', () => {
    const log = new PoseLog(1000, 250);
    for (const t of [0, 100, 249, 250, 400, 520]) log.addFrame(t, 'IDLE', pose(), 1, 'NOT_PLANK');
    expect(rows(log).map((r) => r.split(',')[0])).toEqual(['0', '250', '520']);
  });

  it('noPersonStillLogsARow', () => {
    const log = new PoseLog();
    log.addFrame(0, 'IDLE', null, Math.fround(0.75), 'NO_BODY');
    const row = rows(log)[0]!;
    expect(row.split(',').length).toBe(header(log).split(',').length);
    expect(row.startsWith('0,IDLE,NO_BODY,0.00,0.00,,0.750,'), row).toBe(true);
  });

  it('eventsAreInterleavedAsComments', () => {
    const log = new PoseLog();
    log.addFrame(0, 'IDLE', pose(), 1, 'PERFECT');
    log.addEvent(1500, 'STARTED');
    expect(log.render()).toContain('# 1500 STARTED');
  });

  it('keepsOnlyTheMostRecentLines', () => {
    const log = new PoseLog(3, 0);
    for (let t = 0; t <= 9; t++) log.addFrame(t, 'IDLE', pose(), 1, 'PERFECT');
    expect(rows(log).map((r) => r.split(',')[0])).toEqual(['7', '8', '9']);
  });

  it('clearStartsOverWithNewMeta', () => {
    const log = new PoseLog();
    log.addFrame(0, 'IDLE', pose(), 1, 'PERFECT');
    log.clear('camera=front');
    expect(log.size).toBe(0);
    expect(log.render()).toContain('# camera=front');
  });
});
