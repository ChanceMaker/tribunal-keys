import {
  Accidental,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  Voice,
  type RenderContext,
  type StaveConnectorType,
} from 'vexflow/bravura';
import { MIDDLE_C, spellMidi, vexKey } from '../music/spelling';

export interface StaffView {
  pressed: number[];
  sustained: number[];
  /** Shown faded when nothing is sounding, so a quick note stays visible after release. */
  lastPlayed: number[];
  tonic: string;
}

/*
 * Layout in unscaled VexFlow units (10 units between staff lines). There's enough room above and
 * below for ledger lines across the full 88-key range: C8 sits 18 steps above the treble staff,
 * A0 13 steps below the bass staff.
 */
const TOP_ROOM = 105;
const STAFF_GAP = 70;
const BOTTOM_ROOM = 80;
const LINE_SPAN = 40;
/** VexFlow puts the first staff line this far below the stave's y. */
const STAVE_LINE_OFFSET = 40;
const LOGICAL_HEIGHT = TOP_ROOM + LINE_SPAN + STAFF_GAP + LINE_SPAN + BOTTOM_ROOM;
const LEFT = 18;
const RIGHT_PAD = 18;
const NOTE_WIDTH = 160;

const COLOR_PRESSED = '#0b6bcb';
const COLOR_SUSTAINED = '#5b8fc4';
const COLOR_GHOST = '#a9a39a';

/** A treble + bass grand staff showing the notes being played, spelled for the chosen key. */
export class GrandStaff {
  private host: HTMLElement;
  private view: StaffView = { pressed: [], sustained: [], lastPlayed: [], tonic: 'C' };
  private resizeObserver: ResizeObserver;

  constructor(host: HTMLElement) {
    this.host = host;
    this.resizeObserver = new ResizeObserver(() => this.render());
    this.resizeObserver.observe(host);
  }

  update(view: StaffView): void {
    this.view = view;
    this.render();
  }

  render(): void {
    const { width: pxWidth, height: pxHeight } = this.host.getBoundingClientRect();
    if (pxWidth < 50 || pxHeight < 50) return;

    // Scale so the whole layout fits the available height, but never so wide it can't fit a note.
    const scale = Math.max(0.6, Math.min(2.2, pxHeight / LOGICAL_HEIGHT, pxWidth / 360));
    const logicalWidth = pxWidth / scale;

    this.host.replaceChildren();
    const renderer = new Renderer(this.host as HTMLDivElement, Renderer.Backends.SVG);
    renderer.resize(pxWidth, LOGICAL_HEIGHT * scale);
    const ctx = renderer.getContext();
    ctx.scale(scale, scale);

    const staveWidth = Math.min(logicalWidth - LEFT - RIGHT_PAD, 520);
    const x = LEFT + (logicalWidth - LEFT - RIGHT_PAD - staveWidth) / 2;
    const trebleY = TOP_ROOM - STAVE_LINE_OFFSET;
    const bassY = TOP_ROOM + LINE_SPAN + STAFF_GAP - STAVE_LINE_OFFSET;

    const treble = new Stave(x, trebleY, staveWidth).addClef('treble').addKeySignature(this.view.tonic);
    const bass = new Stave(x, bassY, staveWidth).addClef('bass').addKeySignature(this.view.tonic);
    treble.setContext(ctx).draw();
    bass.setContext(ctx).draw();
    connect(ctx, treble, bass, 'brace');
    connect(ctx, treble, bass, 'singleLeft');
    connect(ctx, treble, bass, 'singleRight');

    this.drawNotes(ctx, treble, bass);
  }

  private drawNotes(ctx: RenderContext, treble: Stave, bass: Stave): void {
    const { pressed, sustained, lastPlayed, tonic } = this.view;
    const sounding = [...new Set([...pressed, ...sustained])].sort((a, b) => a - b);
    const ghost = sounding.length === 0;
    const notes = ghost ? lastPlayed : sounding;
    if (notes.length === 0) return;

    const colorFor = (midi: number) =>
      ghost ? COLOR_GHOST : pressed.includes(midi) ? COLOR_PRESSED : COLOR_SUSTAINED;

    // Notes from middle C up go on the treble staff, the rest on the bass staff.
    const parts: [Stave, string, number[]][] = [
      [treble, 'treble', notes.filter((m) => m >= MIDDLE_C)],
      [bass, 'bass', notes.filter((m) => m < MIDDLE_C)],
    ];

    const voices: Voice[] = [];
    const staves: Stave[] = [];
    const chords: [StaveNote, number[]][] = [];
    for (const [stave, clef, midis] of parts) {
      if (midis.length === 0) continue;
      const spelled = midis.map((m) => spellMidi(m, tonic));
      const chord = new StaveNote({ keys: spelled.map(vexKey), duration: 'w', clef });
      midis.forEach((m, i) => {
        const color = colorFor(m);
        chord.setKeyStyle(i, { fillStyle: color, strokeStyle: color });
      });
      if (ghost) chord.setLedgerLineStyle({ strokeStyle: COLOR_GHOST });
      const voice = new Voice({ numBeats: 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables([chord]);
      voices.push(voice);
      staves.push(stave);
      chords.push([chord, midis]);
    }

    // Adds sharps, flats and naturals where the key signature doesn't already cover them.
    Accidental.applyAccidentals(voices, tonic);
    for (const [chord, midis] of chords) {
      for (const mod of chord.getModifiers()) {
        const index = mod.getIndex();
        if (mod instanceof Accidental && index !== undefined) {
          const color = colorFor(midis[index]);
          mod.setStyle({ fillStyle: color, strokeStyle: color });
        }
      }
    }

    const formatter = new Formatter();
    voices.forEach((v) => formatter.joinVoices([v]));
    formatter.format(voices, NOTE_WIDTH);

    // Center the chord in the space after the clef and key signature.
    voices.forEach((voice, i) => {
      const stave = staves[i];
      const start = stave.getNoteStartX();
      const end = stave.getNoteEndX();
      const note = voice.getTickables()[0] as StaveNote;
      note.setXShift((end - start) / 2 - 30);
      voice.draw(ctx, stave);
    });
  }
}

function connect(ctx: RenderContext, top: Stave, bottom: Stave, type: StaveConnectorType): void {
  new StaveConnector(top, bottom).setType(type).setContext(ctx).draw();
}
