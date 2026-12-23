import { LIBRARY, type LibrarySong } from './library';
import {
  canPickFolder,
  folderAccess,
  isSongFile,
  needsConverting,
  pickFolder,
  savedFolder,
  savedSongs,
  scanFolder,
  songContent,
  songTitle,
  type FolderScan,
  type SavedSong,
} from './my-songs';
import { distinct, Player, type NoteOutput } from './player';
import { transposeSteps, WaitMode, type HandChoice, type NoteResult, type SongNote, type SongStep } from './practice';
import { ScoreView, type LoadedSong } from './score';

const STATE_KEY = 'tribunal-keys:song';
/** Where earlier versions kept the one file you'd opened. It's moved to "Added songs" the first time this runs. */
const OLD_FILE_KEY = 'tribunal-keys:song-file';

/** A song in the Song menu: a free one, one in your song folder, or one added to this browser. */
type SongRef = { kind: 'library'; id: string } | { kind: 'folder'; path: string } | { kind: 'saved'; name: string };

interface SavedState {
  hands: HandChoice;
  /** The song you had open. `{ kind: 'file' }` comes from earlier versions. */
  last: SongRef | { kind: 'file' } | null;
  /** Playback speed: 1 is the score's tempo. */
  speed: number;
  /** What Play plays on: the built-in sound or a MIDI output (by id, with its name for when it's unplugged). */
  output: { id: string; name: string };
  /** Half steps each song is moved up or down, by song (see refValue); songs not listed are as written. */
  transpose: Record<string, number>;
}

export const BUILT_IN_SOUND = 'built-in';
const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25];
/** Transpose goes up to an octave either way. */
const MAX_TRANSPOSE = 12;

/** Where songs can be played. */
export interface SongSound {
  /** Gets an output ready: BUILT_IN_SOUND or a MIDI output's id. Call it from a click. Null if it can't play. */
  open(id: string): Promise<NoteOutput | null>;
}

type Folder =
  | { status: 'none' }
  /** Chosen on an earlier visit: the browser wants your OK before the app reads it again. */
  | { status: 'locked'; handle: FileSystemDirectoryHandle }
  | { status: 'open'; handle: FileSystemDirectoryHandle; scan: FolderScan };

/** Song mode: open a score, see the next notes on the keyboard, and the song waits until you play them. */
export class SongMode {
  private readonly score: ScoreView;
  private song: LoadedSong | null = null;
  /** The song's steps as practised and played: transposed when the song is. */
  private steps: SongStep[] = [];
  /** Half steps the open song is moved up or down. */
  private transpose = 0;
  private practice: WaitMode | null = null;
  private player: Player | null = null;
  /** While playing: the step being played. */
  private playingStep = -1;
  /** Where Play was pressed; the cursor goes back there when the song has played to the end. */
  private playFrom = 0;
  private outputs: { id: string; name: string }[] = [];
  /** The song picked last, even if it couldn't be read (so a broken added file can still be removed). */
  private current: SongRef | null = null;
  private saved: SavedState;
  private folder: Folder = { status: 'none' };
  private savedNames: string[] = [];
  private readonly ready: Promise<void>;
  private loadToken = 0;
  private folderToken = 0;
  private lastFolderRead = 0;
  private activated = false;

  private readonly picker: HTMLSelectElement;
  private readonly fileInput: HTMLInputElement;
  private readonly folderButton: HTMLButtonElement;
  private readonly removeButton: HTMLButtonElement;
  private readonly hands: HTMLSelectElement;
  private readonly transposePicker: HTMLSelectElement;
  private readonly playButton: HTMLButtonElement;
  private readonly speed: HTMLSelectElement;
  private readonly outputPicker: HTMLSelectElement;
  private readonly progress: HTMLElement;
  private readonly message: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly noticeText: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly onChange: () => void,
    private readonly sound: SongSound,
  ) {
    const $ = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
    this.picker = $('[data-pick]');
    this.fileInput = $('[data-file]');
    this.folderButton = $('[data-folder]');
    this.removeButton = $('[data-remove]');
    this.hands = $('[data-hands]');
    this.transposePicker = $('[data-transpose]');
    this.playButton = $('[data-play]');
    this.speed = $('[data-speed]');
    this.outputPicker = $('[data-output]');
    this.progress = $('[data-progress]');
    this.message = $('[data-message]');
    this.notice = $('[data-notice]');
    this.noticeText = $('[data-notice-text]');
    this.score = new ScoreView($('[data-score]'));
    this.saved = loadState();

    this.picker.addEventListener('change', () => {
      const ref = parseRef(this.picker.value);
      if (ref) void this.openRef(ref);
    });

    this.folderButton.hidden = !canPickFolder();
    this.folderButton.addEventListener('click', () => void this.chooseFolder());
    $('[data-add]').addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', () => {
      const files = [...(this.fileInput.files ?? [])];
      this.fileInput.value = ''; // so choosing the same file again still triggers a change
      if (files.length > 0) void this.addFiles(files);
    });
    this.removeButton.addEventListener('click', () => void this.removeCurrent());
    $('[data-notice-close]').addEventListener('click', () => this.notify(''));

    this.hands.value = this.saved.hands;
    this.hands.addEventListener('change', () => {
      this.stopPlaying();
      this.saved.hands = this.hands.value as HandChoice;
      saveState(this.saved);
      this.practice?.setHands(this.saved.hands);
      this.afterMove();
    });

    for (let n = -MAX_TRANSPOSE; n <= MAX_TRANSPOSE; n++) this.transposePicker.add(new Option(transposeLabel(n), String(n)));
    this.transposePicker.value = '0';
    this.transposePicker.addEventListener('change', () => void this.changeTranspose(Number(this.transposePicker.value)));

    this.playButton.addEventListener('click', () => void this.togglePlay());
    for (const speed of SPEEDS) this.speed.add(new Option(`${Math.round(speed * 100)}%`, String(speed)));
    this.speed.value = String(this.saved.speed);
    this.speed.addEventListener('change', () => {
      this.saved.speed = Number(this.speed.value);
      saveState(this.saved);
      this.player?.setSpeed(this.saved.speed);
    });
    this.setOutputs([]);
    this.outputPicker.addEventListener('change', () => {
      this.stopPlaying();
      const id = this.outputPicker.value;
      this.saved.output = { id, name: this.outputs.find((o) => o.id === id)?.name ?? '' };
      saveState(this.saved);
    });
    // Timers barely run in a hidden tab, so playing would stumble: stop instead.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.stopPlaying();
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
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length > 0) void this.addFiles(files);
    });

    // Songs you put in the folder show up when you come back to the app (from File Explorer, say).
    const refresh = () => this.refreshFolder();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    this.renderPicker();
    this.update();
    this.ready = this.loadMySongs();
  }

  /** Call when Song mode comes on screen. The first time, it reopens the song you had last. */
  activate(): void {
    if (this.activated) return;
    this.activated = true;
    void this.ready.then(() => {
      const last = this.saved.last;
      if (last && last.kind !== 'file' && !this.current) void this.openRef(last);
    });
  }

  /** Call when Song mode goes off screen. */
  deactivate(): void {
    this.stopPlaying();
  }

  /** The MIDI outputs Play can use, e.g. a synth. Called whenever devices are plugged in or out. */
  setOutputs(outputs: { id: string; name: string }[]): void {
    this.outputs = outputs;
    const picker = this.outputPicker;
    picker.replaceChildren(new Option('Built-in sound', BUILT_IN_SOUND));
    for (const output of outputs) picker.add(new Option(output.name, output.id));
    const saved = this.saved.output;
    if (saved.id !== BUILT_IN_SOUND && !outputs.some((o) => o.id === saved.id)) {
      // Keep a saved synth selected while it's unplugged.
      picker.add(new Option(`${saved.name || 'Saved device'} (not connected)`, saved.id));
    }
    picker.value = saved.id;
  }

  /** A key was struck on any input. */
  noteOn(midi: number): NoteResult {
    if (!this.practice || this.player?.playing) return 'ignored';
    const before = this.practice.position;
    const result = this.practice.noteOn(midi);
    if (this.practice.position !== before || result === 'wrong') this.afterMove();
    return result;
  }

  /** The keys to play next, for the on-screen keyboard; while playing, the keys being played. */
  targets(): SongNote[] {
    if (this.player?.playing && this.playingStep >= 0) return distinct(this.steps[this.playingStep]?.notes ?? []);
    return this.practice?.remaining() ?? [];
  }

  private act(change: (practice: WaitMode) => void): void {
    if (!this.practice) return;
    this.stopPlaying();
    change(this.practice);
    this.afterMove();
  }

  /** Moves the whole song up or down by some half steps: the score, the keys to play and playback. */
  private async changeTranspose(semitones: number): Promise<void> {
    const song = this.song;
    const ref = this.current;
    if (!song || !ref || !this.practice) return;
    this.stopPlaying();
    const { position, mistakes } = this.practice;
    this.transpose = semitones;
    const key = refValue(ref);
    if (semitones === 0) delete this.saved.transpose[key];
    else this.saved.transpose[key] = semitones;
    saveState(this.saved);
    this.useSteps(transposeSteps(song.steps, semitones), position, mistakes);
    this.update();
    this.onChange();
    await this.score.setTranspose(semitones);
  }

  /** Starts practising and playing a set of steps, carrying on from a position. */
  private useSteps(steps: SongStep[], position = 0, mistakes = 0): WaitMode {
    const practice = new WaitMode(steps, this.saved.hands);
    practice.mistakes = mistakes;
    if (position > 0) practice.moveTo(position);
    this.steps = steps;
    this.practice = practice;
    this.player = new Player(steps, { onStep: (i) => this.onPlayStep(i), onEnd: () => this.onPlayEnd() });
    return practice;
  }

  // ---------- Playing the song ----------

  private async togglePlay(): Promise<void> {
    if (this.player?.playing) {
      this.stopPlaying();
      return;
    }
    const player = this.player;
    if (!player || !this.practice) return;
    const id = this.outputPicker.value || BUILT_IN_SOUND;
    const output = await this.sound.open(id);
    if (player !== this.player || !this.practice) return; // another song was opened meanwhile
    if (!output) {
      this.notify(
        id === BUILT_IN_SOUND
          ? 'The browser didn’t let the app make a sound. Click the page, then press Play again.'
          : 'That MIDI device isn’t connected. Plug it in or pick another under “Play on”.',
      );
      return;
    }
    this.playFrom = this.practice.finished ? 0 : this.practice.position;
    this.playingStep = this.playFrom;
    player.play(this.playFrom, this.saved.speed, output);
    this.update();
    this.onChange();
  }

  /** Stops playing; practice carries on from where it stopped. */
  private stopPlaying(): void {
    if (!this.player?.playing) return;
    this.player.stop();
    const at = this.playingStep;
    this.playingStep = -1;
    if (at >= 0) this.practice?.moveTo(at);
    this.afterMove();
  }

  private onPlayStep(index: number): void {
    this.playingStep = index;
    this.score.moveTo(index);
    this.update();
    this.onChange();
  }

  private onPlayEnd(): void {
    this.playingStep = -1;
    this.practice?.moveTo(this.playFrom);
    this.afterMove();
  }

  private afterMove(): void {
    if (this.practice) this.score.moveTo(this.practice.position);
    this.update();
    this.onChange();
  }

  // ---------- Your songs ----------

  /** Reads the song folder and added songs kept from earlier visits. */
  private async loadMySongs(): Promise<void> {
    await this.moveOldFile();
    try {
      this.savedNames = await savedSongs.names();
    } catch {
      // The browser's storage is turned off (some private windows): added songs play but aren't kept.
    }
    if (canPickFolder()) {
      try {
        const handle = await savedFolder.get();
        if (handle) {
          this.folder = { status: 'locked', handle };
          if ((await folderAccess(handle, false)) === 'granted') await this.readFolder(handle, 'quiet');
        }
      } catch {
        // No folder then; you can choose it again.
      }
    }
    this.renderPicker();
  }

  /** The "Song folder…" button: choose a folder, or let the app read the one you chose before. */
  private async chooseFolder(): Promise<void> {
    if (this.folder.status === 'locked') return this.reconnect(this.folder.handle);
    let handle: FileSystemDirectoryHandle | null;
    try {
      handle = await pickFolder();
    } catch {
      this.notify('Couldn’t open that folder. Try another one, for example a new folder inside Documents.');
      return;
    }
    if (!handle) return;
    try {
      await savedFolder.set(handle);
    } catch {
      // It works now; next time you'll have to choose it again.
    }
    await this.readFolder(handle, 'all');
  }

  private async reconnect(handle: FileSystemDirectoryHandle): Promise<void> {
    let access: PermissionState;
    try {
      access = await folderAccess(handle, true);
    } catch {
      access = 'denied';
    }
    if (access !== 'granted') {
      this.notify(
        `Tribunal Keys can only list your songs once you let it see “${handle.name}”. Press “Reconnect folder” and choose Allow.`,
      );
      return;
    }
    if (!(await this.readFolder(handle, 'all'))) return;
    const last = this.saved.last;
    if (!this.practice && last?.kind === 'folder') void this.openFolderSong(last.path);
  }

  /** Reads the folder again when you come back to the app. */
  private refreshFolder(): void {
    if (this.folder.status !== 'open' || document.visibilityState !== 'visible') return;
    // Coming back fires both "focus" and "visibilitychange": read once.
    if (performance.now() - this.lastFolderRead < 1000) return;
    void this.readFolder(this.folder.handle, 'new');
  }

  /**
   * Lists the songs in the folder. `report`: 'all' says what was found, 'new' names songs that weren't
   * there last time, 'quiet' says nothing. False if the folder couldn't be read.
   */
  private async readFolder(handle: FileSystemDirectoryHandle, report: 'all' | 'new' | 'quiet'): Promise<boolean> {
    const token = ++this.folderToken;
    this.lastFolderRead = performance.now();
    const before = this.folder.status === 'open' ? new Set(this.folder.scan.songs.map((s) => s.path)) : null;
    let scan: FolderScan;
    try {
      scan = await scanFolder(handle);
    } catch (error) {
      if (token !== this.folderToken) return false;
      if ((error as DOMException).name === 'NotFoundError') {
        this.folder = { status: 'none' };
        void savedFolder.clear().catch(() => undefined);
        this.notify(`Your song folder “${handle.name}” isn’t there any more. Press “Song folder…” to choose it again.`);
      } else {
        this.folder = { status: 'locked', handle };
      }
      this.renderPicker();
      return false;
    }
    if (token !== this.folderToken) return false;
    this.folder = { status: 'open', handle, scan };
    this.renderPicker();
    if (report === 'all') {
      this.notify(folderReport(handle.name, scan));
    } else if (report === 'new' && before) {
      const added = scan.songs.filter((s) => !before.has(s.path)).map((s) => `“${s.title}”`);
      if (added.length > 0) this.notify(`New in your song folder: ${shortList(added)}.`);
    }
    return true;
  }

  /** Files you add or drop are kept in this browser, under "Added songs". */
  private async addFiles(files: File[]): Promise<void> {
    const songs = files.filter((f) => isSongFile(f.name));
    const toConvert = files.filter((f) => needsConverting(f.name)).map((f) => f.name);
    const notes: string[] = [];
    if (toConvert.length > 0) notes.push(convertNote(toConvert));
    if (songs.length + toConvert.length < files.length) notes.push('Song mode opens MusicXML files (.musicxml, .xml or .mxl).');
    if (songs.length === 0) {
      this.notify(notes.join(' '));
      return;
    }

    const kept = new Set<string>();
    for (const file of songs) {
      try {
        await savedSongs.add(file);
        kept.add(file.name);
      } catch {
        // Storage full or turned off: it can still be played now.
      }
    }
    await this.refreshSaved();
    if (kept.size < songs.length) {
      notes.unshift('Couldn’t keep every song in this browser (its storage is full or turned off), so some won’t be here next time.');
    } else if (songs.length > 1) {
      notes.unshift(`Added ${songs.length} songs. They’re under “Added songs” in the Song menu.`);
    }

    const first = songs[0];
    const opened = kept.has(first.name)
      ? await this.openSaved(first.name)
      : await this.show(await songContent(first.name, first), songTitle(first.name), { kind: 'saved', name: first.name });
    if (!opened && kept.has(first.name)) {
      // Not a song after all: don't keep it.
      await savedSongs.remove(first.name).catch(() => undefined);
      await this.refreshSaved();
    }
    this.notify(notes.join(' '));
  }

  private async removeCurrent(): Promise<void> {
    const ref = this.current;
    if (ref?.kind !== 'saved') return;
    if (!window.confirm(`Remove “${songTitle(ref.name)}” from your added songs?`)) return;
    try {
      await savedSongs.remove(ref.name);
    } catch {
      this.notify('Couldn’t remove it. Please try again.');
      return;
    }
    delete this.saved.transpose[refValue(ref)];
    this.loadToken++;
    this.player?.stop();
    this.player = null;
    this.playingStep = -1;
    this.score.clear();
    this.song = null;
    this.practice = null;
    this.current = null;
    this.saved.last = null;
    saveState(this.saved);
    this.setMessage('');
    await this.refreshSaved();
    this.update();
    this.onChange();
  }

  private async refreshSaved(): Promise<void> {
    try {
      this.savedNames = await savedSongs.names();
    } catch {
      this.savedNames = [];
    }
    this.renderPicker();
  }

  /** Earlier versions kept one opened file in localStorage; it becomes an added song. */
  private async moveOldFile(): Promise<void> {
    const raw = localStorage.getItem(OLD_FILE_KEY);
    if (!raw) return;
    try {
      const old = JSON.parse(raw) as { name: string; mxl: boolean; data: string };
      const name = `${old.name}.${old.mxl ? 'mxl' : 'musicxml'}`;
      await savedSongs.add(new File([old.mxl ? base64ToBlob(old.data) : old.data], name));
      if (this.saved.last?.kind === 'file') {
        this.saved.last = { kind: 'saved', name };
        saveState(this.saved);
      }
      localStorage.removeItem(OLD_FILE_KEY);
    } catch {
      // Left where it is, to try again next time.
    }
  }

  // ---------- Opening a song ----------

  private openRef(ref: SongRef): Promise<boolean> {
    switch (ref.kind) {
      case 'library': {
        const song = LIBRARY.find((s) => s.id === ref.id);
        return song ? this.openLibrary(song) : Promise.resolve(false);
      }
      case 'folder':
        return this.openFolderSong(ref.path);
      case 'saved':
        return this.openSaved(ref.name);
    }
  }

  private async openLibrary(song: LibrarySong): Promise<boolean> {
    const token = ++this.loadToken;
    this.setMessage(`Opening ${song.title}…`);
    let text: string;
    try {
      const response = await fetch(`./songs/${song.file}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      text = await response.text();
    } catch {
      return this.fail(token, `Couldn’t download ${song.title}. Check your internet connection and try again.`);
    }
    if (token !== this.loadToken) return false;
    return this.show(text, song.title, { kind: 'library', id: song.id }, token);
  }

  private async openFolderSong(path: string): Promise<boolean> {
    const token = ++this.loadToken;
    const title = songTitle(path);
    const folder = this.folder;
    if (folder.status === 'locked') {
      return this.fail(token, `To open “${title}”, press “Reconnect folder” so Tribunal Keys can read your song folder again.`);
    }
    const song = folder.status === 'open' ? folder.scan.songs.find((s) => s.path === path) : undefined;
    if (!song) return this.fail(token, `“${title}” isn’t in your song folder any more.`);
    this.setMessage(`Opening ${title}…`);
    let content: string | Blob;
    try {
      const file = await song.file.getFile();
      content = await songContent(file.name, file);
    } catch {
      if (folder.status === 'open') void this.readFolder(folder.handle, 'quiet');
      return this.fail(token, `Couldn’t open “${title}”. It may have been moved or renamed.`);
    }
    if (token !== this.loadToken) return false;
    return this.show(content, title, { kind: 'folder', path }, token);
  }

  private async openSaved(name: string): Promise<boolean> {
    const token = ++this.loadToken;
    let song: SavedSong | undefined;
    try {
      song = await savedSongs.get(name);
    } catch {
      // Treated as missing.
    }
    if (!song) {
      void this.refreshSaved();
      return this.fail(token, `“${songTitle(name)}” isn’t in your added songs any more.`);
    }
    if (token !== this.loadToken) return false;
    return this.show(await songContent(name, song.data), songTitle(name), { kind: 'saved', name }, token);
  }

  /** A song couldn't be opened before reading it: the song you were playing (if any) stays. */
  private fail(token: number, text: string): false {
    if (token !== this.loadToken) return false;
    if (this.practice) {
      this.setMessage('');
      this.notify(text);
    } else {
      this.setMessage(text);
    }
    this.renderPicker(); // back to the song that's open
    return false;
  }

  /** Draws a song and starts practising it. Returns false if the file couldn't be read. */
  private async show(content: string | Blob, title: string, ref: SongRef, token = ++this.loadToken): Promise<boolean> {
    this.setMessage(`Opening ${title}…`);
    this.player?.stop();
    this.player = null;
    this.playingStep = -1;
    this.practice = null;
    this.current = ref;
    this.update();
    this.onChange();
    const transpose = this.saved.transpose[refValue(ref)] ?? 0;
    let song: LoadedSong;
    try {
      song = await this.score.load(content, title, transpose);
    } catch {
      if (token !== this.loadToken) return false;
      this.song = null;
      this.score.clear();
      this.setMessage(
        `Couldn’t read “${title}”. Song mode opens MusicXML files (.musicxml, .xml or .mxl). In MuseScore: File → Export → MusicXML.`,
      );
      this.renderPicker();
      this.update();
      this.onChange();
      return false;
    }
    if (token !== this.loadToken) return false;
    this.song = song;
    this.transpose = transpose;
    const practice = this.useSteps(transposeSteps(song.steps, transpose));
    this.score.moveTo(practice.position);
    this.setMessage('');
    this.notify('');
    this.saved.last = ref;
    saveState(this.saved);
    this.renderPicker();
    this.update();
    this.onChange();
    return true;
  }

  // ---------- On screen ----------

  /** The Song menu: your folder, your added songs, then the free songs. Also sets the buttons next to it. */
  private renderPicker(): void {
    const picker = this.picker;
    const folder = this.folder;
    picker.replaceChildren(new Option('Choose a song…', ''));

    if (folder.status !== 'none') {
      const group = optionGroup(`Song folder: ${folder.handle.name}`);
      if (folder.status === 'locked') group.append(placeholder('Press “Reconnect folder” to see these songs'));
      else if (folder.scan.songs.length === 0) group.append(placeholder('No MusicXML files here yet'));
      else for (const s of folder.scan.songs) group.append(new Option(s.title, refValue({ kind: 'folder', path: s.path })));
      picker.append(group);
    }
    if (this.savedNames.length > 0) {
      const group = optionGroup('Added songs');
      for (const name of this.savedNames) group.append(new Option(songTitle(name), refValue({ kind: 'saved', name })));
      picker.append(group);
    }
    const free = optionGroup('Free songs');
    for (const song of LIBRARY) free.append(new Option(song.title, refValue({ kind: 'library', id: song.id })));
    picker.append(free);

    const value = this.current ? refValue(this.current) : '';
    picker.value = value;
    if (picker.value !== value) picker.value = '';

    const button = this.folderButton;
    button.textContent = folder.status === 'locked' ? 'Reconnect folder' : 'Song folder…';
    button.classList.toggle('attention', folder.status === 'locked');
    button.title =
      folder.status === 'open'
        ? `Your songs come from “${folder.handle.name}”. Press to choose another folder.`
        : folder.status === 'locked'
          ? `Let Tribunal Keys read “${folder.handle.name}” again`
          : 'Choose the folder you keep your songs in';
    this.removeButton.hidden = this.current?.kind !== 'saved';
  }

  private setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = text === '';
  }

  /** A note under the toolbar, for things that don't stop you playing. It stays until you close it or open a song. */
  private notify(text: string): void {
    this.noticeText.textContent = text;
    this.notice.hidden = text === '';
  }

  private update(): void {
    const practice = this.practice;
    const song = this.song;
    const playing = this.player?.playing === true;
    this.root.classList.toggle('has-song', practice !== null);
    this.root.classList.toggle('playing', playing);
    this.playButton.disabled = !practice;
    this.transposePicker.disabled = !practice;
    this.transposePicker.value = String(practice ? this.transpose : 0);
    this.playButton.textContent = playing ? '■ Stop' : '▶ Play';
    this.playButton.setAttribute('aria-pressed', String(playing));
    if (!practice || !song) {
      this.progress.textContent = '';
      if (!this.message.textContent) {
        this.setMessage(
          canPickFolder()
            ? 'Pick a song from the Song menu. For your own songs, press “Song folder…” and choose the folder you keep them in, or use “Add files…”. You can also drop files here.'
            : 'Pick a song from the Song menu, or press “Add files…” to add your own MusicXML files (they’re kept in this browser). You can also drop files here.',
        );
      }
      return;
    }
    if (playing) {
      const bar = song.steps[Math.max(0, this.playingStep)]?.bar ?? practice.bar;
      this.progress.classList.remove('done');
      this.progress.textContent = `Playing · bar ${bar} of ${song.lastBar}`;
      return;
    }
    const wrong = `${practice.mistakes} wrong note${practice.mistakes === 1 ? '' : 's'}`;
    this.progress.classList.toggle('done', practice.finished);
    this.progress.textContent = practice.finished
      ? `Finished! ${practice.mistakes === 0 ? 'No wrong notes.' : `${wrong}.`} Press Restart to play it again.`
      : `Bar ${practice.bar} of ${song.lastBar} · ${wrong}`;
  }
}

/** "−12 · octave down", "−1", "0 · as written", "+1", "+12 · octave up" */
function transposeLabel(semitones: number): string {
  if (semitones === 0) return '0 · as written';
  const label = `${semitones > 0 ? '+' : '−'}${Math.abs(semitones)}`;
  if (Math.abs(semitones) === 12) return `${label} · octave ${semitones > 0 ? 'up' : 'down'}`;
  return label;
}

function refValue(ref: SongRef): string {
  switch (ref.kind) {
    case 'library':
      return `library:${ref.id}`;
    case 'folder':
      return `folder:${ref.path}`;
    case 'saved':
      return `saved:${ref.name}`;
  }
}

function parseRef(value: string): SongRef | null {
  const colon = value.indexOf(':');
  const kind = value.slice(0, colon);
  const rest = value.slice(colon + 1);
  if (colon < 0 || rest === '') return null;
  if (kind === 'library') return { kind, id: rest };
  if (kind === 'folder') return { kind, path: rest };
  if (kind === 'saved') return { kind, name: rest };
  return null;
}

function optionGroup(label: string): HTMLOptGroupElement {
  const group = document.createElement('optgroup');
  group.label = label;
  return group;
}

function placeholder(text: string): HTMLOptionElement {
  const option = new Option(text, '');
  option.disabled = true;
  return option;
}

function folderReport(name: string, scan: FolderScan): string {
  const count = scan.songs.length;
  let text =
    count === 0
      ? `No MusicXML files in “${name}” yet. Put .musicxml, .xml or .mxl files in it and they’ll show up in the Song menu.`
      : `Found ${count} song${count === 1 ? '' : 's'} in “${name}”. Pick one from the Song menu.`;
  if (scan.toConvert.length > 0) text += ` ${convertNote(scan.toConvert)}`;
  return text;
}

/** For PDFs, MuseScore and MIDI files, which Song mode can't read. */
function convertNote(paths: string[]): string {
  const names = paths.map((p) => `“${p.split('/').pop()}”`);
  return paths.length === 1
    ? `${names[0]} needs converting first: open it in MuseScore and use File → Export → MusicXML.`
    : `${shortList(names)} need converting first: open them in MuseScore and use File → Export → MusicXML.`;
}

/** "a, b, c and 4 more" */
function shortList(items: string[]): string {
  if (items.length <= 3) return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0];
  return `${items.slice(0, 3).join(', ')} and ${items.length - 3} more`;
}

function loadState(): SavedState {
  const fallback: SavedState = { hands: 'both', last: null, speed: 1, output: { id: BUILT_IN_SOUND, name: '' }, transpose: {} };
  try {
    const saved = { ...fallback, ...JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') } as SavedState;
    if (!['both', 'right', 'left'].includes(saved.hands)) saved.hands = 'both';
    if (!SPEEDS.includes(saved.speed)) saved.speed = 1;
    if (typeof saved.output?.id !== 'string') saved.output = fallback.output;
    if (typeof saved.transpose !== 'object' || saved.transpose === null) saved.transpose = {};
    return saved;
  } catch {
    return fallback;
  }
}

function saveState(state: SavedState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

function base64ToBlob(data: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes]);
}
