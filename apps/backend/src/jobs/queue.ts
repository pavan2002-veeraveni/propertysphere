import { Queue } from 'bullmq';
import { prisma } from '../config/prisma';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { NotificationAdapters } from '../integrations';

export const QUEUE_NAMES = {
  NOTIFICATIONS: 'notifications',
  REMINDERS: 'reminders',
  ANALYTICS: 'analytics',
  DOCUMENTS: 'documents',
  DEAD_LETTER: 'dead-letter',
} as const;

export type JobPayload = Record<string, unknown>;

const queues = new Map<string, Queue>();

function getQueue(name: string): Queue | null {
  const redis = getRedisClient();
  if (!redis) return null;

  if (!queues.has(name)) {
    const q = new Queue(name, {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: false,
      },
    });
    queues.set(name, q);
  }
  return queues.get(name)!;
}

export async function enqueueBackgroundJob(params: {
  queueName: string;
  jobName: string;
  idempotencyKey: string;
  payload: JobPayload;
}): Promise<{ queued: boolean; jobId: string }> {
  const existing = await prisma.backgroundJobLog.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existing) {
    return { queued: false, jobId: existing.jobId };
  }

  const jobId = `${params.jobName}:${params.idempotencyKey}`;

  await prisma.backgroundJobLog.create({
    data: {
      queueName: params.queueName,
      jobId,
      jobName: params.jobName,
      idempotencyKey: params.idempotencyKey,
      status: 'QUEUED',
      payload: params.payload as object,
    },
  });

  const q = getQueue(params.queueName);
  if (q) {
    try {
      await q.add(params.jobName, { ...params.payload, idempotencyKey: params.idempotencyKey }, { jobId });
      return { queued: true, jobId };
    } catch (err) {
      logger.warn({ err, jobId }, 'Redis queue unavailable; falling back to inline safe execution');
    }
  }

  // Safe inline execution for notification jobs when Redis is offline in local/test runs
  if (params.queueName === QUEUE_NAMES.NOTIFICATIONS && typeof params.payload.userId === 'string') {
    await prisma.notification.create({
      data: {
        userId: params.payload.userId,
        title: String(params.payload.title ?? 'Notification'),
        message: String(params.payload.message ?? ''),
        type: String(params.payload.type ?? 'SYSTEM'),
        channel: 'IN_APP',
      },
    });
    if (typeof params.payload.email === 'string') {
      await NotificationAdapters.sendEmail(
        params.payload.email,
        String(params.payload.title ?? 'PropertySphere Alert'),
        String(params.payload.message ?? ''),
      );
    }
    await prisma.backgroundJobLog.update({
      where: { idempotencyKey: params.idempotencyKey },
      data: { status: 'COMPLETED', attempts: 1, processedAt: new Date() },
    });
  }

  return { queued: true, jobId };
}
