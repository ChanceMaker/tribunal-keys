import { LIBRARY, type LibrarySong } from './library';
import { WaitMode, type HandChoice, type NoteResult, type SongNote } from './practice';
import { ScoreView, type LoadedSong } from './score';

const STATE_KEY = 'tribunal-keys:song';
const FILE_KEY = 'tribunal-keys:song-file';

type SongRef = { kind: 'library'; id: string } | { kind: 'file' };

interface SavedState {
  hands: HandChoice;
  last: SongRef | null;
}

/** The song file you opened last, kept so it's still there next time. A compressed .mxl is stored as base64. */
interface SavedFile {
  name: string;
  mxl: boolean;
  data: string;
}

const FILE_OPTION = 'file';

/** Song mode: open a score, see the next notes on the keyboard, and the song waits until you play them. */
export class SongMode {
  private readonly score: ScoreView;
  private song: LoadedSong | null = null;
  private practice: WaitMode | null = null;
  private saved: SavedState;
  private loadToken = 0;
  private activated = false;

  private readonly picker: HTMLSelectElement;
  private readonly fileInput: HTMLInputElement;
  private readonly hands: HTMLSelectElement;
  private readonly progress: HTMLElement;
  private readonly message: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly onChange: () => void,
  ) {
    const $ = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
    this.picker = $('[data-pick]');
    this.fileInput = $('[data-file]');
    this.hands = $('[data-hands]');
    this.progress = $('[data-progress]');
    this.message = $('[data-message]');
    this.score = new ScoreView($('[data-score]'));
    this.saved = loadState();

    this.picker.add(new Option('Choose a song…', ''));
    const group = document.createElement('optgroup');
    group.label = 'Free songs';
    for (const song of LIBRARY) group.append(new Option(song.title, song.id));
    this.picker.append(group);
    this.picker.addEventListener('change', () => {
      const song = LIBRARY.find((s) => s.id === this.picker.value);
      if (song) void this.openLibrary(song);
    });

    $('[data-open]').addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      this.fileInput.value = ''; // so choosing the same file again still triggers a change
      if (file) void this.openFile(file);
    });

    this.hands.value = this.saved.hands;
    this.hands.addEventListener('change', () => {
      this.saved.hands = this.hands.value as HandChoice;
      saveState(this.saved);
      this.practice?.setHands(this.saved.hands);
      this.afterMove();
    });

    $('[data-restart]').addEventListener('click', () => this.act((p) => p.restart()));
    $('[data-back]').addEventListener('click', () => this.act((p) => p.back()));
    $('[data-skip]').addEventListener('click', () => this.act((p) => p.skip()));

    root.addEventListener('dragover', (e) => {
      e.preventDefault();
      root.classList.add('dragging');
    });
    root.addEventListener('dragleave', (e) => {
      if (e.target === root || !root.contains(e.relatedTarget as Node)) root.classList.remove('dragging');
    });
    root.addEventListener('drop', (e) => {
      e.preventDefault();
      root.classList.remove('dragging');
      const file = e.dataTransfer?.files[0];
      if (file) void this.openFile(file);
    });

    this.update();
  }

  /** Call when Song mode comes on screen. The first time, it reopens the song you had last. */
  activate(): void {
    if (this.activated) return;
    this.activated = true;
    const last = this.saved.last;
    if (last?.kind === 'library') {
      const song = LIBRARY.find((s) => s.id === last.id);
      if (song) void this.openLibrary(song);
    } else if (last?.kind === 'file') {
      const file = loadFile();
      if (file) void this.show(file.mxl ? base64ToBlob(file.data) : file.data, file.name, last);
    }
  }

  /** A key was struck on any input. */
  noteOn(midi: number): NoteResult {
    if (!this.practice) return 'ignored';
    const before = this.practice.position;
    const result = this.practice.noteOn(midi);
    if (this.practice.position !== before || result === 'wrong') this.afterMove();
    return result;
  }

  /** The keys to play next, for the on-screen keyboard. */
  targets(): SongNote[] {
    return this.practice?.remaining() ?? [];
  }

  private act(change: (practice: WaitMode) => void): void {
    if (!this.practice) return;
    change(this.practice);
    this.afterMove();
  }

  private afterMove(): void {
    if (this.practice) this.score.moveTo(this.practice.position);
    this.update();
    this.onChange();
  }

  private async openLibrary(song: LibrarySong): Promise<void> {
    const token = ++this.loadToken;
    this.setMessage(`Opening ${song.title}…`);
    try {
      const response = await fetch(`./songs/${song.file}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (token !== this.loadToken) return;
      await this.show(text, song.title, { kind: 'library', id: song.id }, token);
    } catch {
      if (token === this.loadToken) this.setMessage(`Couldn’t download ${song.title}. Check your internet connection and try again.`);
    }
  }

  private async openFile(file: File): Promise<void> {
    if (/\.midi?$/i.test(file.name)) {
      this.setMessage(
        'MIDI files can’t be shown as sheet music yet. Open the file in MuseScore and use File → Export → MusicXML, then open that here.',
      );
      return;
    }
    const name = file.name.replace(/\.(musicxml|xml|mxl)$/i, '');
    const mxl = /\.mxl$/i.test(file.name);
    const content = mxl ? file : await file.text();
    if (await this.show(content, name, { kind: 'file' })) {
      // Remember it for next time if it fits in the browser's storage; it still plays now if it doesn't.
      const data = mxl ? await blobToBase64(file) : (content as string);
      try {
        localStorage.setItem(FILE_KEY, JSON.stringify({ name, mxl, data } satisfies SavedFile));
      } catch {
        localStorage.removeItem(FILE_KEY);
      }
    }
  }

  /** Draws a song and starts practising it. Returns false if the file couldn't be read. */
  private async show(content: string | Blob, title: string, ref: SongRef, token = ++this.loadToken): Promise<boolean> {
    this.setMessage(`Opening ${title}…`);
    this.practice = null;
    this.update();
    this.onChange();
    let song: LoadedSong;
    try {
      song = await this.score.load(content, title);
    } catch {
      if (token !== this.loadToken) return false;
      this.song = null;
      this.setMessage(
        `Couldn’t read “${title}”. Song mode opens MusicXML files (.musicxml, .xml or .mxl). In MuseScore: File → Export → MusicXML.`,
      );
      this.update();
      this.onChange();
      return false;
    }
    if (token !== this.loadToken) return false;
    this.song = song;
    this.practice = new WaitMode(song.steps, this.saved.hands);
    this.score.moveTo(this.practice.position);
    this.setMessage('');
    this.selectInPicker(ref, song.title);
    this.saved.last = ref;
    saveState(this.saved);
    this.update();
    this.onChange();
    return true;
  }

  private selectInPicker(ref: SongRef, title: string): void {
    this.picker.querySelector(`option[value="${FILE_OPTION}"]`)?.remove();
    if (ref.kind === 'library') {
      this.picker.value = ref.id;
    } else {
      // Right after "Choose a song…", above the free songs.
      this.picker.options[0].after(new Option(`${title} (your file)`, FILE_OPTION));
      this.picker.value = FILE_OPTION;
    }
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = text === '';
  }

  private update(): void {
    const practice = this.practice;
    const song = this.song;
    this.root.classList.toggle('has-song', practice !== null);
    if (!practice || !song) {
      this.progress.textContent = '';
      if (!this.message.textContent) this.setMessage('Pick a free song above, or open a MusicXML file. You can also drop a file here.');
      return;
    }
    const wrong = `${practice.mistakes} wrong note${practice.mistakes === 1 ? '' : 's'}`;
    this.progress.classList.toggle('done', practice.finished);
    this.progress.textContent = practice.finished
      ? `Finished! ${practice.mistakes === 0 ? 'No wrong notes.' : `${wrong}.`} Press Restart to play it again.`
      : `Bar ${practice.bar} of ${song.lastBar} · ${wrong}`;
  }
}

function loadState(): SavedState {
  const fallback: SavedState = { hands: 'both', last: null };
  try {
    const saved = { ...fallback, ...JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') } as SavedState;
    if (!['both', 'right', 'left'].includes(saved.hands)) saved.hands = 'both';
    return saved;
  } catch {
    return fallback;
  }
}

function saveState(state: SavedState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

function loadFile(): SavedFile | null {
  try {
    const file = JSON.parse(localStorage.getItem(FILE_KEY) ?? 'null') as SavedFile | null;
    return file && typeof file.data === 'string' ? file : null;
  } catch {
    return null;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function base64ToBlob(data: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes]);
}
