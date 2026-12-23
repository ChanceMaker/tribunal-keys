import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { distinct, midiOutput, Player, type NoteOutput } from './player';
import type { SongStep } from './practice';

const R = (midi: number, seconds = 0.5) => ({ midi, hand: 'right' as const, seconds });
const L = (midi: number, seconds = 0.5) => ({ midi, hand: 'left' as const, seconds });
const step = (time: number, ...notes: SongStep['notes']): SongStep => ({ time, bar: 1 + Math.floor(time / 2), notes });

/** Records what would be played, with times relative to when Play was pressed. */
class FakeOutput implements NoteOutput {
  notes: { midi: number; at: number; until: number }[] = [];
  silenced = 0;
  constructor(private readonly start: number) {}
  play(midi: number, _velocity: number, at: number, until: number): void {
    this.notes.push({ midi, at: Math.round(at - this.start), until: Math.round(until - this.start) });
  }
  silence(): void {
    this.silenced++;
  }
}

describe('Player', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  const song = [step(0, R(64), L(48, 2)), step(0.5, R(62)), step(1, R(60, 1)), step(2)];

  function start(from = 0, speed = 1) {
    const shown: number[] = [];
    let ended = 0;
    const player = new Player(song, { onStep: (i) => shown.push(i), onEnd: () => ended++ });
    const output = new FakeOutput(performance.now());
    player.play(from, speed, output);
    return { player, output, shown, ended: () => ended };
  }

  it('plays each step at its time and moves the cursor along', () => {
    const { output, shown, ended } = start();
    vi.advanceTimersByTime(1100);
    expect(output.notes).toEqual([
      { midi: 64, at: 60, until: 520 }, // 60 ms lead-in; let go a little early
      { midi: 48, at: 60, until: 1900 },
      { midi: 62, at: 560, until: 1020 },
      { midi: 60, at: 1060, until: 1980 },
    ]);
    expect(shown).toEqual([0, 1, 2]);
    expect(ended()).toBe(0);
  });

  it('ends once the last notes have sounded, letting them ring out', () => {
    const { player, output, shown, ended } = start();
    vi.advanceTimersByTime(2500);
    expect(shown.at(-1)).toBe(3);
    expect(ended()).toBe(1);
    expect(player.playing).toBe(false);
    expect(output.silenced).toBe(0);
  });

  it('plays slower or faster', () => {
    const { output } = start(0, 0.5);
    vi.advanceTimersByTime(1200);
    expect(output.notes.map((n) => [n.midi, n.at])).toEqual([
      [64, 60],
      [48, 60],
      [62, 1060],
    ]);
    expect(output.notes[0].until).toBe(60 + 920); // half speed: twice as long
  });

  it('starts from a step, or from the beginning when past the end', () => {
    const a = start(2);
    vi.advanceTimersByTime(100);
    expect(a.output.notes.map((n) => n.midi)).toEqual([60]);
    expect(a.output.notes[0].at).toBe(60);
    a.player.stop();
    const b = start(9);
    vi.advanceTimersByTime(100);
    expect(b.output.notes.map((n) => n.midi)).toEqual([64, 48]);
  });

  it('stops at once, silencing the output', () => {
    const { player, output, shown } = start();
    vi.advanceTimersByTime(600);
    player.stop();
    const sent = output.notes.length;
    vi.advanceTimersByTime(2000);
    expect(output.silenced).toBe(1);
    expect(output.notes.length).toBe(sent);
    expect(shown).toEqual([0, 1]);
    expect(player.playing).toBe(false);
  });

  it('changes speed without jumping', () => {
    const { player, output } = start();
    vi.advanceTimersByTime(560); // step 1 (0.5 s) is playing
    player.setSpeed(0.5);
    vi.advanceTimersByTime(1100);
    // 0.5 s of song left until step 2 now takes 1 s.
    expect(output.notes.find((n) => n.midi === 60)?.at).toBe(560 + 1000);
  });
});

describe('distinct', () => {
  it('strikes a pitch shared by two voices once, for the longer length', () => {
    expect(distinct([R(60, 0.5), L(60, 1), R(64)])).toEqual([L(60, 1), R(64)]);
  });
});

describe('midiOutput', () => {
  it('sends note on and off at their times, and silences with note offs', () => {
    const sent: [number[], number | undefined][] = [];
    const output = midiOutput({ send: (data, at) => void sent.push([[...data], at]) });
    output.play(60, 80, 1000, 1500);
    output.silence();
    expect(sent).toEqual([
      [[0x90, 60, 80], 1000],
      [[0x80, 60, 0], 1500],
      [[0x80, 60, 0], undefined],
      [[0xb0, 123, 0], undefined],
    ]);
  });

  it('keeps going if the device was unplugged', () => {
    const output = midiOutput({
      send: () => {
        throw new DOMException('disconnected', 'InvalidStateError');
      },
    });
    expect(() => {
      output.play(60, 80, 0, 100);
      output.silence();
    }).not.toThrow();
  });
});
