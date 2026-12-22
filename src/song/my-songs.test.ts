import { describe, expect, it } from 'vitest';
import { byName, isSongFile, needsConverting, scanFolder, songTitle } from './my-songs';

/** A stand-in for a folder from the File System Access API: nested objects are subfolders, strings are files. */
type Tree = { [name: string]: Tree | string };

function folder(name: string, tree: Tree): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name,
    async *values() {
      for (const [child, value] of Object.entries(tree)) {
        yield typeof value === 'string'
          ? ({ kind: 'file', name: child, getFile: async () => new File([value], child) } as unknown as FileSystemFileHandle)
          : folder(child, value);
      }
    },
  } as unknown as FileSystemDirectoryHandle;
}

describe('song files', () => {
  it('knows which files Song mode opens and which need converting', () => {
    expect(['a.musicxml', 'b.XML', 'c.mxl'].every(isSongFile)).toBe(true);
    expect(['a.pdf', 'b.mscz', 'c.mid', 'd.MIDI'].some(isSongFile)).toBe(false);
    expect(['a.pdf', 'b.mscz', 'c.mid', 'd.MIDI'].every(needsConverting)).toBe(true);
    expect(needsConverting('notes.txt')).toBe(false);
  });

  it('turns a path into a title', () => {
    expect(songTitle('Sand Drawing.mxl')).toBe('Sand Drawing');
    expect(songTitle('Classical/Clementi Sonatina.musicxml')).toBe('Classical / Clementi Sonatina');
  });

  it('sorts like a file browser', () => {
    expect(['Song 10', 'song 2', 'Etude'].sort(byName)).toEqual(['Etude', 'song 2', 'Song 10']);
  });
});

describe('scanFolder', () => {
  it('lists songs in the folder and its subfolders, sorted by path', async () => {
    const scan = await scanFolder(
      folder('Tribunal Keys songs', {
        'Song 10.mxl': '',
        'Song 2.musicxml': '',
        Classical: { 'Minuet.xml': '', Baroque: { 'Prelude.mxl': '' } },
        'notes.txt': '',
      }),
    );
    expect(scan.songs.map((s) => s.path)).toEqual([
      'Classical/Baroque/Prelude.mxl',
      'Classical/Minuet.xml',
      'Song 2.musicxml',
      'Song 10.mxl',
    ]);
    expect(scan.songs[0].title).toBe('Classical / Baroque / Prelude');
    expect(scan.toConvert).toEqual([]);
  });

  it('points out PDFs, MuseScore and MIDI files that have no MusicXML copy', async () => {
    const scan = await scanFolder(
      folder('songs', {
        'Sand Drawing.mscz': '',
        'Sand Drawing.mxl': '', // exported already: fine
        'Waltz.pdf': '',
        'Jam.mid': '',
      }),
    );
    expect(scan.songs.map((s) => s.path)).toEqual(['Sand Drawing.mxl']);
    expect(scan.toConvert).toEqual(['Jam.mid', 'Waltz.pdf']);
  });

  it('skips hidden files and folders, and folders nested too deep', async () => {
    const scan = await scanFolder(
      folder('songs', {
        '.trash': { 'Old.mxl': '' },
        '._Song.mxl': '',
        a: { b: { c: { 'Deep.mxl': '', d: { 'Too deep.mxl': '' } } } },
      }),
    );
    expect(scan.songs.map((s) => s.path)).toEqual(['a/b/c/Deep.mxl']);
  });

  it('gives a handle to read each song', async () => {
    const scan = await scanFolder(folder('songs', { 'Tune.musicxml': '<score-partwise/>' }));
    expect(await (await scan.songs[0].file.getFile()).text()).toBe('<score-partwise/>');
  });
});
