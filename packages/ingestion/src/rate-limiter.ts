const MINUTE_MS = 60_000;

/**
 * At most `perMinute` requests in any 60 seconds, counted across every `RateLimiter` given the
 * same budget. A short run goes out at the limiter's spacing; a long one waits once the minute's
 * allowance is spent.
 */
export class MinuteBudget {
  /** The last `perMinute` slots handed out, oldest first. Slots never go backwards. */
  private slots: number[] = [];

  constructor(public perMinute: number) {}

  /**
   * Reserves the first slot at or after `earliest` that keeps every 60 seconds within the budget,
   * and returns it. Slots are handed out in order, so a limiter asking for an earlier time than
   * the last slot gets the last slot's time or later.
   */
  reserve(earliest: number): number {
    if (!(this.perMinute > 0) || !Number.isFinite(this.perMinute)) return earliest;
    // The allowance may have been lowered since the last slot.
    if (this.slots.length > this.perMinute) this.slots.splice(0, this.slots.length - this.perMinute);
    let slot = Math.max(earliest, this.slots[this.slots.length - 1] ?? 0);
    if (this.slots.length >= this.perMinute) slot = Math.max(slot, this.slots[0] + MINUTE_MS);
    this.slots.push(slot);
    if (this.slots.length > this.perMinute) this.slots.shift();
    return slot;
  }
}

/**
 * Spaces calls at least `minDelayMs` apart (default 25): each acquire() waits for the next free
 * slot. With a `budget`, a slot must also fit the budget's requests a minute. Wikimedia's
 * concurrency limit (3) and 180/min budget still bound bursts; the smaller spacing stops small
 * runs from paying 100 ms between independent metadata requests.
 */
export class RateLimiter {
  private nextSlot: number;

  constructor(
    private minDelayMs: number = 25,
    private budget?: MinuteBudget,
  ) {
    this.nextSlot = Date.now();
  }

  /** Waits for the next free slot and resolves with how long that took, in milliseconds. */
  async acquire(): Promise<number> {
    const now = Date.now();
    let slot = Math.max(now, this.nextSlot);
    if (this.budget) slot = this.budget.reserve(slot);
    this.nextSlot = slot + this.minDelayMs;

    const waitMs = slot - now;
    if (waitMs > 0) {
      await this.sleep(waitMs);
    }
    return Math.max(0, waitMs);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/**
 * At most `max` calls running at once, counted across everything given the same limit; the rest
 * wait in order for a call to finish.
 */
export class ConcurrencyLimit {
  private running = 0;
  private waiting: (() => void)[] = [];

  constructor(public max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (!(this.max >= 1) || !Number.isFinite(this.max)) return task();
    while (this.running >= this.max) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running++;
    try {
      return await task();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}
