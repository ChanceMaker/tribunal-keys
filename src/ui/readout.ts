import { describeHarmony } from '../music/harmony';
import { pretty, spellMidi } from '../music/spelling';

export interface ReadoutView {
  sounding: number[];
  lastPlayed: number[];
  tonic: string;
  pedalDown: boolean;
}

/** The big text panel: what you're playing, in plain words. */
export class Readout {
  private symbol: HTMLElement;
  private detail: HTMLElement;
  private notes: HTMLElement;
  private pedal: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.symbol = root.querySelector('[data-symbol]')!;
    this.detail = root.querySelector('[data-detail]')!;
    this.notes = root.querySelector('[data-notes]')!;
    this.pedal = root.querySelector('[data-pedal]')!;
  }

  update(view: ReadoutView): void {
    const live = view.sounding.length > 0;
    const midis = live ? view.sounding : view.lastPlayed;
    const spelled = midis.map((m) => spellMidi(m, view.tonic));
    const harmony = describeHarmony(spelled);

    this.root.classList.toggle('idle', !live);
    this.root.dataset.kind = harmony.kind;
    if (harmony.kind === 'none') {
      this.symbol.textContent = 'Play a note';
      this.detail.textContent = 'Press any key and it will show up here, on the staff, and on the keyboard.';
      this.notes.textContent = '';
    } else {
      this.symbol.textContent = harmony.symbol;
      this.detail.textContent = live ? harmony.detail : `Last played: ${harmony.detail}`;
      this.notes.textContent = spelled.length > 1 ? spelled.map((n) => pretty(n.name)).join('  ·  ') : '';
    }
    this.pedal.classList.toggle('on', view.pedalDown);
  }
}
