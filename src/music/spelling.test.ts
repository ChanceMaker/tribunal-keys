import { describe, expect, it } from 'vitest';
import { KEYS, pretty, spellMidi, vexKey } from './spelling';

const names = (midis: number[], tonic: string) => midis.map((m) => spellMidi(m, tonic).name);

describe('spellMidi', () => {
  it('names middle C as C4 and the piano range A0-C8', () => {
    expect(spellMidi(60, 'C').name).toBe('C4');
    expect(spellMidi(21, 'C').name).toBe('A0');
    expect(spellMidi(108, 'C').name).toBe('C8');
  });

  it('uses sharps in C major and sharp keys, flats in flat keys', () => {
    expect(names([61, 63, 66, 68, 70], 'C')).toEqual(['C#4', 'D#4', 'F#4', 'G#4', 'A#4']);
    expect(names([61, 63, 66, 68, 70], 'F')).toEqual(['Db4', 'Eb4', 'Gb4', 'Ab4', 'Bb4']);
    expect(names([61, 63, 66, 68, 70], 'D')).toEqual(['C#4', 'D#4', 'F#4', 'G#4', 'A#4']);
  });

  it('follows the scale of the key', () => {
    // D major scale from D4
    expect(names([62, 64, 66, 67, 69, 71, 73], 'D')).toEqual(['D4', 'E4', 'F#4', 'G4', 'A4', 'B4', 'C#5']);
    // B-flat major scale from Bb3
    expect(names([58, 60, 62, 63, 65, 67, 69], 'Bb')).toEqual(['Bb3', 'C4', 'D4', 'Eb4', 'F4', 'G4', 'A4']);
  });

  it('handles spellings that cross the octave boundary', () => {
    expect(spellMidi(59, 'Gb').name).toBe('Cb4'); // B3 written as C-flat 4
    expect(spellMidi(60, 'C#').name).toBe('B#3'); // C4 written as B-sharp 3
    expect(spellMidi(65, 'F#').name).toBe('E#4');
  });
});

describe('helpers', () => {
  it('pretty-prints sharps and flats without touching the letter B', () => {
    expect(pretty('F#4')).toBe('F♯4');
    expect(pretty('Bb')).toBe('B♭');
    expect(pretty('B')).toBe('B');
    expect(pretty('Bbm7b5')).toBe('B♭m7♭5');
  });

  it('builds VexFlow key strings', () => {
    expect(vexKey(spellMidi(70, 'F'))).toBe('bb/4');
    expect(vexKey(spellMidi(66, 'G'))).toBe('f#/4');
  });

  it('offers all 15 key signatures', () => {
    expect(KEYS).toHaveLength(15);
    expect(KEYS.find((k) => k.tonic === 'Bb')?.label).toBe('B♭ major / G minor (2♭)');
    expect(KEYS.find((k) => k.tonic === 'C')?.label).toBe('C major / A minor (no ♯/♭)');
  });
});
