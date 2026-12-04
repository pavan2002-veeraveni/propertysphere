import { Router, Request, Response, NextFunction } from 'express';
import { MaintenanceCategory, MaintenancePriority, MaintenanceStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { StateMachine } from '../../utils/stateMachine';
import { AuditService } from '../audit/audit.service';
import { enqueueBackgroundJob, QUEUE_NAMES } from '../../jobs/queue';

const router = Router();

const createMaintenanceSchema = z.object({
  unitId: z.string().uuid(),
  leaseId: z.string().uuid().optional(),
  title: z.string().min(4).max(200),
  description: z.string().min(5).max(3000),
  category: z.nativeEnum(MaintenanceCategory).default(MaintenanceCategory.OTHER),
  priority: z.nativeEnum(MaintenancePriority).default(MaintenancePriority.MEDIUM),
  estimatedCost: z.number().nonnegative().optional(),
});

const updateMaintenanceSchema = z.object({
  status: z.nativeEnum(MaintenanceStatus).optional(),
  priority: z.nativeEnum(MaintenancePriority).optional(),
  estimatedCost: z.number().nonnegative().optional(),
  comment: z.string().max(1000).optional(),
});

const assignSchema = z.object({
  assigneeId: z.string().uuid(),
  notes: z.string().max(500).optional(),
});

const completeSchema = z.object({
  actualCost: z.number().nonnegative().optional(),
  comment: z.string().max(1000).optional(),
  vendorName: z.string().max(150).optional(),
  invoiceNumber: z.string().max(80).optional(),
});

const addExpenseSchema = z.object({
  vendorName: z.string().min(2).max(150),
  description: z.string().min(2).max(255),
  amount: z.number().positive(),
  invoiceNumber: z.string().max(80).optional(),
});

async function assertMaintenanceAccess(userId: string, roles: RoleName[], requestId: string) {
  const reqRecord = await prisma.maintenanceRequest.findUnique({
    where: { id: requestId },
    include: { assignments: true, property: { include: { owners: true } } },
  });
  if (!reqRecord) throw new NotFoundError('MaintenanceRequest');

  if (roles.includes(RoleName.ADMIN) || reqRecord.requesterId === userId) {
    return reqRecord;
  }

  const isOwner = reqRecord.property.owners.some((o) => o.ownerId === userId);
  if (isOwner) return reqRecord;

  const isAssignedFacility = reqRecord.assignments.some((a) => a.assigneeId === userId && a.isActive);
  if (isAssignedFacility) return reqRecord;

  throw new ForbiddenError('You are not authorized to access this maintenance request');
}

router.post(
  '/',
  authenticate,
  validate({ body: createMaintenanceSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unit = await prisma.unit.findFirst({ where: { id: req.body.unitId, deletedAt: null } });
      if (!unit) throw new NotFoundError('Unit');

      // Active tenant must have a lease on the unit, or user must own/manage property
      if (!isAdmin(req.user!)) {
        const activeLease = await prisma.lease.findFirst({
          where: { unitId: unit.id, primaryTenantId: req.user!.id, status: 'ACTIVE' },
        });
        if (!activeLease) {
          await assertPropertyManagerAccess(req.user!, unit.propertyId);
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const ticket = await tx.maintenanceRequest.create({
          data: {
            propertyId: unit.propertyId,
            unitId: unit.id,
            leaseId: req.body.leaseId,
            requesterId: req.user!.id,
            title: req.body.title,
            description: req.body.description,
            category: req.body.category,
            priority: req.body.priority,
            estimatedCost: req.body.estimatedCost,
            status: MaintenanceStatus.OPEN,
          },
        });

        await tx.maintenanceUpdate.create({
          data: {
            maintenanceRequestId: ticket.id,
            authorId: req.user!.id,
            newStatus: MaintenanceStatus.OPEN,
            comment: 'Maintenance request opened',
          },
        });

        return ticket;
      });

      res.status(201).json({ success: true, data: created, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'priority', 'status']);
    const statusFilter = req.query.status ? (String(req.query.status) as MaintenanceStatus) : undefined;
    const priorityFilter = req.query.priority ? (String(req.query.priority) as MaintenancePriority) : undefined;

    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const isFacility = req.user!.roles.includes(RoleName.FACILITY_MANAGER);

    const where = {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(priorityFilter ? { priority: priorityFilter } : {}),
      ...(isAdmin(req.user!)
        ? {}
        : {
            OR: [
              { requesterId: req.user!.id },
              ...(isFacility ? [{ assignments: { some: { assigneeId: req.user!.id, isActive: true } } }] : []),
              ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
            ],
          }),
    };

    const [items, total] = await Promise.all([
      prisma.maintenanceRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          property: { select: { id: true, name: true } },
          unit: { select: { id: true, unitNumber: true } },
          requester: { select: { id: true, firstName: true, lastName: true, email: true } },
          assignments: {
            where: { isActive: true },
            include: { assignee: { select: { id: true, firstName: true, lastName: true, email: true } } },
          },
          expenses: true,
        },
      }),
      prisma.maintenanceRequest.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = paramStr(req);
    await assertMaintenanceAccess(req.user!.id, req.user!.roles, id);
    const ticket = await prisma.maintenanceRequest.findUnique({
      where: { id },
      include: {
        property: true,
        unit: true,
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        assignments: { include: { assignee: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        updates: { orderBy: { createdAt: 'asc' }, include: { author: { select: { firstName: true, lastName: true } } } },
        expenses: true,
      },
    });
    res.json({ success: true, data: ticket, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.FACILITY_MANAGER, RoleName.ADMIN),
  validate({ body: updateMaintenanceSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await assertMaintenanceAccess(req.user!.id, req.user!.roles, paramStr(req));

      if (req.body.status && req.body.status !== existing.status) {
        StateMachine.assertMaintenanceTransition(existing.status, req.body.status);
      }

      const updated = await prisma.$transaction(async (tx) => {
        const nextTicket = await tx.maintenanceRequest.update({
          where: { id: existing.id },
          data: {
            ...(req.body.status ? { status: req.body.status } : {}),
            ...(req.body.priority ? { priority: req.body.priority } : {}),
            ...(req.body.estimatedCost !== undefined ? { estimatedCost: req.body.estimatedCost } : {}),
            ...(req.body.status === MaintenanceStatus.COMPLETED ? { completedAt: new Date() } : {}),
          },
        });

        await tx.maintenanceUpdate.create({
          data: {
            maintenanceRequestId: existing.id,
            authorId: req.user!.id,
            previousStatus: existing.status,
            newStatus: nextTicket.status,
            comment: req.body.comment ?? `Updated status to ${nextTicket.status}`,
          },
        });

        return nextTicket;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/assign',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.FACILITY_MANAGER, RoleName.ADMIN),
  validate({ body: assignSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await assertMaintenanceAccess(req.user!.id, req.user!.roles, paramStr(req));
      if (existing.status === MaintenanceStatus.OPEN) {
        StateMachine.assertMaintenanceTransition(existing.status, MaintenanceStatus.ASSIGNED);
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.maintenanceAssignment.updateMany({
          where: { maintenanceRequestId: existing.id, isActive: true },
          data: { isActive: false },
        });

        await tx.maintenanceAssignment.create({
          data: {
            maintenanceRequestId: existing.id,
            assigneeId: req.body.assigneeId,
            assignedBy: req.user!.id,
            notes: req.body.notes,
            isActive: true,
          },
        });

        const nextStatus =
          existing.status === MaintenanceStatus.OPEN ? MaintenanceStatus.ASSIGNED : existing.status;

        const nextTicket = await tx.maintenanceRequest.update({
          where: { id: existing.id },
          data: { status: nextStatus },
        });

        await tx.maintenanceUpdate.create({
          data: {
            maintenanceRequestId: existing.id,
            authorId: req.user!.id,
            previousStatus: existing.status,
            newStatus: nextStatus,
            comment: req.body.notes ?? 'Assigned to facility specialist',
          },
        });

        return nextTicket;
      });

      await enqueueBackgroundJob({
        queueName: QUEUE_NAMES.NOTIFICATIONS,
        jobName: 'maintenance-assigned',
        idempotencyKey: `maint-assign:${existing.id}:${req.body.assigneeId}`,
        payload: {
          userId: req.body.assigneeId,
          title: 'Maintenance Work Assigned',
          message: `You have been assigned ticket: ${existing.title}`,
          type: 'MAINTENANCE',
        },
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/complete',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.FACILITY_MANAGER, RoleName.ADMIN),
  validate({ body: completeSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await assertMaintenanceAccess(req.user!.id, req.user!.roles, paramStr(req));
      StateMachine.assertMaintenanceTransition(existing.status, MaintenanceStatus.COMPLETED);

      const updated = await prisma.$transaction(async (tx) => {
        const nextTicket = await tx.maintenanceRequest.update({
          where: { id: existing.id },
          data: {
            status: MaintenanceStatus.COMPLETED,
            actualCost: req.body.actualCost ?? existing.actualCost,
            completedAt: new Date(),
          },
        });

        if (req.body.actualCost && req.body.actualCost > 0) {
          await tx.maintenanceExpense.create({
            data: {
              maintenanceRequestId: existing.id,
              vendorName: req.body.vendorName ?? 'Internal Facility Operations',
              description: req.body.comment ?? existing.title,
              amount: req.body.actualCost,
              invoiceNumber: req.body.invoiceNumber,
            },
          });
        }

        await tx.maintenanceUpdate.create({
          data: {
            maintenanceRequestId: existing.id,
            authorId: req.user!.id,
            previousStatus: existing.status,
            newStatus: MaintenanceStatus.COMPLETED,
            comment: req.body.comment ?? 'Work completed and verified',
          },
        });

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'MAINTENANCE_COMPLETED',
            entityType: 'MaintenanceRequest',
            entityId: existing.id,
            requestId: req.requestId,
            after: { actualCost: nextTicket.actualCost },
          },
          tx,
        );

        return nextTicket;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/expenses',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.FACILITY_MANAGER, RoleName.ADMIN),
  validate({ body: addExpenseSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await assertMaintenanceAccess(req.user!.id, req.user!.roles, paramStr(req));
      const result = await prisma.$transaction(async (tx) => {
        const expense = await tx.maintenanceExpense.create({
          data: {
            maintenanceRequestId: existing.id,
            vendorName: req.body.vendorName,
            description: req.body.description,
            amount: req.body.amount,
            invoiceNumber: req.body.invoiceNumber,
          },
        });
        const agg = await tx.maintenanceExpense.aggregate({
          where: { maintenanceRequestId: existing.id },
          _sum: { amount: true },
        });
        await tx.maintenanceRequest.update({
          where: { id: existing.id },
          data: { actualCost: agg._sum.amount ?? req.body.amount },
        });
        return expense;
      });
      res.status(201).json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
