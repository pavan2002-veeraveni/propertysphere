import { Router, Request, Response, NextFunction } from 'express';
import { RoleName, UnitStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { assertPropertyManagerAccess, assertPropertyOwnerOrAdmin } from '../../utils/authorization';
import { NotFoundError } from '../../utils/errors';
import { paramStr } from '../../utils/pagination';
import { AuditService } from '../audit/audit.service';

const router = Router();

const createUnitSchema = z.object({
  unitNumber: z.string().min(1).max(50),
  floor: z.number().int().min(-5).max(200).default(1),
  bedrooms: z.number().int().min(0).max(20).default(1),
  bathrooms: z.number().min(0.5).max(20).default(1),
  areaSqft: z.number().int().positive(),
  baseRent: z.number().nonnegative(),
  securityDepositAmount: z.number().nonnegative(),
  status: z.nativeEnum(UnitStatus).default(UnitStatus.AVAILABLE),
  description: z.string().max(2000).optional(),
});

const updateUnitSchema = createUnitSchema.partial();

router.post(
  '/properties/:propertyId/units',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: createUnitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const property = await prisma.property.findFirst({ where: { id: paramStr(req, 'propertyId'), deletedAt: null } });
      if (!property) throw new NotFoundError('Property');

      await assertPropertyOwnerOrAdmin(req.user!, property.id);

      const unit = await prisma.unit.create({
        data: {
          ...req.body,
          propertyId: property.id,
        },
      });

      await AuditService.log({
        actorId: req.user!.id,
        action: 'UNIT_CREATED',
        entityType: 'Unit',
        entityId: unit.id,
        requestId: req.requestId,
        after: { propertyId: property.id, unitNumber: unit.unitNumber },
      });

      res.status(201).json({ success: true, data: unit, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/properties/:propertyId/units', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findFirst({ where: { id: paramStr(req, 'propertyId'), deletedAt: null } });
    if (!property) throw new NotFoundError('Property');

    if (!req.user!.roles.includes(RoleName.FACILITY_MANAGER)) {
      await assertPropertyManagerAccess(req.user!, property.id);
    }

    const units = await prisma.unit.findMany({
      where: { propertyId: property.id, deletedAt: null },
      orderBy: { unitNumber: 'asc' },
    });

    res.json({ success: true, data: units, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/units/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const unit = await prisma.unit.findFirst({
      where: { id: paramStr(req), deletedAt: null },
      include: { property: true },
    });
    if (!unit) throw new NotFoundError('Unit');

    await assertPropertyManagerAccess(req.user!, unit.propertyId);
    res.json({ success: true, data: unit, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/units/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: updateUnitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.unit.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!existing) throw new NotFoundError('Unit');

      await assertPropertyOwnerOrAdmin(req.user!, existing.propertyId);

      const updated = await prisma.unit.update({
        where: { id: existing.id },
        data: req.body,
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/units/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.unit.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!existing) throw new NotFoundError('Unit');

      await assertPropertyOwnerOrAdmin(req.user!, existing.propertyId);

      await prisma.unit.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });

      res.json({ success: true, data: { deleted: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
