import { Router, Request, Response, NextFunction } from 'express';
import { ListingStatus, Prisma, PropertyType, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, optionalAuthenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, getAuthorizedPropertyIds } from '../../utils/authorization';
import { ConflictError, NotFoundError } from '../../utils/errors';
import { StateMachine } from '../../utils/stateMachine';
import { AuditService } from '../audit/audit.service';

const router = Router();

const createListingSchema = z.object({
  unitId: z.string().uuid(),
  title: z.string().min(4).max(255),
  description: z.string().max(5000).optional(),
  monthlyRent: z.number().positive(),
  securityDeposit: z.number().nonnegative(),
  availableFrom: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date'),
  minLeaseMonths: z.number().int().min(1).max(60).default(12),
  isFeatured: z.boolean().default(false),
});

const updateListingSchema = createListingSchema.omit({ unitId: true }).partial();

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  validate({ body: createListingSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unit = await prisma.unit.findFirst({
        where: { id: req.body.unitId, deletedAt: null },
        include: { property: true },
      });
      if (!unit) throw new NotFoundError('Unit');

      await assertPropertyManagerAccess(req.user!, unit.propertyId);

      const listing = await prisma.$transaction(async (tx) => {
        const created = await tx.listing.create({
          data: {
            unitId: unit.id,
            propertyId: unit.propertyId,
            brokerId: req.user!.roles.includes(RoleName.BROKER) ? req.user!.id : undefined,
            title: req.body.title,
            description: req.body.description,
            monthlyRent: req.body.monthlyRent,
            securityDeposit: req.body.securityDeposit,
            availableFrom: new Date(req.body.availableFrom),
            minLeaseMonths: req.body.minLeaseMonths,
            isFeatured: req.body.isFeatured,
            status: ListingStatus.DRAFT,
          },
        });

        await tx.listingHistory.create({
          data: {
            listingId: created.id,
            newStatus: ListingStatus.DRAFT,
            newRent: created.monthlyRent,
            changedBy: req.user!.id,
            reason: 'Listing created',
          },
        });
        return created;
      });

      res.status(201).json({ success: true, data: listing, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/saved/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const saved = await prisma.savedProperty.findMany({
      where: { userId: req.user!.id },
      include: {
        listing: {
          include: {
            unit: true,
            property: { include: { amenities: { include: { amenity: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: saved, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, [
      'createdAt',
      'monthlyRent',
      'availableFrom',
      'publishedAt',
    ]);

    const city = req.query.city ? String(req.query.city).trim() : undefined;
    const state = req.query.state ? String(req.query.state).trim() : undefined;
    const search = req.query.search ? String(req.query.search).trim() : undefined;
    const propertyType = req.query.propertyType ? (String(req.query.propertyType) as PropertyType) : undefined;
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const bedrooms = req.query.bedrooms ? Number(req.query.bedrooms) : undefined;
    const bathrooms = req.query.bathrooms ? Number(req.query.bathrooms) : undefined;
    const amenity = req.query.amenity ? String(req.query.amenity).trim() : undefined;
    const availableOnly = req.query.availableOnly === 'true';
    const manageMode = req.query.manage === 'true' && req.user;

    let statusFilter: ListingStatus | undefined = ListingStatus.PUBLISHED;
    let propertyIdsFilter: string[] | null = null;

    if (manageMode) {
      statusFilter = req.query.status ? (String(req.query.status) as ListingStatus) : undefined;
      propertyIdsFilter = await getAuthorizedPropertyIds(req.user!);
    }

    const where: Prisma.ListingWhereInput = {
      deletedAt: null,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(propertyIdsFilter !== null ? { propertyId: { in: propertyIdsFilter } } : {}),
      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            monthlyRent: {
              ...(minPrice !== undefined ? { gte: minPrice } : {}),
              ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { property: { city: { contains: search, mode: 'insensitive' } } },
              { property: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
      property: {
        deletedAt: null,
        ...(city ? { city: { contains: city, mode: 'insensitive' } } : {}),
        ...(state ? { state: { contains: state, mode: 'insensitive' } } : {}),
        ...(propertyType ? { propertyType } : {}),
        ...(amenity
          ? {
              amenities: {
                some: { amenity: { name: { contains: amenity, mode: 'insensitive' } } },
              },
            }
          : {}),
      },
      unit: {
        deletedAt: null,
        ...(bedrooms !== undefined ? { bedrooms: { gte: bedrooms } } : {}),
        ...(bathrooms !== undefined ? { bathrooms: { gte: bathrooms } } : {}),
        ...(availableOnly ? { status: 'AVAILABLE' } : {}),
      },
    };

    const [items, total] = await Promise.all([
      prisma.listing.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          unit: true,
          property: {
            include: {
              amenities: { include: { amenity: true } },
              images: true,
            },
          },
          broker: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        },
      }),
      prisma.listing.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const listing = await prisma.listing.findFirst({
      where: { id: paramStr(req), deletedAt: null },
      include: {
        unit: true,
        property: {
          include: {
            amenities: { include: { amenity: true } },
            images: true,
          },
        },
        images: true,
        broker: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
      },
    });
    if (!listing) throw new NotFoundError('Listing');

    if (listing.status !== ListingStatus.PUBLISHED) {
      if (!req.user) {
        throw new NotFoundError('Listing');
      }
      await assertPropertyManagerAccess(req.user, listing.propertyId);
    }

    res.json({ success: true, data: listing, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  validate({ body: updateListingSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.listing.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!existing) throw new NotFoundError('Listing');

      await assertPropertyManagerAccess(req.user!, existing.propertyId);

      const updated = await prisma.$transaction(async (tx) => {
        const nextListing = await tx.listing.update({
          where: { id: existing.id },
          data: {
            ...req.body,
            ...(req.body.availableFrom ? { availableFrom: new Date(req.body.availableFrom) } : {}),
          },
        });
        if (req.body.monthlyRent !== undefined && Number(req.body.monthlyRent) !== Number(existing.monthlyRent)) {
          await tx.listingHistory.create({
            data: {
              listingId: existing.id,
              previousStatus: existing.status,
              newStatus: existing.status,
              previousRent: existing.monthlyRent,
              newRent: nextListing.monthlyRent,
              changedBy: req.user!.id,
              reason: 'Rent updated',
            },
          });
        }
        return nextListing;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/publish',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listing = await prisma.listing.findFirst({
        where: { id: paramStr(req), deletedAt: null },
        include: { unit: true },
      });
      if (!listing) throw new NotFoundError('Listing');

      await assertPropertyManagerAccess(req.user!, listing.propertyId);
      StateMachine.assertListingTransition(listing.status, ListingStatus.PUBLISHED);

      // Prevent publishing a listing for a unit that already has an active lease
      const activeLease = await prisma.lease.findFirst({
        where: { unitId: listing.unitId, status: 'ACTIVE', deletedAt: null },
      });
      if (activeLease || listing.unit.status === 'OCCUPIED') {
        throw new ConflictError('Cannot publish listing for a unit that is currently occupied or has an active lease');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.listing.update({
          where: { id: listing.id },
          data: { status: ListingStatus.PUBLISHED, publishedAt: new Date() },
        });
        await tx.listingHistory.create({
          data: {
            listingId: listing.id,
            previousStatus: listing.status,
            newStatus: ListingStatus.PUBLISHED,
            changedBy: req.user!.id,
            reason: 'Listing published',
          },
        });
        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'LISTING_PUBLISHED',
            entityType: 'Listing',
            entityId: listing.id,
            requestId: req.requestId,
          },
          tx,
        );
        return next;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  '/:id/unpublish',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listing = await prisma.listing.findFirst({ where: { id: paramStr(req), deletedAt: null } });
      if (!listing) throw new NotFoundError('Listing');

      await assertPropertyManagerAccess(req.user!, listing.propertyId);
      StateMachine.assertListingTransition(listing.status, ListingStatus.UNPUBLISHED);

      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.listing.update({
          where: { id: listing.id },
          data: { status: ListingStatus.UNPUBLISHED },
        });
        await tx.listingHistory.create({
          data: {
            listingId: listing.id,
            previousStatus: listing.status,
            newStatus: ListingStatus.UNPUBLISHED,
            changedBy: req.user!.id,
            reason: 'Listing unpublished',
          },
        });
        return next;
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post('/:id/save', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const listing = await prisma.listing.findFirst({ where: { id: paramStr(req), deletedAt: null } });
    if (!listing) throw new NotFoundError('Listing');

    const saved = await prisma.savedProperty.upsert({
      where: { userId_listingId: { userId: req.user!.id, listingId: listing.id } },
      update: {},
      create: { userId: req.user!.id, listingId: listing.id },
    });
    res.status(201).json({ success: true, data: saved, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/save', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await prisma.savedProperty.deleteMany({
      where: { userId: req.user!.id, listingId: paramStr(req) },
    });
    res.json({ success: true, data: { removed: true }, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
