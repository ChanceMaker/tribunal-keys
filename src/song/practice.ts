/**
 * Wait mode: the song stops on each step until you've played its notes, then moves on.
 * Plain logic with no screen code, so it can be tested on its own.
 */

export type Hand = 'right' | 'left';
export type HandChoice = 'both' | Hand;

export interface SongNote {
  midi: number;
  hand: Hand;
  /** How long it sounds, in seconds at the score's tempo (a tied note counts with what it's tied to). */
  seconds: number;
}

/** Everything that starts at one moment in the score: a note, a chord, or both hands together. */
export interface SongStep {
  notes: SongNote[];
  /** The bar (measure) number as printed in the score. */
  bar: number;
  /** When it starts, in seconds from the beginning at the score's tempo. */
  time: number;
}

export type NoteResult = 'correct' | 'wrong' | 'ignored';

export class WaitMode {
  private index = 0;
  /** Keys of the current step already struck. */
  private struck = new Set<number>();
  /** Wrong notes since the last restart. */
  mistakes = 0;

  constructor(
    private readonly steps: SongStep[],
    private hands: HandChoice = 'both',
  ) {
    this.skipEmpty();
  }

  /** Index of the step being waited on; equals the step count once the song is finished. */
  get position(): number {
    return this.index;
  }

  get finished(): boolean {
    return this.index >= this.steps.length;
  }

  /** The bar of the current step (the last bar once finished). */
  get bar(): number {
    return this.steps[Math.min(this.index, this.steps.length - 1)]?.bar ?? 0;
  }

  /** Notes of the current step still to be played by the hand(s) being practised. */
  remaining(): SongNote[] {
    if (this.finished) return [];
    return this.required(this.index).filter((n) => !this.struck.has(n.midi));
  }

  setHands(hands: HandChoice): void {
    this.hands = hands;
    this.struck.clear();
    this.skipEmpty();
  }

  restart(): void {
    this.goTo(0);
    this.mistakes = 0;
  }

  /** Back to the previous step that has something to play. */
  back(): void {
    let i = this.index - 1;
    while (i > 0 && this.required(i).length === 0) i--;
    this.goTo(Math.max(0, i));
  }

  /** Move on without playing the current step. */
  skip(): void {
    if (!this.finished) this.goTo(this.index + 1);
  }

  /** Carry on from a step (or the next one with something to play), e.g. where playback stopped. */
  moveTo(index: number): void {
    this.goTo(index);
  }

  /** A key was struck. Correct notes count towards the step; the step completes once all are struck. */
  noteOn(midi: number): NoteResult {
    if (this.finished) return 'ignored';
    const required = this.required(this.index);
    if (!required.some((n) => n.midi === midi)) {
      // Playing the other hand's part along with it isn't a mistake.
      if (this.steps[this.index].notes.some((n) => n.midi === midi)) return 'ignored';
      this.mistakes++;
      return 'wrong';
    }
    this.struck.add(midi);
    if (required.every((n) => this.struck.has(n.midi))) this.goTo(this.index + 1);
    return 'correct';
  }

  private goTo(index: number): void {
    this.index = Math.min(Math.max(index, 0), this.steps.length);
    this.struck.clear();
    this.skipEmpty();
  }

  private required(i: number): SongNote[] {
    const notes = this.steps[i]?.notes ?? [];
    const wanted = this.hands === 'both' ? notes : notes.filter((n) => n.hand === this.hands);
    // Two voices can share a pitch; that's still one key to press.
    const seen = new Set<number>();
    return wanted.filter((n) => !seen.has(n.midi) && seen.add(n.midi));
  }

  /** Steps with nothing to play (rests, held notes, the other hand's part) pass by on their own. */
  private skipEmpty(): void {
    while (this.index < this.steps.length && this.required(this.index).length === 0) this.index++;
  }
}
