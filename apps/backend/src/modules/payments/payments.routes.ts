import { Router, Request, Response, NextFunction } from 'express';
import { PaymentStatus, RentScheduleStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { assertLeaseReadAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, UnprocessableError } from '../../utils/errors';
import { PaymentAdapter } from '../../integrations';
import { AuditService } from '../audit/audit.service';

const router = Router();

const createPaymentSchema = z.object({
  leaseId: z.string().uuid(),
  rentScheduleId: z.string().uuid().optional(),
  amount: z.number().positive(),
  currency: z.string().default('USD'),
  paymentMethodType: z.string().default('SANDBOX_CARD'),
  idempotencyKey: z.string().min(4).max(120).optional(),
  autoConfirmSandbox: z.boolean().default(false),
});

export async function settleSucceededPayment(paymentId: string) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundError('Payment');

    if (payment.status === PaymentStatus.SUCCEEDED) {
      return payment;
    }

    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.SUCCEEDED, paidAt: new Date() },
    });

    if (payment.rentScheduleId && payment.leaseId) {
      const schedule = await tx.rentSchedule.findUnique({ where: { id: payment.rentScheduleId } });
      if (schedule) {
        const newPaid = Number(schedule.amountPaid) + Number(payment.amount);
        const totalDue = Number(schedule.amountDue) + Number(schedule.lateFee);
        const nextStatus =
          newPaid + 0.001 >= totalDue ? RentScheduleStatus.PAID : RentScheduleStatus.PARTIAL;

        await tx.rentSchedule.update({
          where: { id: schedule.id },
          data: { amountPaid: newPaid, status: nextStatus },
        });

        await tx.rentTransaction.create({
          data: {
            rentScheduleId: schedule.id,
            leaseId: payment.leaseId,
            paymentId: payment.id,
            amount: payment.amount,
            transactionType: 'RENT_PAYMENT',
            notes: `Sandbox payment ${payment.providerPaymentId ?? payment.id}`,
          },
        });
      }
    }

    return updatedPayment;
  });
}

router.post(
  '/',
  authenticate,
  validate({ body: createPaymentSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? req.body.idempotencyKey;
      if (!idempotencyKey) {
        throw new UnprocessableError('Idempotency-Key header or idempotencyKey field is required for payments');
      }

      const existing = await prisma.payment.findUnique({ where: { idempotencyKey } });
      if (existing) {
        res.status(200).json({ success: true, data: existing, deduplicated: true, requestId: req.requestId });
        return;
      }

      const lease = await assertLeaseReadAccess(req.user!, req.body.leaseId);
      if (lease.primaryTenantId !== req.user!.id && !isAdmin(req.user!)) {
        throw new ForbiddenError('Only the lease tenant or admin can initiate rent payments');
      }

      if (req.body.rentScheduleId) {
        const schedule = await prisma.rentSchedule.findUnique({ where: { id: req.body.rentScheduleId } });
        if (!schedule || schedule.leaseId !== lease.id) {
          throw new NotFoundError('RentSchedule');
        }
        const remaining = Number(schedule.amountDue) + Number(schedule.lateFee) - Number(schedule.amountPaid);
        if (req.body.amount > remaining + 0.01) {
          throw new ConflictError(`Payment amount (${req.body.amount}) exceeds remaining balance (${remaining.toFixed(2)})`);
        }
      }

      const intent = await PaymentAdapter.createSandboxPaymentIntent({
        amount: req.body.amount,
        currency: req.body.currency,
        idempotencyKey,
      });

      const created = await prisma.payment.create({
        data: {
          payerId: req.user!.id,
          leaseId: lease.id,
          rentScheduleId: req.body.rentScheduleId,
          amount: req.body.amount,
          currency: req.body.currency,
          paymentMethodType: req.body.paymentMethodType,
          provider: intent.provider,
          providerPaymentId: intent.providerPaymentId,
          status: PaymentStatus.PROCESSING,
          idempotencyKey,
        },
      });

      const finalPayment = req.body.autoConfirmSandbox
        ? await settleSucceededPayment(created.id)
        : created;

      await AuditService.log({
        actorId: req.user!.id,
        action: 'PAYMENT_INITIATED',
        entityType: 'Payment',
        entityId: finalPayment.id,
        requestId: req.requestId,
        after: { amount: finalPayment.amount, status: finalPayment.status, isSandbox: true },
      });

      res.status(201).json({
        success: true,
        data: { payment: finalPayment, sandboxClientSecret: intent.clientSecret, isSandbox: true },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePagination(req, ['createdAt', 'amount', 'status']);
    const propertyIds = await getAuthorizedPropertyIds(req.user!);

    const where = isAdmin(req.user!)
      ? {}
      : {
          OR: [
            { payerId: req.user!.id },
            { lease: { ownerId: req.user!.id } },
            ...(propertyIds && propertyIds.length > 0 ? [{ lease: { propertyId: { in: propertyIds } } }] : []),
          ],
        };

    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          lease: { select: { id: true, leaseNumber: true, property: { select: { name: true } } } },
          payer: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.payment.count({ where }),
    ]);

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: paramStr(req) },
      include: { lease: true, rentSchedule: true, refunds: true },
    });
    if (!payment) throw new NotFoundError('Payment');

    if (payment.payerId !== req.user!.id && !isAdmin(req.user!)) {
      if (!payment.leaseId) throw new ForbiddenError('Access denied');
      await assertLeaseReadAccess(req.user!, payment.leaseId);
    }

    res.json({ success: true, data: payment, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

const webhookBodySchema = z.object({
  eventId: z.string().min(3).max(120),
  eventType: z.enum(['payment.succeeded', 'payment.failed']),
  providerPaymentId: z.string().min(3),
  amount: z.number().positive(),
  reason: z.string().optional(),
});

router.post(
  '/webhooks/:provider',
  validate({ body: webhookBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const provider = paramStr(req, 'provider');
      const signature = req.header('x-webhook-signature');
      const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body);

      if (!PaymentAdapter.verifyWebhookSignature(rawBody, signature)) {
        throw new UnauthorizedError('Invalid webhook HMAC signature');
      }

      const existingEvent = await prisma.paymentWebhookEvent.findUnique({
        where: { provider_providerEventId: { provider, providerEventId: req.body.eventId } },
      });

      if (existingEvent) {
        res.status(200).json({
          success: true,
          data: { duplicate: true, eventId: req.body.eventId },
          requestId: req.requestId,
        });
        return;
      }

      const payment = await prisma.payment.findUnique({
        where: { providerPaymentId: req.body.providerPaymentId },
      });
      if (!payment) {
        throw new NotFoundError('Payment for providerPaymentId');
      }

      // Guard against rent payment amount mismatch (Incident 3 safeguard)
      if (Math.abs(Number(payment.amount) - Number(req.body.amount)) > 0.01) {
        await prisma.paymentWebhookEvent.create({
          data: {
            paymentId: payment.id,
            provider,
            providerEventId: req.body.eventId,
            eventType: `${req.body.eventType}.mismatch`,
            payload: req.body,
            signatureValid: true,
          },
        });
        throw new ConflictError(
          `Webhook amount (${req.body.amount}) does not match recorded payment amount (${payment.amount})`,
        );
      }

      await prisma.paymentWebhookEvent.create({
        data: {
          paymentId: payment.id,
          provider,
          providerEventId: req.body.eventId,
          eventType: req.body.eventType,
          payload: req.body,
          signatureValid: true,
          processedAt: new Date(),
        },
      });

      if (req.body.eventType === 'payment.succeeded') {
        await settleSucceededPayment(payment.id);
      } else {
        await prisma.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.FAILED, failureReason: req.body.reason ?? 'Payment declined' },
        });
      }

      res.status(200).json({ success: true, data: { processed: true, eventId: req.body.eventId }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

const paymentRefundSchema = z.object({
  amount: z.number().positive(),
  reason: z.string().min(3).max(255),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

router.post(
  '/:id/refund',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: paymentRefundSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? req.body.idempotencyKey;
      if (!idempotencyKey) {
        throw new UnprocessableError('Idempotency-Key header or idempotencyKey field is required for payment refunds');
      }

      const existingRefund = await prisma.refund.findUnique({ where: { idempotencyKey } });
      if (existingRefund) {
        res.status(200).json({ success: true, data: existingRefund, deduplicated: true, requestId: req.requestId });
        return;
      }

      const refund = await prisma.$transaction(async (tx) => {
        const payment = await tx.payment.findUnique({
          where: { id: paramStr(req) },
          include: { lease: true, refunds: true },
        });
        if (!payment) throw new NotFoundError('Payment');
        if (payment.status !== PaymentStatus.SUCCEEDED && payment.status !== PaymentStatus.REFUNDED) {
          throw new UnprocessableError('Only SUCCEEDED payments can be refunded');
        }
        if (payment.lease) {
          await assertPropertyOwnerOrAdmin(req.user!, payment.lease.propertyId);
        }

        const alreadyRefunded = payment.refunds.reduce((s, r) => s + Number(r.amount), 0);
        const remaining = Number(payment.amount) - alreadyRefunded;
        if (req.body.amount > remaining + 0.001) {
          throw new UnprocessableError(
            `Refund amount (${req.body.amount}) exceeds remaining refundable payment (${remaining.toFixed(2)})`,
          );
        }

        const created = await tx.refund.create({
          data: {
            paymentId: payment.id,
            amount: req.body.amount,
            reason: req.body.reason,
            idempotencyKey,
            providerRefundId: `re_sandbox_${idempotencyKey.slice(0, 16)}`,
            status: 'SUCCEEDED',
          },
        });

        if (alreadyRefunded + req.body.amount + 0.001 >= Number(payment.amount)) {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: PaymentStatus.REFUNDED },
          });
        }

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'PAYMENT_REFUNDED',
            entityType: 'Refund',
            entityId: created.id,
            requestId: req.requestId,
            after: { paymentId: payment.id, amount: req.body.amount },
          },
          tx,
        );

        return created;
      });

      res.status(201).json({ success: true, data: refund, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
