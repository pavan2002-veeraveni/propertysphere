import { LeaseStatus, Prisma, RoleName } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { ConflictError, NotFoundError, UnprocessableError } from '../../utils/errors';
import { StateMachine } from '../../utils/stateMachine';
import { AuditService } from '../audit/audit.service';
import { EsignAdapter } from '../../integrations';
import { enqueueBackgroundJob, QUEUE_NAMES } from '../../jobs/queue';

export function buildMonthlySchedules(params: {
  leaseId: string;
  startDate: Date;
  endDate: Date;
  monthlyRent: number;
  paymentDueDay: number;
}) {
  const schedules: Array<{
    leaseId: string;
    periodStart: Date;
    periodEnd: Date;
    dueDate: Date;
    amountDue: number;
    amountPaid: number;
    status: 'PENDING';
  }> = [];

  const start = new Date(Date.UTC(params.startDate.getUTCFullYear(), params.startDate.getUTCMonth(), 1));
  const end = new Date(Date.UTC(params.endDate.getUTCFullYear(), params.endDate.getUTCMonth(), 1));

  let cursor = new Date(start);
  while (cursor <= end) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const periodStart = new Date(Date.UTC(year, month, 1));
    const periodEnd = new Date(Date.UTC(year, month + 1, 0));
    const clampedDueDay = Math.min(params.paymentDueDay, periodEnd.getUTCDate());
    const dueDate = new Date(Date.UTC(year, month, clampedDueDay));

    schedules.push({
      leaseId: params.leaseId,
      periodStart,
      periodEnd,
      dueDate,
      amountDue: params.monthlyRent,
      amountPaid: 0,
      status: 'PENDING',
    });

    cursor = new Date(Date.UTC(year, month + 1, 1));
  }

  return schedules;
}

export const LeasesService = {
  async createDraftLease(input: {
    unitId: string;
    applicationId?: string;
    primaryTenantId?: string;
    startDate: Date;
    endDate: Date;
    monthlyRent: number;
    securityDeposit: number;
    paymentDueDay: number;
    lateFeeAmount: number;
    termsSummary?: string;
    actorId: string;
    requestId?: string;
  }) {
    if (input.endDate <= input.startDate) {
      throw new UnprocessableError('Lease end date must be after start date');
    }

    const unit = await prisma.unit.findFirst({
      where: { id: input.unitId, deletedAt: null },
      include: { property: { include: { owners: true } } },
    });
    if (!unit) throw new NotFoundError('Unit');

    let primaryTenantId = input.primaryTenantId;
    if (input.applicationId) {
      const app = await prisma.application.findUnique({ where: { id: input.applicationId } });
      if (!app) throw new NotFoundError('Application');
      if (app.status !== 'APPROVED') {
        throw new UnprocessableError('A lease can only be prepared from an APPROVED application');
      }
      if (app.unitId !== unit.id) {
        throw new UnprocessableError('Application unit does not match requested lease unit');
      }
      primaryTenantId = app.applicantId;
    }

    if (!primaryTenantId) {
      throw new UnprocessableError('primaryTenantId or approved applicationId is required');
    }

    const ownerId = unit.property.owners.find((o) => o.isPrimary)?.ownerId ?? unit.property.owners[0]?.ownerId ?? input.actorId;
    const leaseNumber = `PS-${new Date().getUTCFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    return prisma.$transaction(async (tx) => {
      const lease = await tx.lease.create({
        data: {
          unitId: unit.id,
          propertyId: unit.propertyId,
          applicationId: input.applicationId,
          primaryTenantId,
          ownerId,
          leaseNumber,
          startDate: input.startDate,
          endDate: input.endDate,
          monthlyRent: input.monthlyRent,
          securityDeposit: input.securityDeposit,
          paymentDueDay: input.paymentDueDay,
          lateFeeAmount: input.lateFeeAmount,
          status: LeaseStatus.DRAFT,
          termsSummary: input.termsSummary,
        },
      });

      await tx.leaseEvent.create({
        data: {
          leaseId: lease.id,
          toStatus: LeaseStatus.DRAFT,
          actorId: input.actorId,
          description: 'Draft lease prepared',
        },
      });

      await AuditService.log(
        {
          actorId: input.actorId,
          action: 'LEASE_DRAFT_CREATED',
          entityType: 'Lease',
          entityId: lease.id,
          requestId: input.requestId,
          after: { leaseNumber: lease.leaseNumber, status: lease.status },
        },
        tx,
      );

      return lease;
    });
  },

  async submitForApproval(leaseId: string, actorId: string) {
    const lease = await prisma.lease.findFirst({ where: { id: leaseId, deletedAt: null } });
    if (!lease) throw new NotFoundError('Lease');

    StateMachine.assertLeaseTransition(lease.status, LeaseStatus.PENDING_APPROVAL);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.lease.update({
        where: { id: lease.id },
        data: { status: LeaseStatus.PENDING_APPROVAL },
      });
      await tx.leaseEvent.create({
        data: {
          leaseId: lease.id,
          fromStatus: lease.status,
          toStatus: LeaseStatus.PENDING_APPROVAL,
          actorId,
          description: 'Lease submitted for owner approval',
        },
      });
      return updated;
    });
  },

  async sendForSignature(leaseId: string, actorId: string) {
    const lease = await prisma.lease.findFirst({
      where: { id: leaseId, deletedAt: null },
      include: { primaryTenant: true },
    });
    if (!lease) throw new NotFoundError('Lease');

    StateMachine.assertLeaseTransition(lease.status, LeaseStatus.PENDING_SIGNATURE);

    const envelope = await EsignAdapter.createSandboxEnvelope(lease.leaseNumber, lease.primaryTenant.email);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.lease.update({
        where: { id: lease.id },
        data: {
          status: LeaseStatus.PENDING_SIGNATURE,
          esignEnvelopeId: envelope.envelopeId,
        },
      });
      await tx.leaseEvent.create({
        data: {
          leaseId: lease.id,
          fromStatus: lease.status,
          toStatus: LeaseStatus.PENDING_SIGNATURE,
          actorId,
          description: `Sent for sandbox e-signature (${envelope.envelopeId})`,
          metadata: { envelopeId: envelope.envelopeId, isSandbox: true },
        },
      });
      return next;
    });

    await enqueueBackgroundJob({
      queueName: QUEUE_NAMES.NOTIFICATIONS,
      jobName: 'lease-signature-requested',
      idempotencyKey: `lease-sign:${lease.id}:${envelope.envelopeId}`,
      payload: {
        userId: lease.primaryTenantId,
        title: 'Lease Ready for Signature',
        message: `Lease ${lease.leaseNumber} is ready for sandbox e-signature.`,
        type: 'LEASE',
      },
    });

    return { lease: updated, esign: envelope };
  },

  async activateLease(leaseId: string, actorId: string, requestId?: string) {
    const result = await prisma.$transaction(
      async (tx) => {
        // Lock the target unit row to prevent concurrent activation race conditions
        const lease = await tx.lease.findFirst({
          where: { id: leaseId, deletedAt: null },
        });
        if (!lease) throw new NotFoundError('Lease');

        // Explicit state check: MUST be in PENDING_SIGNATURE (approval + contract step required)
        StateMachine.assertLeaseTransition(lease.status, LeaseStatus.ACTIVE);

        await tx.$executeRaw`SELECT id FROM units WHERE id = ${lease.unitId}::uuid FOR UPDATE`;

        // Transactional overlap check
        const overlapping = await tx.lease.findFirst({
          where: {
            unitId: lease.unitId,
            id: { not: lease.id },
            status: LeaseStatus.ACTIVE,
            deletedAt: null,
            AND: [
              { startDate: { lte: lease.endDate } },
              { endDate: { gte: lease.startDate } },
            ],
          },
        });

        if (overlapping) {
          throw new ConflictError(
            `Unit already has an overlapping active lease (${overlapping.leaseNumber}) for this date range`,
          );
        }

        const signedAt = lease.signedAt ?? new Date();
        const activatedAt = new Date();

        const updatedLease = await tx.lease.update({
          where: { id: lease.id },
          data: {
            status: LeaseStatus.ACTIVE,
            signedAt,
            activatedAt,
          },
        });

        await tx.unit.update({
          where: { id: lease.unitId },
          data: { status: 'OCCUPIED' },
        });

        await tx.listing.updateMany({
          where: { unitId: lease.unitId, status: 'PUBLISHED', deletedAt: null },
          data: { status: 'LEASED' },
        });

        // Generate monthly rent schedules
        const existingSchedules = await tx.rentSchedule.count({ where: { leaseId: lease.id } });
        if (existingSchedules === 0) {
          const scheduleRows = buildMonthlySchedules({
            leaseId: lease.id,
            startDate: lease.startDate,
            endDate: lease.endDate,
            monthlyRent: Number(lease.monthlyRent),
            paymentDueDay: lease.paymentDueDay,
          });
          await tx.rentSchedule.createMany({ data: scheduleRows, skipDuplicates: true });
        }

        // Ensure security deposit record exists
        const existingDeposit = await tx.deposit.findFirst({ where: { leaseId: lease.id } });
        if (!existingDeposit && Number(lease.securityDeposit) > 0) {
          const dep = await tx.deposit.create({
            data: {
              leaseId: lease.id,
              tenantId: lease.primaryTenantId,
              amountHeld: lease.securityDeposit,
              status: 'HELD',
              heldAt: activatedAt,
            },
          });
          await tx.depositTransaction.create({
            data: {
              depositId: dep.id,
              amount: lease.securityDeposit,
              transactionType: 'HOLD',
              reason: 'Initial lease security deposit held on activation',
              actorId,
            },
          });
        }

        // Grant ACTIVE_TENANT role to primary tenant
        const activeTenantRole = await tx.role.findUnique({ where: { name: RoleName.ACTIVE_TENANT } });
        if (activeTenantRole) {
          await tx.userRole.upsert({
            where: { userId_roleId: { userId: lease.primaryTenantId, roleId: activeTenantRole.id } },
            update: {},
            create: { userId: lease.primaryTenantId, roleId: activeTenantRole.id },
          });
        }

        await tx.leaseEvent.create({
          data: {
            leaseId: lease.id,
            fromStatus: lease.status,
            toStatus: LeaseStatus.ACTIVE,
            actorId,
            description: 'Lease activated, unit marked OCCUPIED, rent schedules generated',
          },
        });

        await AuditService.log(
          {
            actorId,
            action: 'LEASE_ACTIVATED',
            entityType: 'Lease',
            entityId: lease.id,
            requestId,
            after: { status: LeaseStatus.ACTIVE, unitId: lease.unitId },
          },
          tx,
        );

        return updatedLease;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await enqueueBackgroundJob({
      queueName: QUEUE_NAMES.NOTIFICATIONS,
      jobName: 'lease-activated',
      idempotencyKey: `lease-activated:${result.id}`,
      payload: {
        userId: result.primaryTenantId,
        title: 'Lease Activated',
        message: `Your lease ${result.leaseNumber} is now ACTIVE and rent schedules have been generated.`,
        type: 'LEASE',
      },
    });

    return result;
  },

  async renewLease(
    leaseId: string,
    input: { newStartDate: Date; newEndDate: Date; newMonthlyRent: number; notes?: string },
    actorId: string,
    requestId?: string,
  ) {
    if (input.newEndDate <= input.newStartDate) {
      throw new UnprocessableError('Renewal end date must be after renewal start date');
    }

    return prisma.$transaction(async (tx) => {
      const original = await tx.lease.findFirst({ where: { id: leaseId, deletedAt: null } });
      if (!original) throw new NotFoundError('Lease');

      StateMachine.assertLeaseTransition(original.status, LeaseStatus.RENEWED);

      const newLeaseNumber = `PS-${new Date().getUTCFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
      const renewed = await tx.lease.create({
        data: {
          unitId: original.unitId,
          propertyId: original.propertyId,
          primaryTenantId: original.primaryTenantId,
          ownerId: original.ownerId,
          leaseNumber: newLeaseNumber,
          startDate: input.newStartDate,
          endDate: input.newEndDate,
          monthlyRent: input.newMonthlyRent,
          securityDeposit: original.securityDeposit,
          paymentDueDay: original.paymentDueDay,
          lateFeeAmount: original.lateFeeAmount,
          status: LeaseStatus.PENDING_SIGNATURE,
          termsSummary: input.notes ?? `Renewal of lease ${original.leaseNumber}`,
        },
      });

      await tx.leaseRenewal.create({
        data: {
          originalLeaseId: original.id,
          renewedLeaseId: renewed.id,
          previousRent: original.monthlyRent,
          newRent: input.newMonthlyRent,
          newStartDate: input.newStartDate,
          newEndDate: input.newEndDate,
          notes: input.notes,
        },
      });

      await tx.lease.update({
        where: { id: original.id },
        data: { status: LeaseStatus.RENEWED },
      });

      await tx.leaseEvent.create({
        data: {
          leaseId: original.id,
          fromStatus: original.status,
          toStatus: LeaseStatus.RENEWED,
          actorId,
          description: `Renewed into ${renewed.leaseNumber}`,
        },
      });

      await AuditService.log(
        {
          actorId,
          action: 'LEASE_RENEWED',
          entityType: 'Lease',
          entityId: original.id,
          requestId,
          after: { renewedLeaseId: renewed.id, newMonthlyRent: input.newMonthlyRent },
        },
        tx,
      );

      return { originalLeaseId: original.id, renewedLease: renewed };
    });
  },

  async terminateLease(leaseId: string, reason: string, actorId: string, requestId?: string) {
    return prisma.$transaction(async (tx) => {
      const lease = await tx.lease.findFirst({ where: { id: leaseId, deletedAt: null } });
      if (!lease) throw new NotFoundError('Lease');

      StateMachine.assertLeaseTransition(lease.status, LeaseStatus.TERMINATED);

      const updated = await tx.lease.update({
        where: { id: lease.id },
        data: {
          status: LeaseStatus.TERMINATED,
          terminatedAt: new Date(),
          terminationReason: reason,
        },
      });

      await tx.unit.update({
        where: { id: lease.unitId },
        data: { status: 'AVAILABLE' },
      });

      await tx.leaseEvent.create({
        data: {
          leaseId: lease.id,
          fromStatus: lease.status,
          toStatus: LeaseStatus.TERMINATED,
          actorId,
          description: `Lease terminated: ${reason}`,
        },
      });

      await AuditService.log(
        {
          actorId,
          action: 'LEASE_TERMINATED',
          entityType: 'Lease',
          entityId: lease.id,
          requestId,
          after: { reason },
        },
        tx,
      );

      return updated;
    });
  },
};
