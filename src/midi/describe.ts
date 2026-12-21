import { spellMidi } from '../music/spelling';

/** Realtime messages that arrive many times a second; the monitor counts them instead of listing them. */
export const CLOCK = 0xf8;
export const ACTIVE_SENSING = 0xfe;

const CC_NAMES: Record<number, string> = {
  0: 'bank select',
  1: 'mod wheel',
  7: 'volume',
  10: 'pan',
  11: 'expression',
  32: 'bank select (fine)',
  64: 'sustain pedal',
  66: 'sostenuto pedal',
  67: 'soft pedal',
  120: 'all sound off',
  121: 'reset controllers',
  123: 'all notes off',
};

const SYSTEM: Record<number, string> = {
  0xf0: 'SysEx',
  0xf1: 'MIDI time code',
  0xf2: 'Song position',
  0xf3: 'Song select',
  0xf6: 'Tune request',
  0xf8: 'Clock',
  0xfa: 'Start',
  0xfb: 'Continue',
  0xfc: 'Stop',
  0xfe: 'Active sensing',
  0xff: 'Reset',
};

/** Plain description of any raw MIDI message, for the MIDI monitor. */
export function describeMidi(data: ArrayLike<number>): string {
  if (data.length === 0) return 'Empty message';
  const status = data[0];
  if (status >= 0xf0) return SYSTEM[status] ?? `System message ${hex(status)}`;
  if (status < 0x80) return 'Data without a status byte';

  const ch = `ch ${(status & 0x0f) + 1}`;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;
  const note = (n: number) => spellMidi(n, 'C').name;

  switch (status & 0xf0) {
    case 0x80:
      return `Note off ${note(d1)} · ${ch}`;
    case 0x90:
      return d2 === 0 ? `Note off ${note(d1)} (on, velocity 0) · ${ch}` : `Note on ${note(d1)} velocity ${d2} · ${ch}`;
    case 0xa0:
      return `Key pressure ${note(d1)} ${d2} · ${ch}`;
    case 0xb0:
      return `CC ${d1}${CC_NAMES[d1] ? ` (${CC_NAMES[d1]})` : ''} = ${d2} · ${ch}`;
    case 0xc0:
      return `Program change ${d1 + 1} · ${ch}`;
    case 0xd0:
      return `Channel pressure ${d1} · ${ch}`;
    case 0xe0:
      return `Pitch bend ${((d2 << 7) | d1) - 8192} · ${ch}`;
    default:
      return `Unknown ${hex(status)}`;
  }
}

export function hex(byte: number): string {
  return byte.toString(16).toUpperCase().padStart(2, '0');
}
