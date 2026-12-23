import type { SongNote, SongStep } from './practice';

/**
 * Somewhere to play notes: the app's built-in sound, or a MIDI output such as a hardware synth.
 * Times are performance.now() milliseconds, so notes can be sent a little ahead and land on time.
 */
export interface NoteOutput {
  play(midi: number, velocity: number, at: number, until: number): void;
  /** Silences everything it was asked to play, including notes scheduled ahead. */
  silence(): void;
}

export interface PlayerEvents {
  /** The cursor should be on this step now. */
  onStep(index: number): void;
  /** The song played to the end. */
  onEnd(): void;
}

/** Notes are sent this far ahead, so a busy page doesn't make them late. */
const LOOKAHEAD_MS = 120;
const TICK_MS = 25;
/** The first note comes just after pressing Play, so it can be sent ahead like the rest. */
const LEAD_IN_MS = 60;
const VELOCITY = 80;
/** Notes let go a little early, so a repeated note is heard as a new strike. */
const ARTICULATION = 0.92;
const SHORTEST_NOTE_MS = 60;

/** Plays a song through at its tempo (or slower or faster), moving the cursor along with it. */
export class Player {
  private output: NoteOutput | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private speed = 1;
  /** Song time (seconds at the score's tempo) at `anchorAt` (performance.now()). */
  private anchorTime = 0;
  private anchorAt = 0;
  private nextToSend = 0;
  private nextToShow = 0;
  /** When the last note has finished sounding, in song time. */
  private readonly end: number;

  constructor(
    private readonly steps: SongStep[],
    private readonly events: PlayerEvents,
  ) {
    this.end = Math.max(0, ...steps.map((s) => s.time + Math.max(0, ...s.notes.map((n) => n.seconds))));
  }

  get playing(): boolean {
    return this.output !== null;
  }

  /** Starts playing from a step (from the beginning if that's past the end). Speed 1 is the score's tempo. */
  play(from: number, speed: number, output: NoteOutput): void {
    this.stop();
    if (this.steps.length === 0) return;
    const start = from >= 0 && from < this.steps.length ? from : 0;
    this.output = output;
    this.speed = speed;
    this.anchorTime = this.steps[start].time;
    this.anchorAt = performance.now() + LEAD_IN_MS;
    this.nextToSend = start;
    this.nextToShow = start;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  /** Stops now, cutting off any notes still sounding. */
  stop(): void {
    const output = this.output;
    if (!output) return;
    this.finish();
    output.silence();
  }

  private finish(): void {
    clearInterval(this.timer);
    this.output = null;
  }

  /** Changes the speed without a jump: playing carries on from where it is. */
  setSpeed(speed: number): void {
    if (this.output) {
      const now = performance.now();
      this.anchorTime = this.songTime(now);
      this.anchorAt = now;
    }
    this.speed = speed;
  }

  /** Song time at a moment (performance.now() milliseconds). */
  private songTime(at: number): number {
    return this.anchorTime + ((at - this.anchorAt) / 1000) * this.speed;
  }

  /** When a song time comes round, in performance.now() milliseconds. */
  private when(time: number): number {
    return this.anchorAt + ((time - this.anchorTime) * 1000) / this.speed;
  }

  private tick(): void {
    const output = this.output;
    if (!output) return;
    const now = performance.now();

    while (this.nextToSend < this.steps.length) {
      const step = this.steps[this.nextToSend];
      const at = this.when(step.time);
      if (at > now + LOOKAHEAD_MS) break;
      for (const note of distinct(step.notes)) {
        const length = Math.max(SHORTEST_NOTE_MS, (note.seconds * 1000 * ARTICULATION) / this.speed);
        output.play(note.midi, VELOCITY, at, at + length);
      }
      this.nextToSend++;
    }

    let shown = -1;
    while (this.nextToShow < this.steps.length && this.when(this.steps[this.nextToShow].time) <= now) {
      shown = this.nextToShow++;
    }
    if (shown >= 0) this.events.onStep(shown);

    if (this.nextToShow >= this.steps.length && now >= this.when(this.end)) {
      this.finish(); // the last notes ring out
      this.events.onEnd();
    }
  }
}

/** One of each key: two voices sharing a pitch strike it once, for the longer of the two lengths. */
export function distinct(notes: SongNote[]): SongNote[] {
  const byKey = new Map<number, SongNote>();
  for (const note of notes) {
    const seen = byKey.get(note.midi);
    if (!seen || note.seconds > seen.seconds) byKey.set(note.midi, note);
  }
  return [...byKey.values()];
}

/** Plays notes on a MIDI output, e.g. a hardware synth. Channel 0 is MIDI channel 1. */
export function midiOutput(port: Pick<MIDIOutput, 'send'> & { clear?: () => void }, channel = 0): NoteOutput {
  const sent = new Set<number>();
  const send = (data: number[], at?: number) => {
    try {
      port.send(data, at);
    } catch {
      // Unplugged mid-song: nothing to play on.
    }
  };
  return {
    play(midi, velocity, at, until) {
      send([0x90 | channel, midi, velocity], at);
      send([0x80 | channel, midi, 0], until);
      sent.add(midi);
    },
    silence() {
      port.clear?.(); // drops notes sent ahead, where the browser supports it
      for (const midi of sent) send([0x80 | channel, midi, 0]);
      send([0xb0 | channel, 123, 0]); // all notes off
      sent.clear();
    },
  };
}
