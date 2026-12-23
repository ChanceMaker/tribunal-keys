import './style.css';
import { Synth } from './audio/synth';
import { attachQwertyKeyboard } from './input/qwerty';
import { ALL_INPUTS, MidiInputManager, type InputInfo, type MidiStatus } from './midi/midi-input';
import { NoteState } from './midi/note-state';
import { DEFAULT_KEY, KEYS, pretty, spellMidi } from './music/spelling';
import { midiOutput } from './song/player';
import { BUILT_IN_SOUND, SongMode } from './song/song-mode';
import { KeepAwake } from './ui/keep-awake';
import { Keyboard } from './ui/keyboard';
import { Readout } from './ui/readout';
import { MidiMonitor } from './ui/monitor';
import { GrandStaff } from './ui/staff';

// ---------- settings ----------

interface Settings {
  inputId: string;
  inputName: string;
  tonic: string;
  showAllNames: boolean;
  sound: boolean;
  monitor: boolean;
}

const SETTINGS_KEY = 'tribunal-keys:settings';
const DEFAULTS: Settings = { inputId: ALL_INPUTS, inputName: '', tonic: DEFAULT_KEY, showAllNames: false, sound: false, monitor: false };

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

const settings = loadSettings();
if (!KEYS.some((k) => k.tonic === settings.tonic)) settings.tonic = DEFAULT_KEY;

// ---------- elements ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inputSelect = $<HTMLSelectElement>('input');
const keySelect = $<HTMLSelectElement>('key');
const namesToggle = $<HTMLInputElement>('names');
const soundToggle = $<HTMLInputElement>('sound');
const monitorToggle = $<HTMLInputElement>('monitor-toggle');
const activityEl = $('activity');
const statusEl = $('status');
const hintEl = $('hint');

// ---------- state + views ----------

const state = new NoteState();
const synth = new Synth();
const readout = new Readout($('readout'));
const staff = new GrandStaff($('staff'));
const keyboard = new Keyboard({
  onPress: (note) => state.apply('screen', { type: 'noteon', note, velocity: 90, channel: 0 }),
  onRelease: (note) => state.apply('screen', { type: 'noteoff', note, channel: 0 }),
});
$('keyboard').append(keyboard.element);

// ---------- modes ----------

type Mode = 'live' | 'song';
let mode: Mode = location.hash === '#song' ? 'song' : 'live';
const songMode = new SongMode($('song'), () => scheduleRender(), {
  // Play: the built-in sound, or a MIDI output such as a hardware synth.
  async open(id) {
    if (id === BUILT_IN_SOUND) return (await synth.wake()) ? synth.playback : null;
    const port = midi.output(id);
    return port ? midiOutput(port) : null;
  },
});

function setMode(next: Mode): void {
  mode = next;
  $('live').hidden = mode !== 'live';
  $('song').hidden = mode !== 'song';
  for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    tab.setAttribute('aria-selected', String(tab.dataset.mode === mode));
  }
  // The address remembers the mode, so a bookmark or reload opens the same one.
  history.replaceState(null, '', mode === 'song' ? '#song' : location.pathname + location.search);
  if (mode === 'song') songMode.activate();
  else songMode.deactivate();
  scheduleRender();
}

for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
  tab.addEventListener('click', () => setMode(tab.dataset.mode as Mode));
}

// Playing a MIDI keyboard doesn't count as using the tablet, so without this its screen turns off mid-song.
const keepAwake = new KeepAwake();
window.addEventListener('pointerdown', () => keepAwake.poke());

/** Wrong notes in Song mode flash red on the keyboard until this time. */
const wrongUntil = new Map<number, number>();
const WRONG_FLASH_MS = 350;

/** The notes sounding at the most recent key strike; shown faded once everything is released. */
let peak: number[] = [];
let lastPlayed: number[] = [];

state.subscribe((s, change) => {
  synth.handle(s, change); // straight away, not on the next frame, to keep sound latency low
  if (change.attacks.length > 0) keepAwake.poke();
  if (mode === 'song') {
    for (const { note } of change.attacks) {
      if (songMode.noteOn(note) === 'wrong') {
        wrongUntil.set(note, performance.now() + WRONG_FLASH_MS);
        window.setTimeout(scheduleRender, WRONG_FLASH_MS + 10);
      }
    }
  }
  const sounding = s.soundingNotes();
  if (change.attacks.length > 0) peak = sounding;
  if (sounding.length === 0 && peak.length > 0) {
    lastPlayed = peak;
    peak = [];
  }
  scheduleRender();
});

let renderQueued = false;
function scheduleRender(): void {
  if (renderQueued) return;
  renderQueued = true;
  // A chord arrives as several MIDI messages a millisecond apart; draw once per frame.
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render(): void {
  const pressed = state.pressedNotes();
  const sustained = state.sustainedNotes();
  const tonic = settings.tonic;
  if (mode === 'song') {
    const now = performance.now();
    for (const [note, until] of wrongUntil) if (until <= now) wrongUntil.delete(note);
    keyboard.update({
      pressed,
      sustained,
      tonic,
      showAllNames: settings.showAllNames,
      targets: songMode.targets(),
      wrong: [...wrongUntil.keys()],
    });
    return;
  }
  keyboard.update({ pressed, sustained, tonic, showAllNames: settings.showAllNames });
  staff.update({ pressed, sustained, lastPlayed, tonic });
  readout.update({ sounding: state.soundingNotes(), lastPlayed, tonic, pedalDown: state.isPedalDown() });
}

// ---------- controls ----------

for (const key of KEYS) keySelect.add(new Option(key.label, key.tonic, false, key.tonic === settings.tonic));
keySelect.addEventListener('change', () => {
  settings.tonic = keySelect.value;
  saveSettings();
  render();
});

namesToggle.checked = settings.showAllNames;
namesToggle.addEventListener('change', () => {
  settings.showAllNames = namesToggle.checked;
  saveSettings();
  render();
});

soundToggle.checked = settings.sound;
soundToggle.addEventListener('change', () => {
  settings.sound = soundToggle.checked;
  saveSettings();
  void synth.setEnabled(settings.sound);
  updateStatus();
});
if (settings.sound) {
  // Browsers only start audio after a click or key press on the page.
  const unlock = () => {
    void synth.setEnabled(settings.sound).then(updateStatus);
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

monitorToggle.checked = settings.monitor;
monitorToggle.addEventListener('change', () => {
  settings.monitor = monitorToggle.checked;
  saveSettings();
  monitor.setVisible(settings.monitor);
});

// ---------- MIDI ----------

const monitor = new MidiMonitor($('monitor'));
monitor.setVisible(settings.monitor);

let activityTimer = 0;
/** Blink the "MIDI in" light and name the device, so you can see at a glance that data is arriving. */
function showActivity(deviceName: string, status: number): void {
  if (status === 0xf8 || status === 0xfe) return; // clock / active sensing would keep it lit constantly
  activityEl.querySelector('[data-device]')!.textContent = deviceName;
  activityEl.classList.add('on');
  window.clearTimeout(activityTimer);
  activityTimer = window.setTimeout(() => activityEl.classList.remove('on'), 150);
}

let midiStatus: MidiStatus | 'starting' = 'starting';
let inputs: InputInfo[] = [];

const midi = new MidiInputManager({
  onEvent: (sourceId, event) => state.apply(sourceId, event),
  onRaw: (sourceId, data) => {
    const name = inputs.find((i) => i.id === sourceId)?.name ?? sourceId;
    monitor.record(name, data);
    showActivity(name, data[0]);
  },
  onDevicesChanged: (list) => {
    inputs = list;
    fillInputSelect();
    updateStatus();
  },
  onSourceDetached: (sourceId) => state.clearSource(sourceId),
  onOutputsChanged: (outputs) => songMode.setOutputs(outputs),
});

function fillInputSelect(): void {
  inputSelect.replaceChildren(new Option('All MIDI inputs', ALL_INPUTS));
  for (const input of inputs) inputSelect.add(new Option(input.name, input.id));
  const chosen = settings.inputId;
  if (chosen !== ALL_INPUTS && !inputs.some((i) => i.id === chosen)) {
    // Keep a saved device selected while it's unplugged; it resumes when it comes back.
    inputSelect.add(new Option(`${settings.inputName || 'Saved device'} (not connected)`, chosen));
  }
  inputSelect.value = chosen;
}

inputSelect.addEventListener('change', () => {
  settings.inputId = inputSelect.value;
  settings.inputName = inputs.find((i) => i.id === inputSelect.value)?.name ?? '';
  saveSettings();
  midi.select(settings.inputId);
  fillInputSelect();
  updateStatus();
});

function updateStatus(): void {
  let message = '';
  let level: 'ok' | 'warn' | 'error' = 'ok';
  switch (midiStatus) {
    case 'starting':
      message = 'Connecting to MIDI… if your browser asks, allow access to MIDI devices.';
      break;
    case 'insecure':
      level = 'error';
      message = 'Browsers only allow MIDI on secure pages. Open this app over https, or at http://localhost.';
      break;
    case 'unsupported':
      level = 'error';
      message = 'This browser can’t read MIDI keyboards. Use Chrome or Edge on Windows, or Chrome on Android.';
      break;
    case 'denied':
      level = 'error';
      message = 'MIDI access was blocked. Click the icon at the left of the address bar, allow MIDI devices, then reload.';
      break;
    case 'ready': {
      if (inputs.length === 0) {
        level = 'warn';
        message = 'No MIDI devices found. Plug in or switch on your keyboard and it will appear automatically.';
      } else if (settings.inputId === ALL_INPUTS) {
        message = `Listening to ${inputs.map((i) => i.name).join(', ')}`;
      } else {
        const input = inputs.find((i) => i.id === settings.inputId);
        level = input ? 'ok' : 'warn';
        message = input
          ? `Listening to ${input.name}`
          : `${settings.inputName || 'Your saved device'} isn’t connected. Plug it in, or pick another input.`;
      }
      break;
    }
  }
  if (settings.sound && !synth.isRunning()) message += ' · Click anywhere to turn on sound.';
  statusEl.textContent = message;
  statusEl.dataset.level = level;
}

// ---------- computer keyboard ----------

const qwerty = attachQwertyKeyboard(
  (event) => state.apply('qwerty', event),
  () => updateHint(),
);

function updateHint(): void {
  const low = pretty(spellMidi(qwerty.baseNote(), 'C').name);
  const high = pretty(spellMidi(qwerty.baseNote() + 16, 'C').name);
  hintEl.textContent = `No keyboard handy? Your computer keys A W S E D F T G Y H U J K O L P ; play ${low}–${high}. Z / X change octave. Hold Space for the pedal.`;
}

// Don't leave notes stuck on if the window loses focus mid-press.
window.addEventListener('blur', () => {
  qwerty.releaseAll();
  keyboard.releaseAll();
});

// ---------- start ----------

async function start(): Promise<void> {
  setMode(mode);
  updateHint();
  updateStatus();
  render();
  // The music font loads asynchronously; redraw the staff once it's ready so glyphs are measured right.
  void document.fonts.load('30px Bravura').then(() => staff.render());
  midiStatus = await midi.start(settings.inputId);
  if (midiStatus !== 'ready') fillInputSelect();
  updateStatus();
}

void start();
