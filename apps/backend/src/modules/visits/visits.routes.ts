import { Router, Request, Response, NextFunction } from 'express';
import { RoleName, SiteVisitStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { StateMachine } from '../../utils/stateMachine';
import { enqueueBackgroundJob, QUEUE_NAMES } from '../../jobs/queue';

const router = Router();

const createVisitSchema = z.object({
  listingId: z.string().uuid(),
  inquiryId: z.string().uuid().optional(),
  scheduledAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid datetime'),
  notes: z.string().max(1500).optional(),
});

const updateVisitSchema = z.object({
  scheduledAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid datetime').optional(),
  notes: z.string().max(1500).optional(),
});

router.post(
  '/',
  authenticate,
  validate({ body: createVisitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listing = await prisma.listing.findFirst({
        where: { id: req.body.listingId, deletedAt: null, status: 'PUBLISHED' },
        include: { property: { include: { owners: true } } },
      });
      if (!listing) throw new NotFoundError('Published listing');

      const hostId = listing.brokerId ?? listing.property.owners[0]?.ownerId ?? null;

      const visit = await prisma.siteVisit.create({
        data: {
          listingId: listing.id,
          inquiryId: req.body.inquiryId,
          visitorId: req.user!.id,
          hostId,
          scheduledAt: new Date(req.body.scheduledAt),
          notes: req.body.notes,
          status: SiteVisitStatus.REQUESTED,
        },
        include: { listing: { select: { id: true, title: true } } },
      });

      if (hostId) {
        await enqueueBackgroundJob({
          queueName: QUEUE_NAMES.NOTIFICATIONS,
          jobName: 'visit-requested',
          idempotencyKey: `visit-req:${visit.id}`,
          payload: {
            userId: hostId,
            title: 'Site Visit Requested',
            message: `Visit requested for ${listing.title} on ${visit.scheduledAt.toISOString()}`,
            type: 'SITE_VISIT',
          },
        });
      }

      res.status(201).json({ success: true, data: visit, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['scheduledAt', 'createdAt', 'status']);
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const isManager =
      isAdmin(req.user!) ||
      req.user!.roles.includes(RoleName.PROPERTY_OWNER) ||
      req.user!.roles.includes(RoleName.BROKER);

    const where = isAdmin(req.user!)
      ? {}
      : isManager
        ? {
            OR: [
              { visitorId: req.user!.id },
              { hostId: req.user!.id },
              ...(propertyIds && propertyIds.length > 0 ? [{ listing: { propertyId: { in: propertyIds } } }] : []),
            ],
          }
        : { visitorId: req.user!.id };

    const [items, total] = await Promise.all([
      prisma.siteVisit.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          listing: { select: { id: true, title: true, propertyId: true } },
          visitor: { select: { id: true, firstName: true, lastName: true, email: true } },
          host: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      prisma.siteVisit.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  authenticate,
  validate({ body: updateVisitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const visit = await prisma.siteVisit.findUnique({
        where: { id: paramStr(req) },
        include: { listing: true },
      });
      if (!visit) throw new NotFoundError('SiteVisit');

      if (visit.visitorId !== req.user!.id && !isAdmin(req.user!)) {
        await assertPropertyManagerAccess(req.user!, visit.listing.propertyId);
      }

      const updated = await prisma.siteVisit.update({
        where: { id: visit.id },
        data: {
          ...(req.body.scheduledAt ? { scheduledAt: new Date(req.body.scheduledAt) } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes } : {}),
        },
      });
      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post('/:id/confirm', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visit = await prisma.siteVisit.findUnique({
      where: { id: paramStr(req) },
      include: { listing: true },
    });
    if (!visit) throw new NotFoundError('SiteVisit');

    await assertPropertyManagerAccess(req.user!, visit.listing.propertyId);
    StateMachine.assertVisitTransition(visit.status, SiteVisitStatus.CONFIRMED);

    const updated = await prisma.siteVisit.update({
      where: { id: visit.id },
      data: { status: SiteVisitStatus.CONFIRMED, hostId: visit.hostId ?? req.user!.id },
    });

    await enqueueBackgroundJob({
      queueName: QUEUE_NAMES.NOTIFICATIONS,
      jobName: 'visit-confirmed',
      idempotencyKey: `visit-confirm:${visit.id}`,
      payload: {
        userId: visit.visitorId,
        title: 'Site Visit Confirmed',
        message: `Your visit for ${visit.listing.title} is confirmed for ${visit.scheduledAt.toISOString()}.`,
        type: 'SITE_VISIT',
      },
    });

    res.json({ success: true, data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/cancel', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visit = await prisma.siteVisit.findUnique({
      where: { id: paramStr(req) },
      include: { listing: true },
    });
    if (!visit) throw new NotFoundError('SiteVisit');

    if (visit.visitorId !== req.user!.id && !isAdmin(req.user!)) {
      await assertPropertyManagerAccess(req.user!, visit.listing.propertyId);
    }
    if (visit.status === SiteVisitStatus.COMPLETED) {
      throw new ForbiddenError('Completed visits cannot be cancelled');
    }
    StateMachine.assertVisitTransition(visit.status, SiteVisitStatus.CANCELLED);

    const updated = await prisma.siteVisit.update({
      where: { id: visit.id },
      data: {
        status: SiteVisitStatus.CANCELLED,
        cancelReason: req.body?.reason ? String(req.body.reason) : undefined,
      },
    });
    res.json({ success: true, data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
