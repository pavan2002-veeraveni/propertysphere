import { Router, Request, Response, NextFunction } from 'express';
import { RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertLeaseReadAccess, assertPropertyManagerAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { NotFoundError } from '../../utils/errors';
import { LeasesService } from './leases.service';

const router = Router();

const createLeaseSchema = z.object({
  unitId: z.string().uuid(),
  applicationId: z.string().uuid().optional(),
  primaryTenantId: z.string().uuid().optional(),
  startDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid startDate'),
  endDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid endDate'),
  monthlyRent: z.number().positive(),
  securityDeposit: z.number().nonnegative(),
  paymentDueDay: z.number().int().min(1).max(28).default(1),
  lateFeeAmount: z.number().nonnegative().default(50),
  termsSummary: z.string().max(4000).optional(),
});

const renewLeaseSchema = z.object({
  newStartDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid newStartDate'),
  newEndDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid newEndDate'),
  newMonthlyRent: z.number().positive(),
  notes: z.string().max(2000).optional(),
});

const terminateSchema = z.object({
  reason: z.string().min(3).max(500),
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  validate({ body: createLeaseSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unit = await prisma.unit.findFirst({ where: { id: req.body.unitId, deletedAt: null } });
      if (!unit) throw new NotFoundError('Unit');
      await assertPropertyManagerAccess(req.user!, unit.propertyId);

      const lease = await LeasesService.createDraftLease({
        ...req.body,
        startDate: new Date(req.body.startDate),
        endDate: new Date(req.body.endDate),
        actorId: req.user!.id,
        requestId: req.requestId,
      });
      res.status(201).json({ success: true, data: lease, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'startDate', 'endDate', 'status']);
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const where = isAdmin(req.user!)
      ? { deletedAt: null }
      : {
          deletedAt: null,
          OR: [
            { primaryTenantId: req.user!.id },
            { ownerId: req.user!.id },
            ...(propertyIds && propertyIds.length > 0 ? [{ propertyId: { in: propertyIds } }] : []),
          ],
        };

    const [items, total] = await Promise.all([
      prisma.lease.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          property: { select: { id: true, name: true, city: true, state: true } },
          unit: { select: { id: true, unitNumber: true } },
          primaryTenant: { select: { id: true, firstName: true, lastName: true, email: true } },
          owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.lease.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = paramStr(req);
    await assertLeaseReadAccess(req.user!, id);
    const lease = await prisma.lease.findUnique({
      where: { id },
      include: {
        property: true,
        unit: true,
        primaryTenant: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        occupants: true,
        events: { orderBy: { createdAt: 'asc' } },
        rentSchedules: { orderBy: { periodStart: 'asc' } },
        deposits: true,
      },
    });
    res.json({ success: true, data: lease, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/submit-approval',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, paramStr(req));
      await assertPropertyManagerAccess(req.user!, lease.propertyId);
      const updated = await LeasesService.submitForApproval(lease.id, req.user!.id);
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/send-signature',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, paramStr(req));
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);
      const result = await LeasesService.sendForSignature(lease.id, req.user!.id);
      res.json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/activate',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, paramStr(req));
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);
      const updated = await LeasesService.activateLease(lease.id, req.user!.id, req.requestId);
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/renew',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: renewLeaseSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, paramStr(req));
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);
      const result = await LeasesService.renewLease(
        lease.id,
        {
          newStartDate: new Date(req.body.newStartDate),
          newEndDate: new Date(req.body.newEndDate),
          newMonthlyRent: req.body.newMonthlyRent,
          notes: req.body.notes,
        },
        req.user!.id,
        req.requestId,
      );
      res.status(201).json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/terminate',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: terminateSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, paramStr(req));
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);
      const updated = await LeasesService.terminateLease(lease.id, req.body.reason, req.user!.id, req.requestId);
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
