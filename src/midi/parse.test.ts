import { describe, expect, it } from 'vitest';
import { parseMidiMessage } from './parse';

describe('parseMidiMessage', () => {
  it('reads note-on with channel and velocity', () => {
    expect(parseMidiMessage([0x93, 60, 100])).toEqual({ type: 'noteon', note: 60, velocity: 100, channel: 3 });
  });

  it('treats note-on with velocity 0 as note-off', () => {
    expect(parseMidiMessage([0x90, 60, 0])).toEqual({ type: 'noteoff', note: 60, channel: 0 });
  });

  it('reads note-off', () => {
    expect(parseMidiMessage([0x80, 21, 64])).toEqual({ type: 'noteoff', note: 21, channel: 0 });
  });

  it('reads the sustain pedal (CC64) with the usual 64 threshold', () => {
    expect(parseMidiMessage([0xb0, 64, 127])).toEqual({ type: 'sustain', down: true, channel: 0 });
    expect(parseMidiMessage([0xb0, 64, 63])).toEqual({ type: 'sustain', down: false, channel: 0 });
  });

  it('reads all-notes-off and all-sound-off', () => {
    expect(parseMidiMessage([0xb1, 123, 0])).toEqual({ type: 'allnotesoff', channel: 1 });
    expect(parseMidiMessage([0xb1, 120, 0])).toEqual({ type: 'allnotesoff', channel: 1 });
  });

  it('ignores clock, active sensing, other CCs and short messages', () => {
    expect(parseMidiMessage([0xf8])).toBeNull();
    expect(parseMidiMessage([0xfe])).toBeNull();
    expect(parseMidiMessage([0xb0, 1, 50])).toBeNull(); // mod wheel
    expect(parseMidiMessage([0xe0, 0, 64])).toBeNull(); // pitch bend
    expect(parseMidiMessage([0x90])).toBeNull();
  });
});
