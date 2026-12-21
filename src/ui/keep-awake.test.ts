import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, KeepAwake } from './keep-awake';

class FakeLock extends EventTarget {
  released = false;
  async release(): Promise<void> {
    if (this.released) return;
    this.released = true;
    this.dispatchEvent(new Event('release'));
  }
}

function fakeBrowser(wakeLock: 'supported' | 'refused' | 'missing' = 'supported') {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const locks: FakeLock[] = [];
  const request = vi.fn(async () => {
    if (wakeLock === 'refused') throw new DOMException('Battery saver', 'NotAllowedError');
    const lock = new FakeLock();
    locks.push(lock);
    return lock;
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', wakeLock === 'missing' ? {} : { wakeLock: { request } });
  /** Switch to another app and back: the browser drops the lock while hidden. */
  const setVisible = async (visible: boolean) => {
    doc.visibilityState = visible ? 'visible' : 'hidden';
    if (!visible) await locks.at(-1)?.release();
    doc.dispatchEvent(new Event('visibilitychange'));
    await flush();
  };
  return { locks, request, setVisible };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('KeepAwake', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the screen on from the first note, with one lock', async () => {
    const { request } = fakeBrowser();
    const awake = new KeepAwake();
    awake.poke();
    awake.poke();
    await flush();
    awake.poke();
    expect(awake.held).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('lets the screen sleep after a while with no notes', async () => {
    const { locks } = fakeBrowser();
    const awake = new KeepAwake();
    awake.poke();
    await flush();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    awake.poke(); // still playing: the timer starts again
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000);
    expect(awake.held).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(awake.held).toBe(false);
    expect(locks[0].released).toBe(true);
  });

  it('takes the lock again after switching apps, if still practising', async () => {
    const { request, setVisible } = fakeBrowser();
    const awake = new KeepAwake();
    awake.poke();
    await flush();
    await setVisible(false);
    expect(awake.held).toBe(false);
    await setVisible(true);
    expect(awake.held).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(IDLE_MS);
    await setVisible(false);
    await setVisible(true);
    expect(awake.held).toBe(false); // idle by now: no new lock
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does nothing in browsers without wake lock, or when it is refused', async () => {
    fakeBrowser('missing');
    const unsupported = new KeepAwake();
    unsupported.poke();
    await flush();
    expect(unsupported.held).toBe(false);

    fakeBrowser('refused');
    const refused = new KeepAwake();
    refused.poke();
    await flush();
    expect(refused.held).toBe(false);
  });
});
