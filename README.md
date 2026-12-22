# Tribunal Keys

A free, browser-based piano learning app for MIDI keyboards. It runs in Chrome or Edge on Windows
and Chrome on Android, with nothing to install, and can be installed from the browser as a desktop app.

## Live view

Pick a MIDI input and play. The app shows:

- **The keys you're holding** on an 88-key keyboard (A0–C8), labelled with their names. Keys held by
  the sustain pedal show in a lighter blue.
- **The notes on a grand staff** (treble + bass, split at middle C), with ledger lines and the right
  sharps, flats and naturals for the key you choose.
- **What you're playing in words:** a note name ("Middle C"), an interval ("Perfect 5th · 7 half
  steps"), or a chord with its inversion ("C/E: C major, 1st inversion (E in the bass)").
- **The last thing you played**, faded, after you let go, so quick notes don't vanish.

Options: **Key** spells black keys as sharps or flats, **Letters on keys** labels every white key, and
**Sound** turns on a simple built-in piano sound for controllers without speakers (leave it off when
Bitwig is making the sound).

**The screen stays on while you play.** A tablet would otherwise go to sleep mid-song, because playing a
MIDI keyboard doesn't count as touching the screen. After 10 minutes with no notes or taps it may sleep
again (Chrome and Edge; uses the browser's Screen Wake Lock).

No MIDI keyboard connected? Click the on-screen keys, or use the computer keyboard:
`A W S E D F T G Y H U J K O L P ;` play C to E, `Z`/`X` change octave, and holding `Space` is the
sustain pedal.

## Song mode

Switch to **Song** at the top to practise a piece. Pick one of the free beginner songs, or use your own
**MusicXML** files (`.musicxml`, `.xml` or compressed `.mxl`; from MuseScore use **File → Export →
MusicXML**). Your songs stay on your device.

- **Song folder** (Chrome and Edge, on a PC or Android): press **Song folder…** once and choose the
  folder you keep your songs in, for example a new `Tribunal Keys songs` folder in Documents. Every
  MusicXML file in it, and in its subfolders, is listed in the Song menu, and songs you add to the
  folder show up when you come back to the app. Chrome may ask on a later visit whether the app can still
  read the folder: press **Reconnect folder** (choose "Allow on every visit" to stop it asking). PDFs,
  MuseScore and MIDI files in the folder are pointed out so you can export them as MusicXML.
- **Add files…** (any browser) keeps copies of songs in the browser, under "Added songs". Dropping files
  onto the page does the same. **Remove** takes an added song out again.

- A blue cursor marks where you are in the score, and the keys to play next light up: **green for the
  right hand, orange for the left**, with their names above them.
- **Wait mode:** the song waits until you've played the right notes, then moves on. Chords can be
  played in any order. Wrong notes flash red and are counted.
- **Practise** one hand at a time: the other hand's notes are skipped.
- **Restart**, step **back** or **skip** a step. Your last song and hand choice are remembered.

The app reads the piano part's upper staff as the right hand and the lower staff as the left (also when
a file splits the piano into two parts). Grace notes and tied-over notes aren't waited on. MIDI files
can't be shown as sheet music yet; open them in MuseScore and export MusicXML.

## Running it

```bash
npm install
npm run dev
```

Then open **http://localhost:5173** in Chrome or Edge on Windows. The dev server runs in WSL and
Windows reaches it through localhost. Allow MIDI access when the browser asks.

Other commands: `npm test` runs the unit tests, `npm run build` type-checks and builds a static site
into `dist/`, and `npm run preview` serves that build.

Browsers only allow MIDI on **https pages or localhost**. To use it on the Android tablet, open the
hosted copy (below) in Chrome, or forward the port over USB with `adb reverse tcp:5173 tcp:5173` and
open `http://localhost:5173` on the tablet.

### Hosting on GitHub Pages

`.github/workflows/deploy.yml` tests, builds and publishes the app on every push to `main`. One-time
setup: in the GitHub repo, open **Settings → Pages** and set **Source** to **GitHub Actions**. The site
appears at `https://<user>.github.io/<repo>/`.

The hosted page only delivers the files. The app runs on whichever device opens it and reads that
device's own MIDI inputs, so there is no network delay while playing.

## Using it with Bitwig

Windows 11's MIDI system (Windows MIDI Services) lets several apps open the same MIDI device at once:

- **See your own playing while Bitwig is open:** pick the SL88 (or "All MIDI inputs") in the app.
  Bitwig and the browser both receive the keyboard.
- **See what Bitwig plays back:** send a Bitwig track's MIDI out to a loopback MIDI port and select
  that port in the app. If Bitwig doesn't list a loopback port, create one with Microsoft's MIDI
  Settings app (part of the Windows MIDI Services tools) or with loopMIDI.

## Browser support

| Works | Doesn't |
|---|---|
| Chrome, Edge (Windows, macOS, Linux) | Safari, and every browser on iPhone/iPad (no Web MIDI) |
| Chrome on Android (USB-C cable or Bluetooth MIDI) | |
| Firefox (asks for permission on first use) | |

## Code layout

```
src/
  midi/parse.ts        raw MIDI bytes -> note on/off, sustain pedal, all-notes-off
  midi/note-state.ts   which notes are held or sustained, per device and channel
  midi/midi-input.ts   Web MIDI permission, device list, hot-plugging
  music/spelling.ts    MIDI number -> note name for a key (F# vs Gb), the 15 key signatures
  music/harmony.ts     note / interval / chord naming (uses Tonal)
  ui/keyboard.ts       88-key SVG keyboard, mouse and touch input
  ui/staff.ts          grand staff (uses VexFlow)
  ui/readout.ts        the text panel
  ui/keep-awake.ts     keeps the screen on while you're playing
  audio/synth.ts       optional built-in sound (Web Audio)
  input/qwerty.ts      computer-keyboard piano
  song/practice.ts     wait mode: which keys each step needs, right/wrong notes, hand choice
  song/score.ts        sheet music and cursor (uses OpenSheetMusicDisplay, loaded only in Song mode)
  song/song-mode.ts    the Song mode controls: song menu, pick hands, restart, back, skip
  song/my-songs.ts     your songs: the song folder, and songs added to the browser
  song/library.ts      the built-in songs, stored in public/songs/
  main.ts              wires it all together, saves settings in localStorage
```

The built-in songs in `public/songs/` are short arrangements written for this app and free to use (CC0).
"Ode to Joy" is Beethoven's melody, which is in the public domain.

## Roadmap

1. ~~Live view~~
2. ~~Song mode: open a MusicXML file, show the score with a moving cursor~~
3. ~~Wait mode: the cursor waits until you play the right notes~~
4. Keyboard zoomed to the song's range (bigger keys on tablets), loop a section, play along at a tempo
5. MIDI files as falling notes (no sheet music needed), e.g. from a piano transcription
6. Scoring and practice history
7. Optional local AI helpers (Ollama), e.g. a theory tutor that explains any symbol in the score
