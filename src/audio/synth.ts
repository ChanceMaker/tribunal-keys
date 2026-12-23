import type { NoteChange, NoteState } from '../midi/note-state';
import type { NoteOutput } from '../song/player';

interface SynthVoice {
  gain: GainNode;
  oscillators: OscillatorNode[];
}

/**
 * A small built-in piano-like sound, so a controller with no speakers (like the SL88) can be heard
 * without a DAW running. Off by default for what you play: when Bitwig is playing the sound you'd hear
 * it twice. Song playback can use it whether that's on or not.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Notes you're playing, by key. */
  private voices = new Map<number, SynthVoice>();
  /** Notes song playback has scheduled. */
  private scheduled = new Set<SynthVoice>();
  private enabled = false;

  /** Must be called from a user gesture (click/tap) the first time, or the browser keeps audio muted. */
  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) {
      this.releaseAll();
      return;
    }
    await this.wake();
  }

  /** Starts the audio engine. Call it from a click or key press; true once the browser lets it play. */
  async wake(): Promise<boolean> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.25;
      this.master.connect(compressor).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.isRunning();
  }

  /** True once the browser has let audio start (it needs a click or key press first). */
  isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Follow the note state: strike attacked notes, release notes that stopped sounding. */
  handle(state: NoteState, change: NoteChange): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    for (const { note, velocity } of change.attacks) this.strike(note, velocity);
    const sounding = new Set(state.soundingNotes());
    for (const note of [...this.voices.keys()]) if (!sounding.has(note)) this.release(note);
  }

  /** An output for song playback. Call wake() first. */
  readonly playback: NoteOutput = {
    play: (note, velocity, at, until) => this.schedule(note, velocity, at, until),
    silence: () => this.silenceScheduled(),
  };

  private strike(note: number, velocity: number): void {
    this.release(note);
    this.voices.set(note, this.voice(note, velocity, this.ctx!.currentTime));
  }

  /** Plays a note between two performance.now() times, without touching the notes you're playing. */
  private schedule(note: number, velocity: number, at: number, until: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = performance.now();
    const toAudioTime = (t: number) => ctx.currentTime + Math.max(0, t - now) / 1000;
    const voice = this.voice(note, velocity, toAudioTime(at));
    const end = toAudioTime(until);
    voice.gain.gain.setTargetAtTime(0, end, 0.08);
    for (const osc of voice.oscillators) osc.stop(end + 0.6);
    this.scheduled.add(voice);
    voice.oscillators[0].onended = () => this.scheduled.delete(voice);
  }

  private silenceScheduled(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of this.scheduled) {
      const gain = voice.gain.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.setTargetAtTime(0, now, 0.03);
      for (const osc of voice.oscillators) osc.stop(now + 0.2);
    }
    this.scheduled.clear();
  }

  /** Builds one note starting at an audio-clock time. */
  private voice(note: number, velocity: number, start: number): SynthVoice {
    const ctx = this.ctx!;
    const freq = 440 * 2 ** ((note - 69) / 12);
    const level = 0.15 + (velocity / 127) ** 1.5 * 0.85;

    // Harder strikes are brighter; low notes ring longer than high ones.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(16000, freq * (2 + (velocity / 127) * 10));
    const gain = ctx.createGain();
    const decay = 2.5 - ((note - 21) / 87) * 1.8;
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.005);
    gain.gain.setTargetAtTime(level * 0.25, start + 0.005, decay / 3);
    filter.connect(gain).connect(this.master!);

    const partials: [OscillatorType, number, number][] = [
      ['triangle', 1, 1],
      ['sine', 2, 0.35],
      ['sine', 3, 0.12],
    ];
    const oscillators = partials.map(([type, multiple, amount]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * multiple;
      const partialGain = ctx.createGain();
      partialGain.gain.value = amount;
      osc.connect(partialGain).connect(filter);
      osc.start(start);
      return osc;
    });
    return { gain, oscillators };
  }

  private release(note: number): void {
    const voice = this.voices.get(note);
    if (!voice || !this.ctx) return;
    this.voices.delete(note);
    const now = this.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.setTargetAtTime(0, now, 0.08);
    for (const osc of voice.oscillators) osc.stop(now + 0.6);
  }

  private releaseAll(): void {
    for (const note of [...this.voices.keys()]) this.release(note);
  }
}
