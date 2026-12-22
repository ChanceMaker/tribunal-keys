/**
 * Your own songs, kept on your device in two ways:
 * - a song folder you choose once (Chrome and Edge, on the PC and on Android), read again whenever you come back;
 * - files added one by one, stored in this browser, for browsers that can't open folders.
 */

declare global {
  // Parts of the File System Access API that TypeScript's DOM types leave out. Optional: not every browser has them.
  interface FileSystemHandle {
    queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
    requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  }
  interface Window {
    showDirectoryPicker?(options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: string;
    }): Promise<FileSystemDirectoryHandle>;
  }
}

/** Files Song mode can open. */
const SONG_FILE = /\.(musicxml|xml|mxl)$/i;
/** Music files that have to be exported as MusicXML first (from MuseScore: File → Export → MusicXML). */
const CONVERT_FIRST = /\.(pdf|mscz|mscx|mid|midi)$/i;

/** How deep into subfolders, and how many songs, a folder is read: a folder of songs, not a whole drive. */
const MAX_DEPTH = 3;
const MAX_SONGS = 1000;

export function isSongFile(name: string): boolean {
  return SONG_FILE.test(name);
}

export function needsConverting(name: string): boolean {
  return CONVERT_FIRST.test(name);
}

/** "Classical/Clementi Sonatina.mxl" → "Classical / Clementi Sonatina" */
export function songTitle(path: string): string {
  return path.replace(SONG_FILE, '').split('/').join(' / ');
}

/** Sorts like a file browser: case ignored, and "Song 2" before "Song 10". */
export function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** A compressed .mxl is passed on as is, other files as text. */
export async function songContent(name: string, data: Blob): Promise<string | Blob> {
  return /\.mxl$/i.test(name) ? data : data.text();
}

// ---------- The song folder ----------

export function canPickFolder(): boolean {
  return typeof window.showDirectoryPicker === 'function';
}

/** Asks you to choose a folder. Null if you cancelled. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    // Starts in Documents the first time, then where you chose last.
    return await window.showDirectoryPicker!({ id: 'songs', mode: 'read', startIn: 'documents' });
  } catch (error) {
    if (!(error instanceof TypeError)) return cancelled(error);
  }
  try {
    return await window.showDirectoryPicker!(); // a browser that doesn't know those options
  } catch (error) {
    return cancelled(error);
  }
}

function cancelled(error: unknown): null {
  if ((error as DOMException | null)?.name === 'AbortError') return null;
  throw error;
}

export interface FolderSong {
  /** Where it is in the folder, e.g. "Classical/Clementi Sonatina.mxl". */
  path: string;
  title: string;
  file: FileSystemFileHandle;
}

export interface FolderScan {
  songs: FolderSong[];
  /** PDFs, MuseScore and MIDI files without a MusicXML copy next to them. */
  toConvert: string[];
}

/** Lists the songs in a folder and its subfolders, sorted by name. */
export async function scanFolder(folder: FileSystemDirectoryHandle): Promise<FolderScan> {
  const songs: FolderSong[] = [];
  const others: string[] = [];

  async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number): Promise<void> {
    for await (const entry of dir.values()) {
      if (songs.length >= MAX_SONGS) return;
      if (entry.name.startsWith('.')) continue;
      const path = prefix + entry.name;
      if (entry.kind === 'directory') {
        if (depth < MAX_DEPTH) await walk(entry as FileSystemDirectoryHandle, `${path}/`, depth + 1);
      } else if (isSongFile(entry.name)) {
        songs.push({ path, title: songTitle(path), file: entry as FileSystemFileHandle });
      } else if (needsConverting(entry.name)) {
        others.push(path);
      }
    }
  }

  await walk(folder, '', 0);
  songs.sort((a, b) => byName(a.path, b.path));
  // "Song.mscz" next to an exported "Song.mxl" is fine: you keep the MuseScore file to edit it.
  const exported = new Set(songs.map((s) => stem(s.path)));
  const toConvert = others.filter((path) => !exported.has(stem(path))).sort(byName);
  return { songs, toConvert };
}

function stem(path: string): string {
  return path.replace(/\.[^./]+$/, '').toLowerCase();
}

/**
 * Whether the browser still lets the app read a folder chosen on an earlier visit. "prompt" means it has to
 * ask you again, which it can only do when you press a button.
 */
export async function folderAccess(folder: FileSystemDirectoryHandle, ask: boolean): Promise<PermissionState> {
  const check = ask ? folder.requestPermission : folder.queryPermission;
  return check ? check.call(folder, { mode: 'read' }) : 'granted';
}

// ---------- Kept in this browser (IndexedDB) ----------

const DB_NAME = 'tribunal-keys';
const SONGS = 'songs';
const SETTINGS = 'settings';

export interface SavedSong {
  /** The file name, e.g. "Clementi Sonatina.mxl". Adding a file with the same name replaces it. */
  name: string;
  data: Blob;
  added: number;
}

let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SONGS, { keyPath: 'name' });
      request.result.createObjectStore(SETTINGS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    database = null; // e.g. storage turned off: try again next time
    throw error;
  });
  return database;
}

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const savedSongs = {
  async names(): Promise<string[]> {
    const keys = await run(SONGS, 'readonly', (s) => s.getAllKeys());
    return keys.map(String).sort(byName);
  },
  get: (name: string) => run<SavedSong | undefined>(SONGS, 'readonly', (s) => s.get(name)),
  async add(file: File): Promise<void> {
    // A copy of the bytes, so the song stays even if the original file is moved or deleted.
    const data = new Blob([await file.arrayBuffer()], { type: file.type });
    await run(SONGS, 'readwrite', (s) => s.put({ name: file.name, data, added: Date.now() } satisfies SavedSong));
    // Asks the browser not to clear the app's storage when the device runs low on space.
    void navigator.storage?.persist?.().catch(() => false);
  },
  remove: (name: string) => run(SONGS, 'readwrite', (s) => s.delete(name)),
};

/** The song folder you chose, so it's still there next time. The browser keeps the folder itself, not a copy. */
export const savedFolder = {
  get: () => run<FileSystemDirectoryHandle | undefined>(SETTINGS, 'readonly', (s) => s.get('folder')),
  set: (folder: FileSystemDirectoryHandle) => run(SETTINGS, 'readwrite', (s) => s.put(folder, 'folder')),
  clear: () => run(SETTINGS, 'readwrite', (s) => s.delete('folder')),
};
