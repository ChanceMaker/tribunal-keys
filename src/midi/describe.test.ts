import { describe, expect, it } from 'vitest';
import { describeMidi } from './describe';

describe('describeMidi', () => {
  it('describes note messages with names and 1-based channels', () => {
    expect(describeMidi([0x90, 60, 100])).toBe('Note on C4 velocity 100 · ch 1');
    expect(describeMidi([0x8f, 61, 0])).toBe('Note off C#4 · ch 16');
    expect(describeMidi([0x90, 60, 0])).toBe('Note off C4 (on, velocity 0) · ch 1');
  });

  it('names common controllers', () => {
    expect(describeMidi([0xb0, 64, 127])).toBe('CC 64 (sustain pedal) = 127 · ch 1');
    expect(describeMidi([0xb2, 74, 10])).toBe('CC 74 = 10 · ch 3');
  });

  it('describes pressure, bend, program and system messages', () => {
    expect(describeMidi([0xa0, 60, 40])).toBe('Key pressure C4 40 · ch 1');
    expect(describeMidi([0xe0, 0, 64])).toBe('Pitch bend 0 · ch 1');
    expect(describeMidi([0xc0, 4])).toBe('Program change 5 · ch 1');
    expect(describeMidi([0xf8])).toBe('Clock');
    expect(describeMidi([0xfa])).toBe('Start');
  });
});
