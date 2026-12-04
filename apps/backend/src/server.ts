import express from 'express';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { getRedisClient } from './config/redis';
import { logger } from './utils/logger';

const app: express.Express = createApp();

if (process.env.VERCEL !== '1') {
  const server = app.listen(env.BACKEND_PORT, () => {
    logger.info(
      { port: env.BACKEND_PORT, env: env.NODE_ENV, apiPrefix: env.API_PREFIX },
      'PropertySphere Core Backend listening',
    );
  });

  async function shutdown(signal: string) {
    logger.info({ signal }, 'Shutting down PropertySphere backend gracefully...');
    server.close(async () => {
      await prisma.$disconnect();
      const redis = getRedisClient();
      if (redis) {
        await redis.quit().catch(() => {});
      }
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

export default app;
