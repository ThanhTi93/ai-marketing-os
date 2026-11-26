import "server-only";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly store = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxEntries: number;

  constructor(options: {
    maxRequests: number;
    windowMs: number;
    maxEntries?: number;
  }) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.maxEntries = options.maxEntries ?? 10_000;
  }

  get size(): number {
    return this.store.size;
  }

  check(key: string, now = Date.now()): RateLimitResult {
    const windowStart = now - this.windowMs;
    const existing = this.store.get(key) ?? [];
    const active = existing.filter((ts) => ts > windowStart);

    // Refresh insertion order for LRU eviction when at capacity
    if (this.store.has(key)) {
      this.store.delete(key);
    }

    if (active.length >= this.maxRequests) {
      const oldest = active[0] ?? now;
      const resetAt = oldest + this.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.store.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    active.push(now);
    this.store.set(key, active);

    if (this.store.size > this.maxEntries) {
      this.enforceCapacity(now);
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetAt: now + this.windowMs,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.store.delete(key);
    } else {
      this.store.clear();
    }
  }

  private enforceCapacity(now: number): void {
    const windowStart = now - this.windowMs;
    // First remove expired entries (bounded pass)
    let scanned = 0;
    for (const [k, timestamps] of this.store.entries()) {
      scanned++;
      const latest = timestamps[timestamps.length - 1] ?? 0;
      if (latest <= windowStart) {
        this.store.delete(k);
      }
      if (this.store.size <= this.maxEntries || scanned >= 500) {
        break;
      }
    }

    // Hard cap: evict oldest LRU keys if still above maxEntries
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }
}

export const apiRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 120,
  windowMs: 60_000,
});

export const authRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60_000,
});
