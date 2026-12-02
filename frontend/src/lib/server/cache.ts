// ---------------------------------------------------------------------------
// Short-TTL in-memory read cache.
//
// Every Diana RPC round trip costs ~1.2s (the node serialises requests), so
// read-heavy endpoints cache their assembled views briefly. The cache is
// invalidated by every successful transaction (see actions.ts), so a read
// after a write is always fresh. Read responses are never claimed to be
// real-time beyond what the page already discloses.
// ---------------------------------------------------------------------------

type Entry = { value: unknown; savedAt: number };

const store = new Map<string, Entry>();

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.savedAt < ttlMs) return hit.value as T;
  const value = await load();
  store.set(key, { value, savedAt: Date.now() });
  return value;
}

/** Drop every cache entry whose key starts with the given prefix. */
export function invalidate(prefix: string): void {
  for (const k of [...store.keys()]) {
    if (k.startsWith(prefix)) store.delete(k);
  }
}
