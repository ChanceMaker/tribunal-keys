import { describe, expect, it } from 'vitest';
import { transposeSteps, WaitMode, type SongStep } from './practice';

const R = (midi: number) => ({ midi, hand: 'right' as const, seconds: 0.5 });
const L = (midi: number) => ({ midi, hand: 'left' as const, seconds: 0.5 });
const step = (bar: number, ...notes: SongStep['notes']): SongStep => ({ bar, notes, time: 0 });

describe('WaitMode', () => {
  it('waits for each note in turn', () => {
    const wait = new WaitMode([step(1, R(60)), step(1, R(62)), step(2, R(64))]);
    expect(wait.remaining()).toEqual([R(60)]);
    expect(wait.noteOn(60)).toBe('correct');
    expect(wait.position).toBe(1);
    expect(wait.noteOn(62)).toBe('correct');
    expect(wait.bar).toBe(2);
    expect(wait.noteOn(64)).toBe('correct');
    expect(wait.finished).toBe(true);
    expect(wait.noteOn(65)).toBe('ignored');
  });

  it('needs every note of a chord, in any order', () => {
    const wait = new WaitMode([step(1, R(60), R(64), R(67)), step(2, R(72))]);
    wait.noteOn(67);
    wait.noteOn(60);
    expect(wait.position).toBe(0);
    expect(wait.remaining()).toEqual([R(64)]);
    wait.noteOn(64);
    expect(wait.position).toBe(1);
  });

  it('counts wrong notes without moving on', () => {
    const wait = new WaitMode([step(1, R(60)), step(1, R(62))]);
    expect(wait.noteOn(61)).toBe('wrong');
    expect(wait.noteOn(62)).toBe('wrong'); // the next note, played too early
    expect(wait.position).toBe(0);
    expect(wait.mistakes).toBe(2);
  });

  it('makes a repeated note be struck again', () => {
    const wait = new WaitMode([step(1, R(64)), step(1, R(64))]);
    wait.noteOn(64);
    expect(wait.position).toBe(1);
    expect(wait.remaining()).toEqual([R(64)]);
    wait.noteOn(64);
    expect(wait.finished).toBe(true);
  });

  it('skips rests and steps for the hand not being practised', () => {
    const steps = [step(1), step(1, L(48)), step(1, R(60), L(43)), step(2, L(41))];
    const wait = new WaitMode(steps, 'right');
    expect(wait.position).toBe(2);
    expect(wait.remaining()).toEqual([R(60)]);
    expect(wait.noteOn(43)).toBe('ignored'); // the left-hand note of the same step
    expect(wait.mistakes).toBe(0);
    wait.noteOn(60);
    expect(wait.finished).toBe(true);

    wait.setHands('left');
    wait.restart();
    expect(wait.remaining()).toEqual([L(48)]);
  });

  it('treats the same pitch in two voices as one key', () => {
    const wait = new WaitMode([step(1, R(67), R(67), R(72))]);
    expect(wait.remaining()).toEqual([R(67), R(72)]);
  });

  it('steps back and forward and restarts', () => {
    const wait = new WaitMode([step(1, R(60)), step(1), step(2, R(62)), step(2, R(64))]);
    wait.skip();
    expect(wait.position).toBe(2); // the empty step is passed over
    wait.noteOn(70);
    wait.back();
    expect(wait.position).toBe(0);
    wait.back();
    expect(wait.position).toBe(0);
    wait.restart();
    expect(wait.mistakes).toBe(0);
  });

  it('carries on from a given step, passing over empty ones', () => {
    const wait = new WaitMode([step(1, R(60)), step(1), step(2, R(62)), step(2, L(48))], 'right');
    wait.noteOn(70);
    wait.moveTo(1);
    expect(wait.position).toBe(2);
    expect(wait.mistakes).toBe(1); // moving doesn't reset the count
    wait.moveTo(3); // left hand only: nothing for the right hand from here
    expect(wait.finished).toBe(true);
    wait.moveTo(99);
    expect(wait.position).toBe(4);
  });

  it('is finished at once for a song with nothing to play', () => {
    const wait = new WaitMode([step(1), step(2)]);
    expect(wait.finished).toBe(true);
    expect(wait.remaining()).toEqual([]);
    expect(wait.bar).toBe(2);
  });
});

describe('transposeSteps', () => {
  const song = [step(1, R(60), L(48)), step(2, R(64))];

  it('moves every note up or down by half steps', () => {
    expect(transposeSteps(song, 2).map((s) => s.notes.map((n) => n.midi))).toEqual([[62, 50], [66]]);
    expect(transposeSteps(song, -12).map((s) => s.notes.map((n) => n.midi))).toEqual([[48, 36], [52]]);
  });

  it('keeps hands, bars and timing, and leaves the original alone', () => {
    const up = transposeSteps(song, 1);
    expect(up[0].notes[1]).toEqual({ midi: 49, hand: 'left', seconds: 0.5 });
    expect(up[1].bar).toBe(2);
    expect(song[0].notes[0].midi).toBe(60);
    expect(transposeSteps(song, 0)).toBe(song);
  });

  it('leaves out notes that would fall off the keyboard, so the song does not get stuck', () => {
    const low = transposeSteps([step(1, L(22), R(60)), step(2, L(21))], -2);
    expect(low.map((s) => s.notes.map((n) => n.midi))).toEqual([[58], []]);
    const wait = new WaitMode(low);
    wait.noteOn(58);
    expect(wait.finished).toBe(true);
    expect(transposeSteps([step(1, R(107))], 2)[0].notes).toEqual([]);
  });
});
