// Where the phone is pointing, steering the field behind the skeleton (FieldWorld.kt rememberWorldView). Android reads the
// rotation vector sensor; the web reads `deviceorientation` (alpha, beta, gamma), turns it into the same device-to-world
// rotation matrix Android's getRotationMatrixFromVector gives, and runs the same maths on it.
//
// The landscape mapping is the part that bit before: the two landscape directions map the sensor to the screen
// differently, and getting it wrong put the world upside down. Android switches on Display.rotation (ROTATION_90 / 270);
// the web uses screen.orientation.angle (90 / 270), which counts the same way (the device turned anticlockwise is 90).
// Unconfirmed on a device, as on Android: the VIEW lines in the pose log show the numbers.

/** In degrees: [yaw] the turn since the session opened (positive = turned right), [pitch] above (+) or below the horizon, [roll] the world's tilt on screen. */
export interface WorldView {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

export const LEVEL: WorldView = { yaw: 0, pitch: 0, roll: 0 };

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * The device-to-world rotation matrix, row-major as Android's float[9], from W3C device orientation angles (degrees):
 * R = Rz(alpha) Rx(beta) Ry(gamma), world axes east, north, up.
 */
export function rotationMatrix(alpha: number, beta: number, gamma: number): number[] {
  const cA = Math.cos(alpha * RAD), sA = Math.sin(alpha * RAD);
  const cB = Math.cos(beta * RAD), sB = Math.sin(beta * RAD);
  const cG = Math.cos(gamma * RAD), sG = Math.sin(gamma * RAD);
  return [
    cA * cG - sA * sB * sG, -sA * cB, cA * sG + sA * sB * cG,
    sA * cG + cA * sB * sG, cA * cB, sA * sG - cA * sB * cG,
    -cB * sG, sB, cB * cG,
  ];
}

/** The raw readings from one rotation matrix, before the session's start values are taken off. */
export interface RawView {
  /** Compass-like heading of the way the screen looks, degrees. */
  heading: number;
  /** How far the screen looks above the horizon, degrees. */
  pitchAbs: number;
  /** The world's tilt on screen, degrees, before limiting. */
  roll: number;
  /** Which way is up in the screen's axes (for the log). */
  screenUp: [number, number];
}

/** [screenAngle] is screen.orientation.angle: 0, 90, 180 or 270. */
export function readView(r: number[], screenAngle: number): RawView {
  // the way the screen looks (into the screen, like looking through a window), in east/north/up
  const de = -r[2]!, dn = -r[5]!, du = -r[8]!;
  // which way is up, in the phone's own axes, then in the screen's axes for the current rotation
  const ux = r[6]!, uy = r[7]!;
  const [sx, sy] =
    screenAngle === 90 ? [-uy, ux] : screenAngle === 180 ? [-ux, -uy] : screenAngle === 270 ? [uy, -ux] : [ux, uy];
  return {
    heading: Math.atan2(de, dn) * DEG,
    pitchAbs: Math.asin(Math.min(1, Math.max(-1, du))) * DEG,
    roll: Math.atan2(sx, sy) * DEG,
    screenUp: [sx, sy],
  };
}

/** Moves [cur] towards [target]: ignores tiny sensor noise, and otherwise eases so the scene never twitches. */
function ease(cur: number, target: number): number {
  const d = target - cur;
  return Math.abs(d) < 0.35 ? cur : cur + (d - 0.35 * Math.sign(d)) * 0.08;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Turns a stream of readings into the eased [WorldView], relative to where the phone was when it started. */
export class WorldViewTracker {
  private heading0: number | null = null;
  private pitch0: number | null = null;
  view: WorldView = LEVEL;

  update(raw: RawView): WorldView {
    const h0 = (this.heading0 ??= raw.heading);
    let yaw = raw.heading - h0;
    while (yaw > 180) yaw -= 360;
    while (yaw < -180) yaw += 360;
    // pitch is measured from where the phone was propped when the session opened (a propped phone leans back, which
    // would otherwise push the whole horizon off the screen)
    const p0 = (this.pitch0 ??= raw.pitchAbs);
    const pitch = clamp(raw.pitchAbs - p0, -20, 20);
    const roll = clamp(raw.roll, -20, 20);
    this.view = {
      yaw: ease(this.view.yaw, clamp(yaw, -60, 60)),
      pitch: ease(this.view.pitch, pitch),
      roll: ease(this.view.roll, roll),
    };
    return this.view;
  }
}
