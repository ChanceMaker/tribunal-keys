import { ACTIVE_SENSING, CLOCK, describeMidi, hex } from '../midi/describe';

const MAX_ROWS = 60;

interface Row {
  time: string;
  device: string;
  text: string;
  bytes: string;
}

/**
 * Lists every raw message the browser receives, from every device, before the app interprets it.
 * The quickest way to tell "the device isn't sending" apart from "the app isn't understanding".
 */
export class MidiMonitor {
  private rows: Row[] = [];
  /** Per-device counts of clock / active-sensing messages, which arrive too often to list. */
  private realtime = new Map<string, { clock: number; sensing: number }>();
  private list: HTMLOListElement;
  private summary: HTMLElement;
  private queued = false;
  private visible = false;

  constructor(private readonly root: HTMLElement) {
    this.list = root.querySelector('ol')!;
    this.summary = root.querySelector('[data-realtime]')!;
    root.querySelector('[data-clear]')!.addEventListener('click', () => {
      this.rows = [];
      this.realtime.clear();
      this.render();
    });
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.root.hidden = !on;
    if (on) this.render();
  }

  record(device: string, data: ArrayLike<number>): void {
    const status = data[0];
    if (status === CLOCK || status === ACTIVE_SENSING) {
      const counts = this.realtime.get(device) ?? { clock: 0, sensing: 0 };
      if (status === CLOCK) counts.clock++;
      else counts.sensing++;
      this.realtime.set(device, counts);
    } else {
      const now = new Date();
      this.rows.unshift({
        time: `${now.toLocaleTimeString([], { hour12: false })}.${String(now.getMilliseconds()).padStart(3, '0')}`,
        device,
        text: describeMidi(data),
        bytes: Array.from(data, hex).join(' '),
      });
      if (this.rows.length > MAX_ROWS) this.rows.length = MAX_ROWS;
    }
    this.scheduleRender();
  }

  private scheduleRender(): void {
    if (!this.visible || this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.render();
    });
  }

  private render(): void {
    if (this.rows.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = 'Nothing received yet. Press a key or move a knob on your MIDI device.';
      this.list.replaceChildren(empty);
    } else {
      this.list.replaceChildren(
        ...this.rows.map((row) => {
          const li = document.createElement('li');
          li.innerHTML = '<span class="t"></span><span class="d"></span><span class="m"></span><span class="b"></span>';
          const [t, d, m, b] = li.children;
          t.textContent = row.time;
          d.textContent = row.device;
          m.textContent = row.text;
          b.textContent = row.bytes;
          return li;
        }),
      );
    }
    this.summary.textContent = [...this.realtime]
      .map(([device, c]) => `${device}: ${c.clock} clock, ${c.sensing} active-sensing messages`)
      .join(' · ');
  }
}
