import { describe, expect, it } from 'vitest';
import { describeHarmony } from './harmony';
import { spellMidi } from './spelling';

const h = (midis: number[], tonic = 'C') => describeHarmony(midis.map((m) => spellMidi(m, tonic)));

describe('describeHarmony', () => {
  it('is empty with no notes', () => {
    expect(h([]).kind).toBe('none');
  });

  it('names a single note and calls out middle C', () => {
    expect(h([60])).toMatchObject({ kind: 'note', symbol: 'C4', detail: 'Middle C' });
    expect(h([66], 'G')).toMatchObject({ symbol: 'F♯4' });
  });

  it('names intervals', () => {
    expect(h([60, 67])).toMatchObject({ kind: 'interval', symbol: 'Perfect 5th' });
    expect(h([60, 64]).symbol).toBe('Major 3rd');
    expect(h([60, 63], 'F').symbol).toBe('Minor 3rd');
    expect(h([60, 72]).symbol).toBe('C');
    expect(h([60, 76]).detail).toContain('plus an octave');
    expect(h([21, 108]).detail).toBe('A up to C · 87 half steps (plus 7 octaves)');
  });

  it('names triads and sevenths', () => {
    expect(h([60, 64, 67])).toMatchObject({ kind: 'chord', symbol: 'C', detail: 'C major' });
    expect(h([57, 60, 64]).symbol).toBe('Am');
    expect(h([55, 59, 62, 65]).symbol).toBe('G7');
    expect(h([60, 64, 67, 71]).symbol).toBe('Cmaj7');
  });

  it('names inversions with the bass note', () => {
    expect(h([52, 55, 60])).toMatchObject({ symbol: 'C/E', detail: 'C major, 1st inversion (E in the bass)' });
    expect(h([55, 60, 64])).toMatchObject({ symbol: 'C/G', detail: 'C major, 2nd inversion (G in the bass)' });
  });

  it('spells flat-key chords with flats', () => {
    expect(h([58, 62, 65], 'F')).toMatchObject({ symbol: 'B♭', detail: 'B♭ major' });
  });

  it('ignores doubled notes when naming chords', () => {
    expect(h([48, 60, 64, 67, 72]).symbol).toBe('C');
  });

  it('says so when notes are not a common chord', () => {
    expect(h([60, 61, 62]).kind).toBe('cluster');
    // Tonal calls this "C#Mb5/F"; a player wouldn't, so it isn't named.
    expect(h([65, 67, 73], 'G').kind).toBe('cluster');
  });

  it('writes chord symbols the way musicians do', () => {
    expect(h([60, 64, 67, 74]).symbol).toBe('Cadd9');
    expect(h([59, 62, 65, 69]).symbol).toBe('Bm7♭5');
    expect(h([55, 59, 62, 65]).detail).toBe('G dominant 7th');
    expect(h([60, 65, 67]).symbol).toBe('Csus4');
  });
});
