/** The MIDI messages the app cares about. Everything else (clock, CCs other than sustain, etc.) is ignored. */
export type MidiEvent =
  | { type: 'noteon'; note: number; velocity: number; channel: number }
  | { type: 'noteoff'; note: number; channel: number }
  | { type: 'sustain'; down: boolean; channel: number }
  | { type: 'allnotesoff'; channel: number };

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const CC_SUSTAIN = 64;
const CC_ALL_SOUND_OFF = 120;
const CC_ALL_NOTES_OFF = 123;

/**
 * Turn one raw MIDI message (as delivered by Web MIDI, which never uses running status)
 * into a MidiEvent, or null if it isn't one we handle.
 */
export function parseMidiMessage(data: ArrayLike<number>): MidiEvent | null {
  if (data.length < 2) return null;
  const status = data[0];
  // Data bytes (<0x80) and system messages (>=0xF0: clock, active sensing, sysex) are ignored.
  if (status < 0x80 || status >= 0xf0) return null;

  const kind = status & 0xf0;
  const channel = status & 0x0f;
  const d1 = data[1] & 0x7f;
  const d2 = (data[2] ?? 0) & 0x7f;

  switch (kind) {
    case NOTE_ON:
      // A note-on with velocity 0 is a note-off by convention.
      return d2 > 0
        ? { type: 'noteon', note: d1, velocity: d2, channel }
        : { type: 'noteoff', note: d1, channel };
    case NOTE_OFF:
      return { type: 'noteoff', note: d1, channel };
    case CONTROL_CHANGE:
      if (d1 === CC_SUSTAIN) return { type: 'sustain', down: d2 >= 64, channel };
      if (d1 === CC_ALL_NOTES_OFF || d1 === CC_ALL_SOUND_OFF) return { type: 'allnotesoff', channel };
      return null;
    default:
      return null;
  }
}
