import Redis from 'ioredis';

let client: Redis | undefined;

/** Shared connection when REDIS_URL is set; undefined on a single server without Redis. */
export function redis(): Redis | undefined {
  if (!process.env.REDIS_URL || process.env.SKIP_PRISMA_CONNECT === 'true')
    return undefined;
  client ??= new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 5_000,
  }).on('error', () => undefined);
  return client;
}

/**
 * `load()`, remembered in Redis for `ttlSeconds`. Without Redis, or while it
 * is down, it simply loads: the cache is never needed for correctness.
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<T> {
  const store = redis();
  if (!store) return load();
  const hit = await store.get(`cache:${key}`).catch(() => null);
  if (hit) return JSON.parse(hit) as T;
  const value = await load();
  await store
    .set(`cache:${key}`, JSON.stringify(value), 'EX', ttlSeconds)
    .catch(() => undefined);
  return value;
}
