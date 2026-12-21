import { MIDDLE_C, pretty, spellMidi } from '../music/spelling';

/** The SL88 and other full-size pianos: A0 (21) to C8 (108). */
export const LOWEST = 21;
export const HIGHEST = 108;

const WHITE_W = 24;
const WHITE_H = 150;
const BLACK_W = 14;
const BLACK_H = 95;
/** Space above the keys for note-name labels: one row for black keys, one for white keys. */
const LABEL_LANE = 44;
const SVG_NS = 'http://www.w3.org/2000/svg';

const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

export interface KeyboardOptions {
  /** Pointer/touch presses on the on-screen keys. */
  onPress(midi: number): void;
  onRelease(midi: number): void;
}

export interface KeyboardView {
  pressed: number[];
  sustained: number[];
  /** Major-key tonic used to spell note names. */
  tonic: string;
  /** Show a letter on every white key, not just on C. */
  showAllNames: boolean;
  /** Song mode: keys to play next, coloured by the hand that plays them. */
  targets?: { midi: number; hand: 'right' | 'left' }[];
  /** Song mode: keys just played that weren't in the song; they flash red. */
  wrong?: number[];
}

/** An 88-key piano drawn in SVG. Lights up held and sustained keys and labels them by name. */
export class Keyboard {
  readonly element: SVGSVGElement;
  private keys = new Map<number, SVGRectElement>();
  private keyCenters = new Map<number, number>();
  private labels: SVGGElement;
  private whiteLetters: SVGGElement;
  private cMarkers: SVGGElement;
  /** The C-octave label and middle-C dot drawn on each C key, so they can turn white when it lights up. */
  private cMarkerParts = new Map<number, SVGElement[]>();
  private pointers = new Map<number, number>();

  constructor(private readonly options: KeyboardOptions) {
    const whites = countWhites(LOWEST, HIGHEST);
    const width = whites * WHITE_W;
    const height = LABEL_LANE + WHITE_H;

    this.element = svg('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'keyboard',
      role: 'img',
      'aria-label': '88-key piano keyboard',
    }) as SVGSVGElement;

    const whiteLayer = svg('g');
    const blackLayer = svg('g');
    this.whiteLetters = svg('g', { class: 'white-letters' }) as SVGGElement;
    this.labels = svg('g', { class: 'key-labels' }) as SVGGElement;
    this.cMarkers = svg('g', { class: 'c-markers' }) as SVGGElement;

    let whiteIndex = 0;
    for (let midi = LOWEST; midi <= HIGHEST; midi++) {
      let rect: SVGRectElement;
      if (isBlack(midi)) {
        const x = whiteIndex * WHITE_W - BLACK_W / 2;
        rect = svg('rect', { x, y: LABEL_LANE, width: BLACK_W, height: BLACK_H, rx: 2, class: 'key black' }) as SVGRectElement;
        blackLayer.append(rect);
        this.keyCenters.set(midi, x + BLACK_W / 2);
      } else {
        const x = whiteIndex * WHITE_W;
        rect = svg('rect', { x, y: LABEL_LANE, width: WHITE_W, height: WHITE_H, rx: 3, class: 'key white' }) as SVGRectElement;
        whiteLayer.append(rect);
        this.keyCenters.set(midi, x + WHITE_W / 2);
        whiteIndex++;
        if (midi % 12 === 0) this.drawCMarker(midi);
      }
      rect.dataset.midi = String(midi);
      this.keys.set(midi, rect);
    }

    this.element.append(whiteLayer, this.cMarkers, this.whiteLetters, blackLayer, this.labels);
    this.attachPointerHandlers();
  }

  update(view: KeyboardView): void {
    const pressed = new Set(view.pressed);
    const sustained = new Set(view.sustained);
    const wrong = new Set(view.wrong ?? []);
    const targets = new Map((view.targets ?? []).map((t) => [t.midi, t.hand]));
    const isLit = (midi: number) => pressed.has(midi) || sustained.has(midi) || targets.has(midi) || wrong.has(midi);
    for (const [midi, rect] of this.keys) {
      const hand = targets.get(midi);
      rect.classList.toggle('pressed', pressed.has(midi));
      rect.classList.toggle('sustained', !pressed.has(midi) && sustained.has(midi));
      rect.classList.toggle('target-right', hand === 'right' && !pressed.has(midi));
      rect.classList.toggle('target-left', hand === 'left' && !pressed.has(midi));
      rect.classList.toggle('wrong', wrong.has(midi));
    }
    for (const [midi, parts] of this.cMarkerParts) {
      for (const part of parts) part.classList.toggle('on-lit-key', isLit(midi));
    }

    this.labels.replaceChildren();
    const labelled = new Map<number, string>();
    for (const midi of targets.keys()) labelled.set(midi, `target-${targets.get(midi)}`);
    for (const midi of sustained) labelled.set(midi, 'sustained');
    for (const midi of pressed) labelled.set(midi, '');
    for (const [midi, kind] of labelled) {
      const x = this.keyCenters.get(midi);
      if (x === undefined) continue;
      // Black-key labels sit on the upper row so neighbouring white and black labels don't collide.
      const y = isBlack(midi) ? 16 : 36;
      const label = svg('text', { x, y, class: `key-label ${kind}`.trim(), 'text-anchor': 'middle' });
      label.textContent = pretty(spellMidi(midi, view.tonic).pc);
      this.labels.append(label);
    }

    this.whiteLetters.replaceChildren();
    if (view.showAllNames) {
      for (let midi = LOWEST; midi <= HIGHEST; midi++) {
        if (isBlack(midi) || midi % 12 === 0) continue; // C keys already carry their octave label
        const text = svg('text', {
          x: this.keyCenters.get(midi)!,
          y: LABEL_LANE + WHITE_H - 10,
          class: `white-letter${isLit(midi) ? ' on-lit-key' : ''}`,
          'text-anchor': 'middle',
        });
        text.textContent = spellMidi(midi, 'C').pc;
        this.whiteLetters.append(text);
      }
    }
  }

  /** Every C gets its octave name (C1...C8); middle C is highlighted so it's easy to find. */
  private drawCMarker(midi: number): void {
    const x = this.keyCenters.get(midi)!;
    const isMiddle = midi === MIDDLE_C;
    const text = svg('text', {
      x,
      y: LABEL_LANE + WHITE_H - 10,
      class: `c-label${isMiddle ? ' middle' : ''}`,
      'text-anchor': 'middle',
    });
    text.textContent = `C${midi / 12 - 1}`;
    const parts: SVGElement[] = [text];
    if (isMiddle) parts.push(svg('circle', { cx: x, cy: LABEL_LANE + WHITE_H - 30, r: 4, class: 'middle-c-dot' }));
    this.cMarkers.append(...parts);
    this.cMarkerParts.set(midi, parts);
  }

  private attachPointerHandlers(): void {
    const release = (e: PointerEvent) => {
      const midi = this.pointers.get(e.pointerId);
      if (midi === undefined) return;
      this.pointers.delete(e.pointerId);
      this.options.onRelease(midi);
    };
    this.element.addEventListener('pointerdown', (e) => {
      const target = e.target as Element;
      const midi = Number((target as SVGElement).dataset?.midi);
      if (!Number.isFinite(midi)) return;
      e.preventDefault();
      release(e); // in case this pointer somehow still holds a key
      this.pointers.set(e.pointerId, midi);
      this.options.onPress(midi);
    });
    this.element.addEventListener('pointerup', release);
    this.element.addEventListener('pointercancel', release);
    this.element.addEventListener('pointerleave', release);
  }

  /** Release every key held with the mouse or touch, e.g. when the window loses focus. */
  releaseAll(): void {
    for (const midi of this.pointers.values()) this.options.onRelease(midi);
    this.pointers.clear();
  }
}

function countWhites(from: number, to: number): number {
  let n = 0;
  for (let m = from; m <= to; m++) if (!isBlack(m)) n++;
  return n;
}

function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
