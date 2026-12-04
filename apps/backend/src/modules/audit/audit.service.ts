import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  requestId?: string;
  ipAddress?: string;
  before?: unknown;
  after?: unknown;
}

export const AuditService = {
  async log(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? prisma;
    await client.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        requestId: entry.requestId,
        ipAddress: entry.ipAddress,
        before: entry.before ? (entry.before as Prisma.InputJsonValue) : undefined,
        after: entry.after ? (entry.after as Prisma.InputJsonValue) : undefined,
      },
    });
  },
};
