import type { CursorType, Instrument, OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import type { Hand, SongNote, SongStep } from './practice';

export interface LoadedSong {
  title: string;
  steps: SongStep[];
  /** Number of the last bar, for "bar 3 of 16". */
  lastBar: number;
}

/**
 * Sheet music for Song mode, drawn by OpenSheetMusicDisplay, with a cursor on the step being played.
 * The library is loaded the first time a song is opened, so Live view doesn't download it.
 */
export class ScoreView {
  private osmd: OpenSheetMusicDisplay | null = null;
  private loaded = false;
  /** How many steps the cursor has moved from the start. */
  private at = 0;
  /** Where the cursor should be: a step index, or the step count when the song is finished. */
  private wanted = 0;
  private renderedWidth = 0;
  private resizeTimer = 0;

  constructor(private readonly container: HTMLElement) {
    new ResizeObserver(() => this.onResize()).observe(container);
  }

  /**
   * Reads and draws a MusicXML file (text, or a compressed .mxl as a Blob) and lists its steps, drawn
   * moved up or down by `transpose` half steps. The steps keep the pitches as written.
   * Call it while the score is on screen: the cursor only exists once the score has been drawn.
   */
  async load(content: string | Blob, fallbackTitle: string, transpose = 0): Promise<LoadedSong> {
    const osmd = await this.instance();
    this.loaded = false;
    this.wanted = 0;
    await osmd.load(content, fallbackTitle);
    await this.applyTranspose(osmd, transpose);
    this.loaded = true;
    this.render();
    const steps = this.readSteps(osmd);
    const measures = osmd.Sheet.SourceMeasures;
    return {
      title: osmd.Sheet.TitleString?.trim() || fallbackTitle,
      steps,
      lastBar: measures[measures.length - 1]?.MeasureNumber ?? measures.length,
    };
  }

  /** Draws the score moved up or down by some half steps, key signature included. */
  async setTranspose(semitones: number): Promise<void> {
    const osmd = this.osmd;
    if (!osmd || !this.loaded) return;
    const sheet = osmd.Sheet;
    await this.applyTranspose(osmd, semitones);
    if (osmd.Sheet === sheet) this.render(); // unless another song was opened meanwhile
  }

  private async applyTranspose(osmd: OpenSheetMusicDisplay, semitones: number): Promise<void> {
    const sheet = osmd.Sheet;
    if (semitones !== 0 && !osmd.TransposeCalculator) {
      const { TransposeCalculator } = await import('opensheetmusicdisplay');
      osmd.TransposeCalculator = new TransposeCalculator();
    }
    sheet.Transpose = semitones; // applied by the next render()
  }

  /** Takes the score off the page. */
  clear(): void {
    this.loaded = false;
    this.wanted = 0;
    this.at = 0;
    this.osmd?.clear();
  }

  /** Puts the cursor on a step: 0 is the start, the step count means the song is finished. */
  moveTo(index: number): void {
    this.wanted = index;
    const cursor = this.osmd?.cursor;
    if (!cursor || !this.loaded) return;
    if (index < this.at) {
      cursor.hide();
      cursor.reset();
      this.at = 0;
    }
    // Hidden, the cursor doesn't redraw or scroll on each step it passes; it scrolls once when shown.
    if (index - this.at > 1) cursor.hide();
    while (this.at < index && !cursor.Iterator.EndReached) {
      cursor.next();
      this.at++;
    }
    if (cursor.Iterator.EndReached) cursor.hide();
    else if (cursor.Hidden) cursor.show();
  }

  private async instance(): Promise<OpenSheetMusicDisplay> {
    if (!this.osmd) {
      const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay');
      this.osmd = new OpenSheetMusicDisplay(this.container, {
        backend: 'svg',
        autoResize: false, // redrawn from onResize, and only while the score is visible
        drawTitle: true,
        drawSubtitle: true,
        drawComposer: true,
        drawLyricist: false,
        drawCredits: false,
        drawPartNames: false,
        drawPartAbbreviations: false,
        // Bar numbers only where a line starts, as printed music does; every other bar they get mixed up with fingerings.
        drawMeasureNumbersOnlyAtSystemStart: true,
        followCursor: true,
        cursorsOptions: [{ type: 0 as CursorType, color: '#2f8cff', alpha: 0.35, follow: true }],
      });
    }
    return this.osmd;
  }

  private render(): void {
    const osmd = this.osmd;
    if (!osmd || !this.loaded || this.container.clientWidth === 0) return;
    osmd.render();
    this.renderedWidth = this.container.clientWidth;
    // A new drawing has a new cursor: put it back where the player is.
    osmd.cursor.hide();
    osmd.cursor.reset();
    this.at = 0;
    this.moveTo(this.wanted);
  }

  private onResize(): void {
    const width = this.container.clientWidth;
    // Width 0 means Song mode is hidden; it's redrawn when it's shown again at a new width.
    if (!this.loaded || width === 0 || Math.abs(width - this.renderedWidth) < 8) return;
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => this.render(), 150);
  }

  /** Walks the cursor through the whole song and records which keys each step needs, and when. */
  private readSteps(osmd: OpenSheetMusicDisplay): SongStep[] {
    const cursor = osmd.cursor;
    const staves = pianoStaves(osmd.Sheet.Instruments);
    const steps: SongStep[] = [];
    // The cursor follows repeat signs; "enrolled" time counts on through them (in whole notes).
    let time = 0;
    let lastBeat = 0;
    let lastBpm = DEFAULT_BPM;
    cursor.hide();
    cursor.reset();
    while (!cursor.Iterator.EndReached) {
      const iterator = cursor.Iterator;
      const beat = iterator.CurrentEnrolledTimestamp.RealValue;
      const bpm = iterator.CurrentBpm > 0 ? iterator.CurrentBpm : DEFAULT_BPM;
      time += Math.max(0, beat - lastBeat) * secondsPerWhole(lastBpm);
      lastBeat = beat;
      lastBpm = bpm;
      const notes: SongNote[] = [];
      for (const entry of iterator.CurrentVoiceEntries ?? []) {
        if (entry.IsGrace) continue; // ornaments: too quick to wait on
        const staffIndex = staves.indexOf(entry.ParentSourceStaffEntry.ParentStaff);
        if (staffIndex < 0) continue; // another instrument, e.g. the voice in a song
        // Piano music puts the right hand on the upper staff and the left hand on the lower one.
        const hand: Hand = staffIndex === 0 ? 'right' : 'left';
        for (const note of entry.Notes) {
          if (note.isRest() || note.IsCueNote || !note.PrintObject) continue;
          if (note.NoteTie && note.NoteTie.StartNote !== note) continue; // tied over: keep holding, don't strike again
          const length = (note.NoteTie?.Duration ?? note.Length).RealValue;
          // Note.Pitch is as written; note.halfTone is changed to the transposed pitch once a transposed score is drawn.
          const halfTone = note.Pitch?.getHalfTone() ?? note.halfTone;
          notes.push({ midi: midiOf(halfTone), hand, seconds: length * secondsPerWhole(bpm) });
        }
      }
      steps.push({ notes, bar: iterator.CurrentMeasure?.MeasureNumber ?? 0, time });
      cursor.next();
    }
    cursor.reset();
    this.at = 0;
    this.wanted = 0;
    return steps;
  }
}

/** The tempo of a score without a tempo mark, as OpenSheetMusicDisplay assumes too. */
const DEFAULT_BPM = 100;

/** Tempos count quarter notes per minute; OpenSheetMusicDisplay times things in whole notes. */
function secondsPerWhole(bpm: number): number {
  return (4 * 60) / bpm;
}

/** OpenSheetMusicDisplay counts half steps from C one octave below MIDI's; middle C (MIDI 60) is 48. */
export function midiOf(halfTone: number): number {
  return halfTone + 12;
}

type Staff = Instrument['Staves'][number];

/**
 * The piano's staves, top (right hand) first. Usually one part with two staves, but some files split the
 * piano into two parts, "Piano (right)" and "Piano (left)". With other instruments too (say a singer),
 * only the piano is practised.
 */
function pianoStaves(instruments: Instrument[]): Staff[] {
  const pianos = instruments.filter((i) => /piano|keyboard|klavier|pianoforte/i.test(i.Name ?? ''));
  const grand = pianos.find((i) => i.Staves.length >= 2) ?? instruments.find((i) => i.Staves.length === 2);
  if (grand) return grand.Staves;
  if (pianos.length > 0) return pianos.flatMap((i) => i.Staves);
  return instruments[0]?.Staves ?? [];
}
