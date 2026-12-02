// The chicken's sounds (SoundPlayer.kt) on Web Audio (web/SPEC.md §8). If anything fails to load or play it silently does
// nothing: the timer must keep working without sound.
//
// Audio has to be unlocked by a tap: [unlock] creates and resumes the context, and is called from the click that starts
// the session. Nothing here starts audio from a timer before that.
import type { Sounds } from './session.ts';

const FILES = {
  quiet: '/sounds/cluck_quiet_loop.wav',
  loud: '/sounds/cluck_loud.wav',
  squawk: '/sounds/squawk.wav',
  warning: '/sounds/bwaaak.wav',
} as const;
type Name = keyof typeof FILES;

/** The murmur stays well under the loud cluck, but is clearly audible (was 0.25 on Android, which was inaudible). */
const QUIET_LOOP_VOLUME = 0.5;

export class WebSounds implements Sounds {
  private ctx: AudioContext | null = null;
  private buffers = new Map<Name, AudioBuffer>();
  private loop: AudioBufferSourceNode | null = null;
  private warning: AudioBufferSourceNode | null = null;
  private loading: Promise<void> | null = null;

  /** Call from a tap. Creates the audio context (once), resumes it, and starts decoding the four sounds. */
  unlock(): void {
    try {
      this.ctx ??= new AudioContext();
      void this.ctx.resume().catch(() => {});
      this.loading ??= this.load();
    } catch {
      // no Web Audio: carry on silently
    }
  }

  private async load(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    await Promise.all(
      (Object.keys(FILES) as Name[]).map(async (name) => {
        try {
          const res = await fetch(FILES[name]);
          this.buffers.set(name, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          // a sound that will not load is simply not played
        }
      }),
    );
  }

  private play(name: Name, volume = 1, loop = false): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    const buffer = this.buffers.get(name);
    if (!ctx || !buffer) return null;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain).connect(ctx.destination);
      src.start();
      return src;
    } catch {
      return null;
    }
  }

  private stop(src: AudioBufferSourceNode | null) {
    try {
      src?.stop();
    } catch {
      // already stopped
    }
  }

  startQuietLoop() {
    this.stopQuietLoop();
    this.loop = this.play('quiet', QUIET_LOOP_VOLUME, true);
  }

  stopQuietLoop() {
    this.stop(this.loop);
    this.loop = null;
  }

  loudCluck() {
    this.play('loud');
  }

  squawk() {
    this.play('squawk');
  }

  startWarning() {
    this.stopWarning();
    this.warning = this.play('warning');
  }

  stopWarning() {
    this.stop(this.warning);
    this.warning = null;
  }
}
