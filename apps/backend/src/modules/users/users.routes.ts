import { Router, Request, Response, NextFunction } from 'express';
import { RoleName } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { parsePagination, paginatedResponse, paramStr } from '../../utils/pagination';
import { NotFoundError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';

const router = Router();

router.get('/', authenticate, requireRoles(RoleName.ADMIN), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip, sortBy, sortOrder } = parsePagination(req, ['createdAt', 'email', 'lastName']);
    const search = req.query.search ? String(req.query.search).trim() : undefined;
    const roleFilter = req.query.role ? (String(req.query.role) as RoleName) : undefined;

    const where = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' as const } },
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(roleFilter ? { userRoles: { some: { role: { name: roleFilter } } } } : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          isActive: true,
          emailVerified: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: { include: { role: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const items = users.map((u) => ({
      ...u,
      roles: u.userRoles.map((ur) => ur.role.name),
      userRoles: undefined,
    }));

    res.json({ success: true, data: paginatedResponse(items, total, page, limit), requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, requireRoles(RoleName.ADMIN), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: paramStr(req), deletedAt: null },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        createdAt: true,
        userRoles: { include: { role: true } },
      },
    });
    if (!user) throw new NotFoundError('User');
    res.json({
      success: true,
      data: { ...user, roles: user.userRoles.map((ur) => ur.role.name), userRoles: undefined },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

const assignRolesSchema = z.object({
  roles: z.array(z.nativeEnum(RoleName)).min(1),
});

router.patch(
  '/:id/roles',
  authenticate,
  requireRoles(RoleName.ADMIN),
  validate({ body: assignRolesSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetUser = await prisma.user.findFirst({
        where: { id: paramStr(req), deletedAt: null },
        include: { userRoles: { include: { role: true } } },
      });
      if (!targetUser) throw new NotFoundError('User');

      const requestedRoles: RoleName[] = req.body.roles;
      const previousRoles = targetUser.userRoles.map((ur) => ur.role.name);

      await prisma.$transaction(async (tx) => {
        const roles = await tx.role.findMany({ where: { name: { in: requestedRoles } } });
        await tx.userRole.deleteMany({ where: { userId: targetUser.id } });
        for (const role of roles) {
          await tx.userRole.create({ data: { userId: targetUser.id, roleId: role.id } });
        }
        await AuditService.log(
          {
            actorId: req.user!.id,
            action: 'USER_ROLES_UPDATED',
            entityType: 'User',
            entityId: targetUser.id,
            requestId: req.requestId,
            before: { roles: previousRoles },
            after: { roles: requestedRoles },
          },
          tx,
        );
      });

      res.json({ success: true, data: { userId: targetUser.id, roles: requestedRoles }, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

const statusSchema = z.object({ isActive: z.boolean() });

router.patch(
  '/:id/status',
  authenticate,
  requireRoles(RoleName.ADMIN),
  validate({ body: statusSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await prisma.user.update({
        where: { id: paramStr(req) },
        data: { isActive: req.body.isActive },
        select: { id: true, email: true, isActive: true },
      });
      await AuditService.log({
        actorId: req.user!.id,
        action: 'USER_STATUS_UPDATED',
        entityType: 'User',
        entityId: user.id,
        requestId: req.requestId,
        after: { isActive: user.isActive },
      });
      res.json({ success: true, data: user, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
