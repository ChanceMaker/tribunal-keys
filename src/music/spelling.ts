import { Key, Note } from 'tonal';

export interface KeyOption {
  /** Major-key tonic in Tonal/VexFlow notation, e.g. "Bb". Also the VexFlow key-signature spec. */
  tonic: string;
  /** Human label, e.g. "B♭ major / G minor (2♭)". */
  label: string;
}

/** The 15 key signatures, flats to sharps around the circle of fifths. */
const CIRCLE = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];

export const KEYS: KeyOption[] = CIRCLE.map((tonic) => {
  const key = Key.majorKey(tonic);
  const n = Math.abs(key.alteration);
  const sig = key.alteration === 0 ? 'no ♯/♭' : `${n}${key.alteration > 0 ? '♯' : '♭'}`;
  return { tonic, label: `${pretty(tonic)} major / ${pretty(key.minorRelative)} minor (${sig})` };
});

export const DEFAULT_KEY = 'C';

export interface SpelledNote {
  midi: number;
  /** Letter + accidental, ASCII: "F#", "Bb", "E". */
  pc: string;
  /** Letter + accidental + octave, ASCII: "F#4". Middle C is C4. */
  name: string;
  octave: number;
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/**
 * Name a MIDI note the way it would be written in the given major key: notes in the scale take the
 * scale's spelling (so F# in D major, E# in C# major); other notes use sharps in sharp keys and in
 * C major, flats in flat keys.
 */
export function spellMidi(midi: number, tonic: string): SpelledNote {
  const key = Key.majorKey(tonic);
  const chroma = ((midi % 12) + 12) % 12;
  const inScale = key.scale.find((n) => Note.chroma(n) === chroma);
  const pc = inScale ?? (key.alteration < 0 ? FLAT_NAMES : SHARP_NAMES)[chroma];

  // Spellings like Cb and B# belong to the neighbouring octave, so find the octave that matches.
  const guess = Math.floor(midi / 12) - 1;
  for (const octave of [guess, guess + 1, guess - 1]) {
    if (Note.midi(`${pc}${octave}`) === midi) return { midi, pc, name: `${pc}${octave}`, octave };
  }
  throw new Error(`Could not spell MIDI note ${midi} in ${tonic}`);
}

/** Display form with real sharp/flat symbols: "F#4" -> "F♯4", "Bb" -> "B♭". */
export function pretty(name: string): string {
  if (!name) return name;
  return name[0] + name.slice(1).replace(/#/g, '♯').replace(/b/g, '♭');
}

/** VexFlow key string: "F#4" -> "f#/4". */
export function vexKey(note: SpelledNote): string {
  return `${note.pc.toLowerCase()}/${note.octave}`;
}

export const MIDDLE_C = 60;
