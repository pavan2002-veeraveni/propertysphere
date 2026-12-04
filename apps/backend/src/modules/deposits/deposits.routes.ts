import { Router, Request, Response, NextFunction } from 'express';
import { DepositStatus, RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { assertLeaseReadAccess, assertPropertyOwnerOrAdmin, getAuthorizedPropertyIds, isAdmin } from '../../utils/authorization';
import { NotFoundError, UnprocessableError } from '../../utils/errors';
import { paramStr } from '../../utils/pagination';
import { AuditService } from '../audit/audit.service';

const router = Router();

const createDepositSchema = z.object({
  leaseId: z.string().uuid(),
  amountHeld: z.number().positive(),
});

const refundDepositSchema = z.object({
  refundAmount: z.number().nonnegative(),
  deductionAmount: z.number().nonnegative().default(0),
  reason: z.string().min(3).max(255),
  idempotencyKey: z.string().min(4).max(120).optional(),
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: createDepositSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const lease = await assertLeaseReadAccess(req.user!, req.body.leaseId);
      await assertPropertyOwnerOrAdmin(req.user!, lease.propertyId);

      const deposit = await prisma.$transaction(async (tx) => {
        const created = await tx.deposit.create({
          data: {
            leaseId: lease.id,
            tenantId: lease.primaryTenantId,
            amountHeld: req.body.amountHeld,
            status: DepositStatus.HELD,
            heldAt: new Date(),
          },
        });
        await tx.depositTransaction.create({
          data: {
            depositId: created.id,
            amount: req.body.amountHeld,
            transactionType: 'HOLD',
            reason: 'Security deposit collected',
            actorId: req.user!.id,
          },
        });
        return created;
      });

      res.status(201).json({ success: true, data: deposit, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const where = isAdmin(req.user!)
      ? {}
      : {
          OR: [
            { tenantId: req.user!.id },
            { lease: { ownerId: req.user!.id } },
            ...(propertyIds && propertyIds.length > 0 ? [{ lease: { propertyId: { in: propertyIds } } }] : []),
          ],
        };

    const deposits = await prisma.deposit.findMany({
      where,
      include: {
        lease: { select: { id: true, leaseNumber: true, status: true, property: { select: { name: true } }, unit: { select: { unitNumber: true } } } },
        tenant: { select: { id: true, firstName: true, lastName: true, email: true } },
        transactions: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: deposits, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/refund',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.ADMIN),
  validate({ body: refundDepositSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? req.body.idempotencyKey;
      if (idempotencyKey) {
        const existingTx = await prisma.depositTransaction.findUnique({
          where: { idempotencyKey },
          include: { deposit: true },
        });
        if (existingTx) {
          res.status(200).json({ success: true, data: existingTx.deposit, deduplicated: true, requestId: req.requestId });
          return;
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const deposit = await tx.deposit.findUnique({
          where: { id: paramStr(req) },
          include: { lease: true },
        });
        if (!deposit) throw new NotFoundError('Deposit');

        await assertPropertyOwnerOrAdmin(req.user!, deposit.lease.propertyId);

        const remaining =
          Number(deposit.amountHeld) - Number(deposit.amountRefunded) - Number(deposit.amountDeducted);
        const totalSettlement = Number(req.body.refundAmount) + Number(req.body.deductionAmount);

        if (totalSettlement <= 0) {
          throw new UnprocessableError('Refund or deduction amount must be greater than zero');
        }
        if (totalSettlement > remaining + 0.001) {
          throw new UnprocessableError(
            `Settlement (${totalSettlement}) exceeds remaining held deposit (${remaining})`,
          );
        }

        const nextRefunded = Number(deposit.amountRefunded) + Number(req.body.refundAmount);
        const nextDeducted = Number(deposit.amountDeducted) + Number(req.body.deductionAmount);
        const newRemaining = Number(deposit.amountHeld) - nextRefunded - nextDeducted;

        let nextStatus: DepositStatus = DepositStatus.PARTIALLY_REFUNDED;
        if (newRemaining <= 0.001) {
          nextStatus = nextRefunded > 0 ? DepositStatus.REFUNDED : DepositStatus.FORFEITED;
        }

        const updated = await tx.deposit.update({
          where: { id: deposit.id },
          data: {
            amountRefunded: nextRefunded,
            amountDeducted: nextDeducted,
            status: nextStatus,
            refundedAt: new Date(),
          },
        });

        let keyUsed = false;
        if (req.body.deductionAmount > 0) {
          await tx.depositTransaction.create({
            data: {
              depositId: deposit.id,
              amount: req.body.deductionAmount,
              transactionType: 'DEDUCTION',
              reason: req.body.reason,
              idempotencyKey: idempotencyKey && req.body.refundAmount === 0 ? idempotencyKey : undefined,
              actorId: req.user!.id,
            },
          });
          if (req.body.refundAmount === 0) keyUsed = true;
        }

        if (req.body.refundAmount > 0) {
          await tx.depositTransaction.create({
            data: {
              depositId: deposit.id,
              amount: req.body.refundAmount,
              transactionType: 'REFUND',
              reason: req.body.reason,
              idempotencyKey: !keyUsed ? idempotencyKey : undefined,
              actorId: req.user!.id,
            },
          });
        }

        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'DEPOSIT_REFUNDED',
            entityType: 'Deposit',
            entityId: deposit.id,
            requestId: req.requestId,
            after: { refundAmount: req.body.refundAmount, deductionAmount: req.body.deductionAmount, status: nextStatus },
          },
          tx,
        );

        return updated;
      });

      res.json({ success: true, data: result, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
