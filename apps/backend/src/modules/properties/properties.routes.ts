import { Router, Request, Response, NextFunction } from 'express';
import { PropertyType, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requirePermission, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds } from '../../utils/authorization';
import { NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { MapsAdapter } from '../../integrations';

const router = Router();

const createPropertySchema = z.object({
  name: z.string().min(2).max(200),
  propertyType: z.nativeEnum(PropertyType),
  description: z.string().max(4000).optional(),
  addressLine1: z.string().min(2).max(255),
  addressLine2: z.string().max(255).optional(),
  city: z.string().min(1).max(120),
  state: z.string().min(1).max(120),
  postalCode: z.string().min(2).max(30),
  country: z.string().min(2).max(80).default('US'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  yearBuilt: z.number().int().min(1800).max(2100).optional(),
  totalUnits: z.number().int().min(1).default(1),
  estimatedValue: z.number().nonnegative().optional(),
});

const updatePropertySchema = createPropertySchema.partial();

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  requirePermission('property:write'),
  validate({ body: createPropertySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req.body;
      let latitude = data.latitude;
      let longitude = data.longitude;

      if (latitude === undefined || longitude === undefined) {
        const geo = await MapsAdapter.geocode(`${data.addressLine1}, ${data.city}, ${data.state} ${data.postalCode}`);
        latitude = geo.latitude;
        longitude = geo.longitude;
      }

      const property = await prisma.$transaction(async (tx) => {
        const created = await tx.property.create({
          data: {
            ...data,
            latitude,
            longitude,
            owners: {
              create: {
                ownerId: req.user!.id,
                ownershipPercentage: 100,
                isPrimary: true,
              },
            },
          },
          include: { owners: true, units: true },
        });

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'PROPERTY_CREATED',
            entityType: 'Property',
            entityId: created.id,
            requestId: req.requestId,
            after: { name: created.name, city: created.city },
          },
          tx,
        );
        return created;
      });

      res.status(201).json({ success: true, data: property, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'name', 'city']);
    const city = req.query.city ? String(req.query.city).trim() : undefined;
    const propertyType = req.query.propertyType ? (String(req.query.propertyType) as PropertyType) : undefined;
    const search = req.query.search ? String(req.query.search).trim() : undefined;

    const authorizedIds = await getAuthorizedPropertyIds(req.user!);
    const isFacility = req.user!.roles.includes(RoleName.FACILITY_MANAGER);

    const where = {
      deletedAt: null,
      ...(authorizedIds !== null && !isFacility ? { id: { in: authorizedIds } } : {}),
      ...(city ? { city: { contains: city, mode: 'insensitive' as const } } : {}),
      ...(propertyType ? { propertyType } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { addressLine1: { contains: search, mode: 'insensitive' as const } },
              { city: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.property.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          units: { where: { deletedAt: null }, select: { id: true, unitNumber: true, status: true, baseRent: true } },
          owners: { include: { owner: { select: { id: true, firstName: true, lastName: true, email: true } } } },
          brokers: { include: { broker: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        },
      }),
      prisma.property.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const property = await prisma.property.findFirst({
      where: { id: paramStr(req), deletedAt: null },
      include: {
        units: { where: { deletedAt: null } },
        amenities: { include: { amenity: true } },
        images: true,
        owners: { include: { owner: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        brokers: { include: { broker: { select: { id: true, firstName: true, lastName: true, email: true } } } },
      },
    });
    if (!property) throw new NotFoundError('Property');

    if (!req.user!.roles.includes(RoleName.FACILITY_MANAGER)) {
      await assertPropertyManagerAccess(req.user!, property.id);
    }

    res.json({ success: true, data: property, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: updatePropertySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.property.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!existing) throw new NotFoundError('Property');

      await assertPropertyOwnerOrAdmin(req.user!, existing.id);

      const updated = await prisma.property.update({
        where: { id: existing.id },
        data: req.body,
      });

      await AuditService.log({
        actorId: req.user!.id,
        action: 'PROPERTY_UPDATED',
        entityType: 'Property',
        entityId: updated.id,
        requestId: req.requestId,
        before: { name: existing.name },
        after: req.body,
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.property.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!existing) throw new NotFoundError('Property');

      await assertPropertyOwnerOrAdmin(req.user!, existing.id);

      await prisma.property.update({
        where: { id: existing.id },
        data: { deletedAt: new Date(), status: 'ARCHIVED' },
      });

      await AuditService.log({
        actorId: req.user!.id,
        action: 'PROPERTY_DELETED',
        entityType: 'Property',
        entityId: existing.id,
        requestId: req.requestId,
      });

      res.json({ success: true, data: { deleted: true }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

const assignBrokerSchema = z.object({
  brokerId: z.string().uuid(),
  commissionRate: z.number().min(0).max(50).default(5),
});

router.post(
  '/:id/brokers',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: assignBrokerSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const propertyId = paramStr(req);
      await assertPropertyOwnerOrAdmin(req.user!, propertyId);
      const assignment = await prisma.propertyBroker.upsert({
        where: { propertyId_brokerId: { propertyId, brokerId: req.body.brokerId } },
        update: { commissionRate: req.body.commissionRate, status: 'ACTIVE' },
        create: { propertyId, brokerId: req.body.brokerId, commissionRate: req.body.commissionRate },
      });
      res.status(201).json({ success: true, data: assignment, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
