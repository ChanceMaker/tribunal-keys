import type { MidiEvent } from './parse';

/** What changed in one update, for listeners that need more than the current snapshot (e.g. the synth). */
export interface NoteChange {
  /** Notes that were just struck, with velocity 1-127. Includes re-strikes of a note that was still sounding. */
  attacks: { note: number; velocity: number }[];
}

export type NoteListener = (state: NoteState, change: NoteChange) => void;

interface Voice {
  note: number;
  velocity: number;
}

/**
 * Tracks which notes are down and which are held by the sustain pedal, per source (MIDI device)
 * and channel, so two devices, or a device plus the on-screen keyboard, never cancel each other out.
 */
export class NoteState {
  /** Keys physically held down. Keyed by `source|channel|note`. */
  private pressed = new Map<string, Voice>();
  /** Keys released while the pedal was down, still sounding. Same keying. */
  private sustained = new Map<string, Voice>();
  /** `source|channel` pairs whose sustain pedal is down. */
  private pedals = new Set<string>();
  private listeners = new Set<NoteListener>();

  subscribe(listener: NoteListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  apply(source: string, event: MidiEvent): void {
    const sc = `${source}|${event.channel}`;
    const change: NoteChange = { attacks: [] };

    switch (event.type) {
      case 'noteon': {
        const key = `${sc}|${event.note}`;
        this.sustained.delete(key);
        this.pressed.set(key, { note: event.note, velocity: event.velocity });
        change.attacks.push({ note: event.note, velocity: event.velocity });
        break;
      }
      case 'noteoff': {
        const key = `${sc}|${event.note}`;
        const voice = this.pressed.get(key);
        if (!voice) return;
        this.pressed.delete(key);
        if (this.pedals.has(sc)) this.sustained.set(key, voice);
        break;
      }
      case 'sustain':
        if (event.down) {
          if (this.pedals.has(sc)) return;
          this.pedals.add(sc);
        } else {
          if (!this.pedals.delete(sc)) return;
          deleteWithPrefix(this.sustained, `${sc}|`);
        }
        break;
      case 'allnotesoff':
        deleteWithPrefix(this.pressed, `${sc}|`);
        deleteWithPrefix(this.sustained, `${sc}|`);
        break;
    }
    this.emit(change);
  }

  /** Forget everything from one source, e.g. when its device is unplugged or deselected. */
  clearSource(source: string): void {
    const prefix = `${source}|`;
    const before = this.pressed.size + this.sustained.size + this.pedals.size;
    deleteWithPrefix(this.pressed, prefix);
    deleteWithPrefix(this.sustained, prefix);
    for (const sc of [...this.pedals]) if (sc.startsWith(prefix)) this.pedals.delete(sc);
    if (this.pressed.size + this.sustained.size + this.pedals.size !== before) this.emit({ attacks: [] });
  }

  /** MIDI note numbers of keys held down, ascending, without duplicates. */
  pressedNotes(): number[] {
    return uniqueNotes(this.pressed.values());
  }

  /** Notes sounding only because of the pedal (released keys that aren't also held elsewhere). */
  sustainedNotes(): number[] {
    const pressed = new Set(this.pressedNotes());
    return uniqueNotes(this.sustained.values()).filter((n) => !pressed.has(n));
  }

  /** Every note currently sounding: held or sustained. */
  soundingNotes(): number[] {
    return uniqueNotes([...this.pressed.values(), ...this.sustained.values()]);
  }

  isPedalDown(): boolean {
    return this.pedals.size > 0;
  }

  private emit(change: NoteChange): void {
    for (const listener of this.listeners) listener(this, change);
  }
}

function uniqueNotes(voices: Iterable<Voice>): number[] {
  const notes = new Set<number>();
  for (const v of voices) notes.add(v.note);
  return [...notes].sort((a, b) => a - b);
}

function deleteWithPrefix<V>(map: Map<string, V>, prefix: string): void {
  for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
}
