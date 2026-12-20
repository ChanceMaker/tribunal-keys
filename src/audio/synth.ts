import type { NoteChange, NoteState } from '../midi/note-state';

interface SynthVoice {
  gain: GainNode;
  oscillators: OscillatorNode[];
}

/**
 * A small built-in piano-like sound, so a controller with no speakers (like the SL88) can be heard
 * without a DAW running. Off by default: when Bitwig is playing the sound you'd hear it twice.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Map<number, SynthVoice>();
  private enabled = false;

  /** Must be called from a user gesture (click/tap) the first time, or the browser keeps audio muted. */
  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) {
      this.releaseAll();
      return;
    }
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

  private strike(note: number, velocity: number): void {
    const ctx = this.ctx!;
    this.release(note);
    const now = ctx.currentTime;
    const freq = 440 * 2 ** ((note - 69) / 12);
    const level = 0.15 + (velocity / 127) ** 1.5 * 0.85;

    // Harder strikes are brighter; low notes ring longer than high ones.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(16000, freq * (2 + (velocity / 127) * 10));
    const gain = ctx.createGain();
    const decay = 2.5 - ((note - 21) / 87) * 1.8;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.005);
    gain.gain.setTargetAtTime(level * 0.25, now + 0.005, decay / 3);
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
      osc.start(now);
      return osc;
    });
    this.voices.set(note, { gain, oscillators });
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
