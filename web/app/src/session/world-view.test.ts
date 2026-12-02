import { describe, expect, it } from 'vitest';
import { readView, rotationMatrix, WorldViewTracker } from './world-view.ts';

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe('rotationMatrix', () => {
  it('is the identity for a phone lying flat, top towards north', () => {
    rotationMatrix(0, 0, 0).forEach((v, i) => near(v, [1, 0, 0, 0, 1, 0, 0, 0, 1][i]!));
  });

  it('stands the phone up with beta 90: its top points up, its screen faces south', () => {
    const r = rotationMatrix(0, 90, 0);
    // device y axis (the top) is now world up; device z (out of the screen) points south
    near(r[7]!, 1); // up component of device y
    near(r[5]!, -1); // north component of device z
  });
});

describe('readView', () => {
  it('a phone held upright in portrait looks north at the horizon, level', () => {
    const v = readView(rotationMatrix(0, 90, 0), 0);
    near(v.heading, 0);
    near(v.pitchAbs, 0);
    near(v.roll, 0);
  });

  it('in each landscape direction the world stays level on screen, not upside down', () => {
    // standing on its long edge, screen upright: turned anticlockwise the device's right side (x) points up and the
    // screen angle is 90; turned clockwise x points down and the angle is 270
    const anticlockwise = rotationMatrix(0, 0, -90);
    const clockwise = rotationMatrix(0, 0, 90);
    near(anticlockwise[6]!, 1);
    near(clockwise[6]!, -1);
    expect(Math.abs(readView(anticlockwise, 90).roll)).toBeLessThan(90);
    expect(Math.abs(readView(clockwise, 270).roll)).toBeLessThan(90);
    // and with the wrong mapping each would read as upside down
    expect(Math.abs(readView(anticlockwise, 270).roll)).toBeGreaterThan(90);
    expect(Math.abs(readView(clockwise, 90).roll)).toBeGreaterThan(90);
  });

  it('turning right increases the heading', () => {
    const north = readView(rotationMatrix(0, 90, 0), 0).heading;
    const right = readView(rotationMatrix(-30, 90, 0), 0).heading; // alpha grows anticlockwise seen from above
    expect(right).toBeGreaterThan(north);
  });
});

describe('WorldViewTracker', () => {
  it('measures from where the session started, eases, and limits', () => {
    const t = new WorldViewTracker();
    const start = readView(rotationMatrix(40, 70, 0), 0);
    expect(t.update(start)).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    let v = t.view;
    for (let i = 0; i < 200; i++) v = t.update(readView(rotationMatrix(40 - 90, 70, 0), 0)); // turned 90 degrees right
    expect(v.yaw).toBeGreaterThan(55);
    expect(v.yaw).toBeLessThanOrEqual(60); // the turn is limited to 60
  });
});
