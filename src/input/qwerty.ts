import type { MidiEvent } from '../midi/parse';

/**
 * Computer-keyboard piano, the same layout most DAWs (Bitwig included) use:
 *   A W S E D F T G Y H U J K O L P ;   ->  C C# D D# E F F# G G# A A# B C C# D D# E
 * Z / X shift the octave down / up. Hold Space for the sustain pedal.
 * Handy for trying the app with no MIDI keyboard connected.
 */
const LAYOUT: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};

export function attachQwertyKeyboard(
  emit: (event: MidiEvent) => void,
  onOctaveChange: (baseNote: number) => void,
): { baseNote: () => number; releaseAll: () => void } {
  let base = 60; // middle C
  const down = new Map<string, number>();

  const typingInForm = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typingInForm(e)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      base = Math.max(24, Math.min(96, base + (e.code === 'KeyZ' ? -12 : 12)));
      onOctaveChange(base);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      emit({ type: 'sustain', down: true, channel: 0 });
      return;
    }
    const offset = LAYOUT[e.code];
    if (offset === undefined) return;
    const note = base + offset;
    down.set(e.code, note);
    emit({ type: 'noteon', note, velocity: 90, channel: 0 });
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      emit({ type: 'sustain', down: false, channel: 0 });
      return;
    }
    const note = down.get(e.code);
    if (note === undefined) return;
    down.delete(e.code);
    emit({ type: 'noteoff', note, channel: 0 });
  });

  const releaseAll = () => {
    for (const note of down.values()) emit({ type: 'noteoff', note, channel: 0 });
    down.clear();
    emit({ type: 'sustain', down: false, channel: 0 });
  };

  return { baseNote: () => base, releaseAll };
}
