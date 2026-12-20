import { Chord, Interval } from 'tonal';
import { MIDDLE_C, pretty, type SpelledNote } from './spelling';

export interface Harmony {
  kind: 'none' | 'note' | 'interval' | 'chord' | 'cluster';
  /** Short, big label: "C", "Am7", "C/E", "Perfect 5th", "F♯4". */
  symbol: string;
  /** Plain-language explanation for a beginner. */
  detail: string;
}

const NONE: Harmony = { kind: 'none', symbol: '', detail: '' };

/** Describe what is being played: one note, an interval between two notes, or a named chord. */
export function describeHarmony(notes: SpelledNote[]): Harmony {
  if (notes.length === 0) return NONE;
  const sorted = [...notes].sort((a, b) => a.midi - b.midi);
  const pcs = uniqueBy(sorted, (n) => n.midi % 12);

  if (sorted.length === 1) {
    const n = sorted[0];
    return {
      kind: 'note',
      symbol: pretty(n.name),
      detail: n.midi === MIDDLE_C ? 'Middle C' : `${pretty(n.pc)}, octave ${n.octave}`,
    };
  }

  if (pcs.length === 1) {
    return { kind: 'interval', symbol: pretty(sorted[0].pc), detail: `${pretty(sorted[0].pc)} in octaves` };
  }

  if (pcs.length === 2) {
    const low = sorted[0];
    const high = sorted.find((n) => n.midi % 12 !== low.midi % 12)!;
    return describeInterval(low, high);
  }

  // Tonal can name almost any set of notes; only report the chords a player would recognise.
  for (const symbol of Chord.detect(sorted.map((n) => n.name))) {
    const harmony = describeChord(symbol);
    if (harmony) return harmony;
  }
  return { kind: 'cluster', symbol: 'No chord name', detail: 'These notes don’t form a common chord' };
}

function describeInterval(low: SpelledNote, high: SpelledNote): Harmony {
  const iv = Interval.get(Interval.distance(low.name, high.name));
  const semitones = high.midi - low.midi;
  const compound = iv.oct > 0 ? ` (plus ${iv.oct === 1 ? 'an octave' : `${iv.oct} octaves`})` : '';
  const name = iv.empty ? `${semitones} half steps` : intervalName(iv.q, iv.simple);
  return {
    kind: 'interval',
    symbol: name,
    detail: `${pretty(low.pc)} up to ${pretty(high.pc)} · ${semitones} half step${semitones === 1 ? '' : 's'}${compound}`,
  };
}

const QUALITY: Record<string, string> = {
  P: 'Perfect',
  M: 'Major',
  m: 'Minor',
  A: 'Augmented',
  d: 'Diminished',
  AA: 'Doubly augmented',
  dd: 'Doubly diminished',
};

function intervalName(quality: string, simple: number): string {
  if (simple === 1) return quality === 'P' ? 'Unison' : `${QUALITY[quality] ?? quality} unison`;
  if (simple === 8) return quality === 'P' ? 'Octave' : `${QUALITY[quality] ?? quality} octave`;
  return `${QUALITY[quality] ?? quality} ${ordinal(simple)}`;
}

function ordinal(n: number): string {
  return `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
}

const INVERSION = ['root position', '1st inversion', '2nd inversion', '3rd inversion'];

/** Common chord types, keyed by Tonal's main alias: [suffix as musicians write it, plain name]. */
const COMMON_CHORDS: Record<string, [string, string]> = {
  M: ['', 'major'],
  m: ['m', 'minor'],
  aug: ['aug', 'augmented'],
  dim: ['dim', 'diminished'],
  sus4: ['sus4', 'suspended 4th'],
  sus2: ['sus2', 'suspended 2nd'],
  '7': ['7', 'dominant 7th'],
  maj7: ['maj7', 'major 7th'],
  m7: ['m7', 'minor 7th'],
  m7b5: ['m7b5', 'half-diminished 7th'],
  dim7: ['dim7', 'diminished 7th'],
  mMaj7: ['m(maj7)', 'minor-major 7th'],
  '6': ['6', 'major 6th'],
  m6: ['m6', 'minor 6th'],
  '7sus4': ['7sus4', 'dominant 7th, suspended 4th'],
  Madd9: ['add9', 'major, added 9th'],
  madd9: ['m(add9)', 'minor, added 9th'],
  '9': ['9', 'dominant 9th'],
  maj9: ['maj9', 'major 9th'],
  m9: ['m9', 'minor 9th'],
  '6add9': ['6/9', 'major 6th, added 9th'],
  '11': ['11', 'dominant 11th'],
  m11: ['m11', 'minor 11th'],
  '13': ['13', 'dominant 13th'],
  '7b9': ['7b9', 'dominant 7th, flat 9th'],
  '7#9': ['7#9', 'dominant 7th, sharp 9th'],
  '7#5': ['7#5', 'augmented 7th'],
  'maj7#5': ['maj7#5', 'augmented major 7th'],
};

/**
 * Turn a Tonal chord symbol such as "CM/E" into a display symbol and a plain description,
 * or null if it isn't a common chord type.
 */
export function describeChord(tonalSymbol: string): Harmony | null {
  const [base, bass] = tonalSymbol.split('/');
  const chord = Chord.get(base);
  const common = COMMON_CHORDS[chord.aliases[0] ?? ''];
  if (chord.empty || !chord.tonic || !common) return null;

  const [suffix, typeName] = common;
  const symbol = pretty(chord.tonic + suffix) + (bass ? `/${pretty(bass)}` : '');
  let detail = `${pretty(chord.tonic)} ${typeName}`;
  if (bass) {
    const position = chord.notes.indexOf(bass);
    detail +=
      position > 0 && position < INVERSION.length
        ? `, ${INVERSION[position]} (${pretty(bass)} in the bass)`
        : ` with ${pretty(bass)} in the bass`;
  }
  return { kind: 'chord', symbol, detail };
}

function uniqueBy<T, K>(items: T[], key: (t: T) => K): T[] {
  const seen = new Set<K>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
