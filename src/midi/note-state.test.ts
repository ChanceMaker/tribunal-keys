import { describe, expect, it } from 'vitest';
import { NoteState, type NoteChange } from './note-state';

const on = (note: number, velocity = 80) => ({ type: 'noteon' as const, note, velocity, channel: 0 });
const off = (note: number) => ({ type: 'noteoff' as const, note, channel: 0 });
const pedal = (down: boolean) => ({ type: 'sustain' as const, down, channel: 0 });

describe('NoteState', () => {
  it('tracks held keys in ascending order', () => {
    const s = new NoteState();
    s.apply('kb', on(67));
    s.apply('kb', on(60));
    s.apply('kb', on(64));
    expect(s.pressedNotes()).toEqual([60, 64, 67]);
    s.apply('kb', off(64));
    expect(s.pressedNotes()).toEqual([60, 67]);
  });

  it('keeps released notes sounding while the pedal is down', () => {
    const s = new NoteState();
    s.apply('kb', pedal(true));
    s.apply('kb', on(60));
    s.apply('kb', off(60));
    expect(s.pressedNotes()).toEqual([]);
    expect(s.sustainedNotes()).toEqual([60]);
    expect(s.soundingNotes()).toEqual([60]);
    expect(s.isPedalDown()).toBe(true);
    s.apply('kb', pedal(false));
    expect(s.soundingNotes()).toEqual([]);
    expect(s.isPedalDown()).toBe(false);
  });

  it('does not sustain keys still held when the pedal goes up', () => {
    const s = new NoteState();
    s.apply('kb', pedal(true));
    s.apply('kb', on(60));
    s.apply('kb', pedal(false));
    expect(s.pressedNotes()).toEqual([60]);
    s.apply('kb', off(60));
    expect(s.soundingNotes()).toEqual([]);
  });

  it('keeps two sources independent', () => {
    const s = new NoteState();
    s.apply('sl88', on(60));
    s.apply('screen', on(60));
    s.apply('screen', off(60));
    expect(s.pressedNotes()).toEqual([60]); // the SL88 is still holding it
  });

  it('only applies a pedal to its own source', () => {
    const s = new NoteState();
    s.apply('sl88', pedal(true));
    s.apply('screen', on(62));
    s.apply('screen', off(62));
    expect(s.soundingNotes()).toEqual([]);
  });

  it('clears a source that is unplugged', () => {
    const s = new NoteState();
    s.apply('sl88', pedal(true));
    s.apply('sl88', on(60));
    s.apply('other', on(72));
    s.clearSource('sl88');
    expect(s.soundingNotes()).toEqual([72]);
    expect(s.isPedalDown()).toBe(false);
  });

  it('handles all-notes-off', () => {
    const s = new NoteState();
    s.apply('kb', pedal(true));
    s.apply('kb', on(60));
    s.apply('kb', off(60));
    s.apply('kb', on(64));
    s.apply('kb', { type: 'allnotesoff', channel: 0 });
    expect(s.soundingNotes()).toEqual([]);
  });

  it('reports attacks, including re-striking a sustained note', () => {
    const s = new NoteState();
    const changes: NoteChange[] = [];
    s.subscribe((_, c) => changes.push(c));
    s.apply('kb', pedal(true));
    s.apply('kb', on(60, 100));
    s.apply('kb', off(60));
    s.apply('kb', on(60, 50));
    const attacks = changes.flatMap((c) => c.attacks);
    expect(attacks).toEqual([
      { note: 60, velocity: 100 },
      { note: 60, velocity: 50 },
    ]);
  });

  it('ignores note-off for a key that was never pressed', () => {
    const s = new NoteState();
    let calls = 0;
    s.subscribe(() => calls++);
    s.apply('kb', off(60));
    expect(calls).toBe(0);
  });
});
