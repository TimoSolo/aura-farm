// The two visual vocabularies of the session (docs/DESIGN.md "Visual language"), as Preact components: the camera app
// (CameraControls.kt: round grey buttons, the shutter, the red timer pill, the stop capsule, hint pills, the mode strip)
// and the game HUD (Hud.kt: slanted tiles, hard shadows, bold italic capitals). Icons are drawn on a 24-unit grid in SVG.
import type { ComponentChildren } from 'preact';

export type HudStyle = 'primary' | 'secondary' | 'stop';

export function HudButton(props: { label: string; onClick: () => void; style?: HudStyle; wide?: boolean }) {
  const cls = props.style === 'primary' ? '' : props.style === 'stop' ? ' pink' : ' blue';
  return (
    <button class={`hud-button${cls}${props.wide ? ' wide' : ''}${props.style === 'primary' ? ' big' : ''}`} onClick={props.onClick}>
      <span>{props.label}</span>
    </button>
  );
}

/** The countdown (or the overtime) in a slanted tile with a gold edge once the goal is reached. */
export function HudTimer({ text, reached }: { text: string; reached: boolean }) {
  return (
    <div class={'hud-timer' + (reached ? ' reached' : '')}>
      <span>{text}</span>
    </div>
  );
}

/** A short message over the picture: a translucent slanted tag with a bright bar at its left. */
export function HudTag({ text }: { text: string }) {
  return (
    <div class="hud-tag">
      <span>{text}</span>
    </div>
  );
}

/** The big victory banner: a wide slanted yellow tile with bold italic capitals and a hard shadow. */
export function HudBanner({ text }: { text: string }) {
  return (
    <div class="hud-banner">
      <span>{text}</span>
    </div>
  );
}

/** A round translucent button, like the flip and gallery buttons of a camera app. */
export function CameraRoundButton(props: { onClick: () => void; size?: number; label: string; children: ComponentChildren }) {
  const s = props.size ?? 56;
  return (
    <button class="cam-round" style={{ width: `${s}px`, height: `${s}px` }} onClick={props.onClick} aria-label={props.label}>
      {props.children}
    </button>
  );
}

/** The record button: a white ring with a red dot, which squashes a little when pressed. */
export function ShutterButton({ onClick }: { onClick: () => void }) {
  return (
    <button class="cam-shutter" onClick={onClick} aria-label="Start plank">
      <span />
    </button>
  );
}

/** The stop control while recording: a grey capsule with a white square. */
export function StopCapsule({ onClick }: { onClick: () => void }) {
  return (
    <button class="cam-stop" onClick={onClick} aria-label="Stop">
      <span />
    </button>
  );
}

/** The elapsed-time pill of a recording: red with white digits (gold once the goal is reached). */
export function RecordPill({ text, reached }: { text: string; reached: boolean }) {
  return <div class={'cam-pill' + (reached ? ' reached' : '')}>{text}</div>;
}

/** A hint over the picture: a rounded, translucent black pill, like a camera app's tips. */
export function HintPill({ text }: { text: string }) {
  return <div class="cam-hint">{text}</div>;
}

/** The mode strip at the screen edge: the exercises, written upwards, with the current one bright and bold. */
export function ModeStrip({ names, selected }: { names: string[]; selected: number }) {
  return (
    <div class="cam-modes">
      {names.map((n, i) => (
        <span key={n} class={i === selected ? 'on' : ''}>
          {n.toUpperCase()}
        </span>
      ))}
    </div>
  );
}

/** Two curved arrows chasing each other: switch camera. */
export function FlipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round">
      <path d="M4.4 9.2A8 8 0 0 1 18.6 7" />
      <path d="M19.6 14.8A8 8 0 0 1 5.4 17" />
      <path d="M18.9 3.4 19 7.3 15.2 7.6" stroke-linejoin="round" />
      <path d="M5.1 20.6 5 16.7 8.8 16.4" stroke-linejoin="round" />
    </svg>
  );
}

/** A cross: close the session. */
export function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" stroke="#fff" stroke-width="2.6" stroke-linecap="round">
      <path d="M3 3 21 21M21 3 3 21" />
    </svg>
  );
}
