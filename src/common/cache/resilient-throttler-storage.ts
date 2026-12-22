import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import {
  ThrottlerStorageService,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { redis } from './redis';

/**
 * Rate-limit counters shared by all API instances through Redis. While Redis
 * is unreachable each instance counts in memory, so an outage neither turns
 * limits off nor takes the API down.
 */
export class ResilientThrottlerStorage implements ThrottlerStorage {
  private readonly shared: ThrottlerStorageRedisService;
  private readonly local = new ThrottlerStorageService();

  constructor(client: NonNullable<ReturnType<typeof redis>>) {
    this.shared = new ThrottlerStorageRedisService(client);
  }

  async increment(
    ...args: Parameters<ThrottlerStorage['increment']>
  ): ReturnType<ThrottlerStorage['increment']> {
    try {
      return await this.shared.increment(...args);
    } catch {
      return this.local.increment(...args);
    }
  }
}

export const sharedThrottlerStorage = () => {
  const client = redis();
  return client ? new ResilientThrottlerStorage(client) : undefined;
};
