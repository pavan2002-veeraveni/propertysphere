import { Router, Request, Response, NextFunction } from 'express';
import { ApplicationStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertPropertyManagerAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { StateMachine } from '../../utils/stateMachine';
import { AuditService } from '../audit/audit.service';
import { enqueueBackgroundJob, QUEUE_NAMES } from '../../jobs/queue';

const router = Router();

const createApplicationSchema = z.object({
  listingId: z.string().uuid(),
  desiredMoveIn: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date'),
  leaseTermMonths: z.number().int().min(1).max(60).default(12),
  monthlyIncome: z.number().nonnegative(),
  occupantsCount: z.number().int().min(1).max(20).default(1),
  notes: z.string().max(3000).optional(),
  submitImmediately: z.boolean().default(true),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

router.post(
  '/',
  authenticate,
  validate({ body: createApplicationSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? req.body.idempotencyKey;
      if (idempotencyKey) {
        const existingIdemp = await prisma.application.findUnique({ where: { idempotencyKey } });
        if (existingIdemp) {
          res.status(200).json({ success: true, data: existingIdemp, requestId: req.requestId });
          return;
        }
      }

      const listing = await prisma.listing.findFirst({
        where: { id: req.body.listingId, deletedAt: null, status: 'PUBLISHED' },
        include: { unit: true },
      });
      if (!listing) throw new NotFoundError('Published listing');
      if (listing.unit.status === 'OCCUPIED') {
        throw new ConflictError('Unit is already occupied and not accepting new applications');
      }

      const application = await prisma.$transaction(async (tx) => {
        // Prevent duplicate active applications for the same unit & applicant
        const duplicate = await tx.application.findFirst({
          where: {
            unitId: listing.unitId,
            applicantId: req.user!.id,
            status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] },
          },
        });
        if (duplicate) {
          throw new ConflictError('You already have an active rental application for this unit');
        }

        const initialStatus = req.body.submitImmediately
          ? ApplicationStatus.SUBMITTED
          : ApplicationStatus.DRAFT;

        const created = await tx.application.create({
          data: {
            listingId: listing.id,
            unitId: listing.unitId,
            applicantId: req.user!.id,
            status: initialStatus,
            desiredMoveIn: new Date(req.body.desiredMoveIn),
            leaseTermMonths: req.body.leaseTermMonths,
            monthlyIncome: req.body.monthlyIncome,
            occupantsCount: req.body.occupantsCount,
            notes: req.body.notes,
            idempotencyKey,
          },
          include: {
            listing: { select: { id: true, title: true } },
            unit: { select: { id: true, unitNumber: true } },
          },
        });

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'APPLICATION_CREATED',
            entityType: 'Application',
            entityId: created.id,
            requestId: req.requestId,
            after: { status: created.status, unitId: created.unitId },
          },
          tx,
        );

        return created;
      });

      res.status(201).json({ success: true, data: application, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'status', 'desiredMoveIn']);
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
              { applicantId: req.user!.id },
              ...(propertyIds && propertyIds.length > 0 ? [{ unit: { propertyId: { in: propertyIds } } }] : []),
            ],
          }
        : { applicantId: req.user!.id };

    const [items, total] = await Promise.all([
      prisma.application.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        include: {
          listing: { select: { id: true, title: true, monthlyRent: true } },
          unit: { select: { id: true, unitNumber: true, propertyId: true, property: { select: { name: true } } } },
          applicant: { select: { id: true, firstName: true, lastName: true, email: true } },
          lease: { select: { id: true, leaseNumber: true, status: true } },
        },
      }),
      prisma.application.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const appRecord = await prisma.application.findUnique({
      where: { id: paramStr(req) },
      include: {
        listing: true,
        unit: { include: { property: true } },
        applicant: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        documents: { include: { document: true } },
        lease: true,
      },
    });
    if (!appRecord) throw new NotFoundError('Application');

    if (appRecord.applicantId !== req.user!.id && !isAdmin(req.user!)) {
      await assertPropertyManagerAccess(req.user!, appRecord.unit.propertyId);
    }

    res.json({ success: true, data: appRecord, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/review', authenticate, requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.ADMIN), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const appRecord = await prisma.application.findUnique({
      where: { id: paramStr(req) },
      include: { unit: true },
    });
    if (!appRecord) throw new NotFoundError('Application');

    await assertPropertyManagerAccess(req.user!, appRecord.unit.propertyId);
    StateMachine.assertApplicationTransition(appRecord.status, ApplicationStatus.UNDER_REVIEW);

    const updated = await prisma.application.update({
      where: { id: appRecord.id },
      data: { status: ApplicationStatus.UNDER_REVIEW, reviewedBy: req.user!.id },
    });

    res.json({ success: true, data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/approve',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appRecord = await prisma.application.findUnique({
        where: { id: paramStr(req) },
        include: { unit: true, listing: true },
      });
      if (!appRecord) throw new NotFoundError('Application');

      await assertPropertyOwnerOrAdmin(req.user!, appRecord.unit.propertyId);
      StateMachine.assertApplicationTransition(appRecord.status, ApplicationStatus.APPROVED);

      // CRITICAL RULE: Approving an application MUST NOT automatically create or activate a lease.
      const updated = await prisma.$transaction(async (tx) => {
        const nextApp = await tx.application.update({
          where: { id: appRecord.id },
          data: {
            status: ApplicationStatus.APPROVED,
            reviewedBy: req.user!.id,
            reviewedAt: new Date(),
          },
        });

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'APPLICATION_APPROVED',
            entityType: 'Application',
            entityId: appRecord.id,
            requestId: req.requestId,
            before: { status: appRecord.status },
            after: { status: ApplicationStatus.APPROVED },
          },
          tx,
        );

        return nextApp;
      });

      await enqueueBackgroundJob({
        queueName: QUEUE_NAMES.NOTIFICATIONS,
        jobName: 'application-approved',
        idempotencyKey: `app-approved:${appRecord.id}`,
        payload: {
          userId: appRecord.applicantId,
          title: 'Rental Application Approved',
          message: `Your application for ${appRecord.listing.title} was approved. Lease preparation is next.`,
          type: 'APPLICATION',
        },
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

const rejectSchema = z.object({
  reason: z.string().min(3).max(500).optional(),
});

router.post(
  '/:id/reject',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: rejectSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appRecord = await prisma.application.findUnique({
        where: { id: paramStr(req) },
        include: { unit: true, listing: true },
      });
      if (!appRecord) throw new NotFoundError('Application');

      await assertPropertyOwnerOrAdmin(req.user!, appRecord.unit.propertyId);
      StateMachine.assertApplicationTransition(appRecord.status, ApplicationStatus.REJECTED);

      const updated = await prisma.$transaction(async (tx) => {
        const nextApp = await tx.application.update({
          where: { id: appRecord.id },
          data: {
            status: ApplicationStatus.REJECTED,
            reviewedBy: req.user!.id,
            reviewedAt: new Date(),
            rejectionReason: req.body.reason ?? 'Did not meet qualification criteria',
          },
        });
        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'APPLICATION_REJECTED',
            entityType: 'Application',
            entityId: appRecord.id,
            requestId: req.requestId,
          },
          tx,
        );
        return nextApp;
      });

      await enqueueBackgroundJob({
        queueName: QUEUE_NAMES.NOTIFICATIONS,
        jobName: 'application-rejected',
        idempotencyKey: `app-rejected:${appRecord.id}`,
        payload: {
          userId: appRecord.applicantId,
          title: 'Application Status Update',
          message: `Your application for ${appRecord.listing.title} was not approved.`,
          type: 'APPLICATION',
        },
      });

      res.json({ success: true, data: updated, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.post('/:id/withdraw', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const appRecord = await prisma.application.findUnique({ where: { id: paramStr(req) } });
    if (!appRecord) throw new NotFoundError('Application');
    if (appRecord.applicantId !== req.user!.id && !isAdmin(req.user!)) {
      throw new ForbiddenError('Only the applicant can withdraw this application');
    }

    StateMachine.assertApplicationTransition(appRecord.status, ApplicationStatus.WITHDRAWN);

    const updated = await prisma.application.update({
      where: { id: appRecord.id },
      data: { status: ApplicationStatus.WITHDRAWN },
    });

    res.json({ success: true, data: updated, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
