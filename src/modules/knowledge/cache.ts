import "server-only";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 60_000;
const MAX_ENTRIES = 200;

class BoundedTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly ttlMs: number = DEFAULT_TTL_MS,
    private readonly maxEntries: number = MAX_ENTRIES,
  ) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, customTtlMs?: number): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + (customTtlMs ?? this.ttlMs),
    });
  }

  deleteByPrefix(prefix: string): void {
    for (const key of Array.from(this.store.keys())) {
      if (key === prefix || key.startsWith(`${prefix}:`)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

const globalForKnowledgeCache = globalThis as unknown as {
  __amosBusinessProfileCache?: BoundedTtlCache<unknown>;
  __amosLearningMemoryCache?: BoundedTtlCache<string>;
};

const businessProfileCache =
  globalForKnowledgeCache.__amosBusinessProfileCache ??
  (globalForKnowledgeCache.__amosBusinessProfileCache =
    new BoundedTtlCache<unknown>(60_000, 100));
const learningMemoryCache =
  globalForKnowledgeCache.__amosLearningMemoryCache ??
  (globalForKnowledgeCache.__amosLearningMemoryCache =
    new BoundedTtlCache<string>(45_000, 300));

export function getCachedBusinessProfile<T>(workspaceId: string): T | undefined {
  return businessProfileCache.get(workspaceId) as T | undefined;
}

export function setCachedBusinessProfile<T>(workspaceId: string, value: T): void {
  businessProfileCache.set(workspaceId, value);
}

export function getCachedLearningMemory(
  workspaceId: string,
  agentId: string,
  department: string,
): string | undefined {
  return learningMemoryCache.get(`${workspaceId}:${agentId}:${department}`);
}

export function setCachedLearningMemory(
  workspaceId: string,
  agentId: string,
  department: string,
  value: string,
): void {
  learningMemoryCache.set(`${workspaceId}:${agentId}:${department}`, value);
}

/**
 * Invalidates all cached Business Profile and Learning Memory entries
 * for a workspace whenever knowledge, profile, or evaluations are mutated.
 */
export function invalidateWorkspaceKnowledgeCache(workspaceId: string): void {
  businessProfileCache.deleteByPrefix(workspaceId);
  learningMemoryCache.deleteByPrefix(workspaceId);
}

export function clearAllKnowledgeCaches(): void {
  businessProfileCache.clear();
  learningMemoryCache.clear();
}
