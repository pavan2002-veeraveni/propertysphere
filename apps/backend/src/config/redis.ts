import Redis from 'ioredis';
import { env } from './env';
import { logger } from '../utils/logger';

let redisClient: Redis | null = null;

export function getRedisClient(): Redis | null {
  const isLocalRedisOnVercel =
    process.env.VERCEL === '1' &&
    (env.REDIS_URL.includes('localhost') || env.REDIS_URL.includes('127.0.0.1'));
  if (env.NODE_ENV === 'test' || isLocalRedisOnVercel) {
    return null;
  }
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 200, 2000);
      },
    });
    redisClient.on('error', (err) => {
      logger.warn({ err: err.message }, 'Redis connection unavailable (running in degraded/non-queued mode)');
    });
  }
  return redisClient;
}
