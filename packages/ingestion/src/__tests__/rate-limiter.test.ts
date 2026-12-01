import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConcurrencyLimit, MinuteBudget, RateLimiter } from "../rate-limiter.js";

describe("RateLimiter", () => {
  it("acquires without error", async () => {
    const limiter = new RateLimiter(1);
    await limiter.acquire();
  });

  it("acquires multiple times sequentially", async () => {
    const limiter = new RateLimiter(1);
    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();
  });

  it("enforces minimum delay between acquires", async () => {
    const limiter = new RateLimiter(50);
    const start = Date.now();
    await limiter.acquire();
    await limiter.acquire();
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(45);
  });

  it("accepts custom delay", async () => {
    const limiter = new RateLimiter(10);
    await limiter.acquire();
  });
});

describe("MinuteBudget", () => {
  it("hands out its allowance at once, then one slot as each leaves the minute", () => {
    const budget = new MinuteBudget(3);
    expect([0, 10, 20].map((t) => budget.reserve(t))).toEqual([0, 10, 20]);
    // The fourth waits for the first to be a minute old, the fifth for the second.
    expect(budget.reserve(30)).toBe(60_000);
    expect(budget.reserve(30)).toBe(60_010);
  });

  it("never puts more than its allowance in any 60 seconds", () => {
    const budget = new MinuteBudget(180);
    const slots = Array.from({ length: 1000 }, (_, i) => budget.reserve(i * 100));
    for (let i = 180; i < slots.length; i++) expect(slots[i] - slots[i - 180]).toBeGreaterThanOrEqual(60_000);
  });

  it("gives a later slot no earlier than the last one", () => {
    const budget = new MinuteBudget(10);
    expect(budget.reserve(5000)).toBe(5000);
    expect(budget.reserve(1000)).toBe(5000);
  });

  it("limits nothing when the allowance is infinite", () => {
    const budget = new MinuteBudget(Number.POSITIVE_INFINITY);
    expect(Array.from({ length: 500 }, () => budget.reserve(7))).toEqual(Array(500).fill(7));
  });
});

describe("RateLimiter with a budget", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs `count` acquires and returns the time each was granted. */
  async function grantTimes(limiters: RateLimiter[], count: number): Promise<number[]> {
    const granted: number[] = [];
    const all = Promise.all(
      Array.from({ length: count }, (_, i) =>
        limiters[i % limiters.length].acquire().then(() => granted.push(Date.now())),
      ),
    );
    await vi.runAllTimersAsync();
    await all;
    return granted.sort((a, b) => a - b);
  }

  it("sends a short run at its spacing and holds a long one to the minute's allowance", async () => {
    const granted = await grantTimes([new RateLimiter(100, new MinuteBudget(5))], 7);
    expect(granted).toEqual([0, 100, 200, 300, 400, 60_000, 60_100]);
  });

  it("counts two limiters against one budget", async () => {
    const budget = new MinuteBudget(4);
    const granted = await grantTimes([new RateLimiter(0, budget), new RateLimiter(0, budget)], 6);
    expect(granted).toEqual([0, 0, 0, 0, 60_000, 60_000]);
  });
});

describe("ConcurrencyLimit", () => {
  it("runs at most its limit at once, and every task in the end", async () => {
    const limit = new ConcurrencyLimit(3);
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        limit.run(async () => {
          running++;
          most = Math.max(most, running);
          await new Promise((resolve) => setTimeout(resolve, (i % 4) + 1));
          running--;
          done.push(i);
        }),
      ),
    );
    expect(most).toBe(3);
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it("frees a turn when a task fails", async () => {
    const limit = new ConcurrencyLimit(1);
    await expect(limit.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await limit.run(async () => "next")).toBe("next");
  });
});
