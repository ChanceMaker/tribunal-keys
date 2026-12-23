import { parseMidiMessage, type MidiEvent } from './parse';

export const ALL_INPUTS = 'all';

export interface InputInfo {
  id: string;
  name: string;
}

export type MidiStatus = 'insecure' | 'unsupported' | 'denied' | 'ready';

export interface MidiInputCallbacks {
  onEvent(sourceId: string, event: MidiEvent): void;
  /** Every message exactly as received, including ones the app ignores (for the MIDI monitor). */
  onRaw?(sourceId: string, data: Uint8Array): void;
  /** Called with the current list whenever a device is plugged in or removed. */
  onDevicesChanged(inputs: InputInfo[]): void;
  /** The same for outputs (devices the app can send notes to, such as a synth). */
  onOutputsChanged?(outputs: InputInfo[]): void;
  /** A source stopped being listened to (unplugged or deselected); its held notes should be dropped. */
  onSourceDetached(sourceId: string): void;
}

/**
 * Owns the Web MIDI connection: asks for permission, lists inputs and outputs, follows hot-plugging,
 * and forwards parsed messages from the selected input (or all of them).
 */
export class MidiInputManager {
  private access: MIDIAccess | null = null;
  private selected: string = ALL_INPUTS;
  private attached = new Set<string>();

  constructor(private readonly callbacks: MidiInputCallbacks) {}

  async start(selected: string): Promise<MidiStatus> {
    this.selected = selected;
    if (!window.isSecureContext) return 'insecure';
    if (typeof navigator.requestMIDIAccess !== 'function') return 'unsupported';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch {
      return 'denied';
    }
    this.access.addEventListener('statechange', () => this.refresh());
    this.refresh();
    return 'ready';
  }

  select(id: string): void {
    this.selected = id;
    this.refresh();
  }

  getSelected(): string {
    return this.selected;
  }

  inputs(): InputInfo[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()]
      .filter((input) => input.state === 'connected')
      .map((input) => ({ id: input.id, name: input.name || 'Unnamed MIDI input' }));
  }

  /** Devices the app can send notes to, such as a synth (for playing songs). */
  outputs(): InputInfo[] {
    if (!this.access) return [];
    return [...this.access.outputs.values()]
      .filter((output) => output.state === 'connected')
      .map((output) => ({ id: output.id, name: output.name || 'Unnamed MIDI output' }));
  }

  output(id: string): MIDIOutput | undefined {
    const output = this.access?.outputs.get(id);
    return output?.state === 'connected' ? output : undefined;
  }

  private refresh(): void {
    if (!this.access) return;
    const wanted = new Set<string>();

    for (const input of this.access.inputs.values()) {
      const listen =
        input.state === 'connected' && (this.selected === ALL_INPUTS || input.id === this.selected);
      if (listen) {
        wanted.add(input.id);
        if (!this.attached.has(input.id)) {
          // Assigning onmidimessage opens the port.
          input.onmidimessage = (msg) => {
            if (!msg.data) return;
            this.callbacks.onRaw?.(input.id, msg.data);
            const event = parseMidiMessage(msg.data);
            if (event) this.callbacks.onEvent(input.id, event);
          };
        }
      } else if (this.attached.has(input.id)) {
        input.onmidimessage = null;
        // Release the port so other apps can open it on systems without multi-client MIDI.
        void input.close();
      }
    }

    for (const id of this.attached) if (!wanted.has(id)) this.callbacks.onSourceDetached(id);
    this.attached = wanted;
    this.callbacks.onDevicesChanged(this.inputs());
    this.callbacks.onOutputsChanged?.(this.outputs());
  }
}
