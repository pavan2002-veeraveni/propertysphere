import { Job, Worker } from 'bullmq';
import { prisma } from '../config/prisma';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { NotificationAdapters } from '../integrations';
import { QUEUE_NAMES } from './queue';
import { runOverdueAndExpiryScan } from '../modules/rent/rent.routes';

async function processNotificationJob(job: Job) {
  const { userId, title, message, type, email, idempotencyKey } = job.data as {
    userId?: string;
    title?: string;
    message?: string;
    type?: string;
    email?: string;
    idempotencyKey?: string;
  };

  if (userId) {
    await prisma.notification.create({
      data: {
        userId,
        title: title ?? 'PropertySphere Update',
        message: message ?? '',
        type: type ?? 'SYSTEM',
        channel: 'IN_APP',
      },
    });
  }

  if (email) {
    await NotificationAdapters.sendEmail(email, title ?? 'PropertySphere Update', message ?? '');
  }

  if (idempotencyKey) {
    await prisma.backgroundJobLog.updateMany({
      where: { idempotencyKey },
      data: { status: 'COMPLETED', attempts: job.attemptsMade + 1, processedAt: new Date() },
    });
  }
}

async function processReminderJob(job: Job) {
  const { idempotencyKey } = job.data as { idempotencyKey?: string };
  logger.info({ jobName: job.name, jobId: job.id }, 'Processing scheduled reminder job');

  if (job.name === 'rent-overdue-scan') {
    const summary = await runOverdueAndExpiryScan();
    logger.info(summary, 'Completed overdue rent & lease expiry scan');
  }

  if (idempotencyKey) {
    await prisma.backgroundJobLog.updateMany({
      where: { idempotencyKey },
      data: { status: 'COMPLETED', attempts: job.attemptsMade + 1, processedAt: new Date() },
    });
  }
}

async function handleJobFailure(job: Job | undefined, err: Error) {
  if (!job) return;
  const { idempotencyKey } = job.data as { idempotencyKey?: string };
  const isExhausted = job.attemptsMade >= (job.opts.attempts ?? 3);

  logger.error({ jobId: job.id, jobName: job.name, err: err.message, isExhausted }, 'Background job failed');

  if (idempotencyKey) {
    await prisma.backgroundJobLog.updateMany({
      where: { idempotencyKey },
      data: {
        status: isExhausted ? 'DEAD_LETTER' : 'FAILED',
        attempts: job.attemptsMade,
        errorMessage: err.message,
      },
    });
  }
}

export function startWorkers() {
  const redis = getRedisClient();
  if (!redis) {
    logger.warn('Redis client unavailable; workers not started');
    return [];
  }

  const workers = [
    new Worker(QUEUE_NAMES.NOTIFICATIONS, processNotificationJob, { connection: redis }),
    new Worker(QUEUE_NAMES.REMINDERS, processReminderJob, { connection: redis }),
  ];

  for (const w of workers) {
    w.on('failed', handleJobFailure);
  }

  const shutdown = async () => {
    logger.info('Shutting down BullMQ workers gracefully...');
    await Promise.all(workers.map((w) => w.close()));
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  logger.info('PropertySphere BullMQ workers started');
  return workers;
}

if (require.main === module) {
  startWorkers();
}
