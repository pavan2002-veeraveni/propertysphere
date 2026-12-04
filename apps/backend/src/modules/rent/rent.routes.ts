import { Router, Request, Response, NextFunction } from 'express';
import { LeaseStatus, RentScheduleStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse } from '../../utils/pagination';
import { assertLeaseReadAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { buildMonthlySchedules } from '../leases/leases.service';

const router = Router();

const generateSchedulesSchema = z.object({
  leaseId: z.string().uuid(),
});

router.get('/schedules', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['dueDate', 'periodStart', 'status']);
    const statusFilter = req.query.status ? String(req.query.status) : undefined;
    const leaseId = req.query.leaseId ? String(req.query.leaseId) : undefined;
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const where = {
      ...(statusFilter ? { status: statusFilter as RentScheduleStatus } : {}),
      ...(leaseId ? { leaseId } : {}),
      ...(isAdmin(req.user!)
        ? {}
        : {
            lease: {
              OR: [
                { primaryTenantId: req.user!.id },
                { ownerId: req.user!.id },
                ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
              ],
            },
          }),
    };

    const [items, total] = await Promise.all([
      prisma.rentSchedule.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          lease: {
            select: {
              id: true,
              leaseNumber: true,
              propertyId: true,
              property: { select: { name: true } },
              unit: { select: { unitNumber: true } },
              primaryTenant: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
      }),
      prisma.rentSchedule.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/schedules',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: generateSchedulesSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, req.body.leaseId);
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);

      const rows = buildMonthlySchedules({
        leaseId: lease.id,
        startDate: lease.startDate,
        endDate: lease.endDate,
        monthlyRent: Number(lease.monthlyRent),
        paymentDueDay: lease.paymentDueDay,
      });

      const created = await prisma.rentSchedule.createMany({ data: rows, skipDuplicates: true });
      const schedules = await prisma.rentSchedule.findMany({
        where: { leaseId: lease.id },
        orderBy: { periodStart: 'asc' },
      });

      res.status(201).json({
        success: true,
        data: { createdCount: created.count, schedules },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/transactions', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req, ['recordedAt']);
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const where = isAdmin(req.user!)
      ? {}
      : {
          lease: {
            OR: [
              { primaryTenantId: req.user!.id },
              { ownerId: req.user!.id },
              ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
            ],
          },
        };

    const [items, total] = await Promise.all([
      prisma.rentTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { recordedAt: 'desc' },
        include: {
          lease: { select: { leaseNumber: true } },
          rentSchedule: { select: { dueDate: true, periodStart: true } },
        },
      }),
      prisma.rentTransaction.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/arrears', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const now = new Date();
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const schedules = await prisma.rentSchedule.findMany({
      where: {
        status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] },
        dueDate: { lt: now },
        ...(isAdmin(req.user!)
          ? {}
          : {
              lease: {
                OR: [
                  { primaryTenantId: req.user!.id },
                  { ownerId: req.user!.id },
                  ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
                ],
              },
            }),
      },
      include: {
        lease: {
          select: {
            id: true,
            leaseNumber: true,
            property: { select: { id: true, name: true } },
            unit: { select: { unitNumber: true } },
            primaryTenant: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    const enriched = schedules.map((s) => {
      const balance = Math.max(0, Number(s.amountDue) + Number(s.lateFee) - Number(s.amountPaid));
      const daysOverdue = Math.max(0, Math.floor((now.getTime() - s.dueDate.getTime()) / (1000 * 60 * 60 * 24)));
      return { ...s, outstandingBalance: Number(balance.toFixed(2)), daysOverdue };
    });

    const totalArrears = enriched.reduce((sum, item) => sum + item.outstandingBalance, 0);

    res.json({
      success: true,
      data: { totalArrears: Number(totalArrears.toFixed(2)), items: enriched },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

export async function runOverdueAndExpiryScan(asOf = new Date()) {
  return prisma.$transaction(async (tx) => {
    const overdueResult = await tx.rentSchedule.updateMany({
      where: {
        status: { in: [RentScheduleStatus.PENDING, RentScheduleStatus.PARTIAL] },
        dueDate: { lt: asOf },
      },
      data: { status: RentScheduleStatus.OVERDUE },
    });

    const expiredResult = await tx.lease.updateMany({
      where: {
        status: LeaseStatus.ACTIVE,
        endDate: { lt: asOf },
        deletedAt: null,
      },
      data: { status: LeaseStatus.EXPIRED },
    });

    return {
      markedOverdueCount: overdueResult.count,
      markedExpiredLeasesCount: expiredResult.count,
    };
  });
}

router.post(
  '/scan-overdue',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const summary = await runOverdueAndExpiryScan();
      res.json({ success: true, data: summary, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
