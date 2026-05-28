const CACHE_PREFIX = "coachpro_cache_";

type CacheEnvelope<T> = {
  ts: number;
  data: T;
};

export const clientCacheKey = (scope: string, userId?: string): string =>
  userId ? `${scope}:${userId}` : scope;

export const readClientCache = <T>(
  key: string,
  maxAgeMs: number,
): T | null => {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.ts !== "number") {
      window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
      return null;
    }

    if (Date.now() - parsed.ts > maxAgeMs) {
      window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
      return null;
    }

    return parsed.data;
  } catch {
    return null;
  }
};

export const writeClientCache = <T>(key: string, data: T): void => {
  if (typeof window === "undefined") return;

  try {
    const envelope: CacheEnvelope<T> = { ts: Date.now(), data };
    window.localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(envelope));
  } catch {
    /* quota exceeded — ignore */
  }
};

export const removeClientCache = (key: string): void => {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(`${CACHE_PREFIX}${key}`);
};

export const clearUserClientCache = (userId: string): void => {
  if (typeof window === "undefined") return;

  const suffix = `:${userId}`;
  for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
    const storageKey = window.localStorage.key(i);
    if (!storageKey?.startsWith(CACHE_PREFIX)) continue;
    if (storageKey.endsWith(suffix)) {
      window.localStorage.removeItem(storageKey);
    }
  }
};
