/** After this long with no notes played or screen touches, the screen may sleep again. */
export const IDLE_MS = 10 * 60 * 1000;

/**
 * Keeps the screen on while you're playing. Tablets go to sleep after their screen timeout because
 * playing a MIDI keyboard doesn't count as touching the screen. Uses the browser's Screen Wake Lock
 * (Chrome and Edge, on Android and Windows) and lets go after IDLE_MS without activity, to save battery.
 */
export class KeepAwake {
  private lock: WakeLockSentinel | null = null;
  private requesting = false;
  private lastActivity = -Infinity;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      // The browser drops the lock whenever the page is hidden; take it again on return if still practising.
      if (document.visibilityState === 'visible' && this.isActive()) void this.acquire();
    });
  }

  /** Call on every note played and screen touch. */
  poke(): void {
    this.lastActivity = performance.now();
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.release(), IDLE_MS);
    if (!this.lock) void this.acquire();
  }

  /** Whether the screen is being kept on right now. */
  get held(): boolean {
    return this.lock !== null;
  }

  private isActive(): boolean {
    return performance.now() - this.lastActivity < IDLE_MS;
  }

  private async acquire(): Promise<void> {
    if (this.lock || this.requesting || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    this.requesting = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => {
        if (this.lock === lock) this.lock = null;
      });
      this.lock = lock;
      if (!this.isActive()) this.release(); // went idle while the request was pending
    } catch {
      // Refused, e.g. by battery saver: the screen just sleeps as usual.
    } finally {
      this.requesting = false;
    }
  }

  private release(): void {
    const lock = this.lock;
    this.lock = null;
    void lock?.release();
  }
}
