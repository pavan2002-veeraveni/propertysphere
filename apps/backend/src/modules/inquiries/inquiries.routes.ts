import { Router, Request, Response, NextFunction } from 'express';
import { InquiryStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { enqueueBackgroundJob, QUEUE_NAMES } from '../../jobs/queue';

const router = Router();

const createInquirySchema = z.object({
  listingId: z.string().uuid(),
  subject: z.string().min(3).max(200),
  message: z.string().min(5).max(3000),
});

const updateInquirySchema = z.object({
  status: z.nativeEnum(InquiryStatus).optional(),
  responseNotes: z.string().max(3000).optional(),
});

router.post(
  '/',
  authenticate,
  validate({ body: createInquirySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listing = await prisma.listing.findFirst({
        where: { id: req.body.listingId, deletedAt: null, status: 'PUBLISHED' },
        include: { property: { include: { owners: true } } },
      });
      if (!listing) throw new NotFoundError('Published listing');

      const inquiry = await prisma.inquiry.create({
        data: {
          listingId: listing.id,
          tenantId: req.user!.id,
          assignedBrokerId: listing.brokerId,
          subject: req.body.subject,
          message: req.body.message,
          status: InquiryStatus.OPEN,
        },
        include: { listing: { select: { id: true, title: true } } },
      });

      const notifyUserId = listing.brokerId ?? listing.property.owners[0]?.ownerId;
      if (notifyUserId) {
        await enqueueBackgroundJob({
          queueName: QUEUE_NAMES.NOTIFICATIONS,
          jobName: 'inquiry-created',
          idempotencyKey: `inquiry:${inquiry.id}`,
          payload: {
            userId: notifyUserId,
            title: 'New Tenant Inquiry',
            message: `New inquiry received for ${listing.title}: ${inquiry.subject}`,
            type: 'INQUIRY',
          },
        });
      }

      res.status(201).json({ success: true, data: inquiry, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'status']);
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
              { tenantId: req.user!.id },
              { assignedBrokerId: req.user!.id },
              ...(propertyIds && propertyIds.length > 0 ? [{ listing: { propertyId: { in: propertyIds } } }] : []),
            ],
          }
        : { tenantId: req.user!.id };

    const [items, total] = await Promise.all([
      prisma.inquiry.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          listing: { select: { id: true, title: true, propertyId: true } },
          tenant: { select: { id: true, firstName: true, lastName: true, email: true } },
          assignedBroker: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      prisma.inquiry.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const inquiry = await prisma.inquiry.findUnique({
      where: { id: paramStr(req) },
      include: { listing: true, tenant: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
    if (!inquiry) throw new NotFoundError('Inquiry');

    if (inquiry.tenantId !== req.user!.id && !isAdmin(req.user!)) {
      await assertPropertyManagerAccess(req.user!, inquiry.listing.propertyId);
    }

    res.json({ success: true, data: inquiry, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  authenticate,
  validate({ body: updateInquirySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const inquiry = await prisma.inquiry.findUnique({
        where: { id: paramStr(req) },
        include: { listing: true },
      });
      if (!inquiry) throw new NotFoundError('Inquiry');

      if (!isAdmin(req.user!)) {
        if (
          !req.user!.roles.includes(RoleName.PROPERTY_OWNER) &&
          !req.user!.roles.includes(RoleName.BROKER)
        ) {
          throw new ForbiddenError('Only owners, brokers, or admins can update inquiry status');
        }
        await assertPropertyManagerAccess(req.user!, inquiry.listing.propertyId);
      }

      const updated = await prisma.inquiry.update({
        where: { id: inquiry.id },
        data: req.body,
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
