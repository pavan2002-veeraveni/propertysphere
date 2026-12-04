import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { RoleName } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { AuditService } from '../audit/audit.service';
import { NotificationAdapters } from '../../integrations';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function signAccessToken(userId: string, email: string, roles: RoleName[]): string {
  return jwt.sign(
    { sub: userId, email, roles, type: 'access' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

export const AuthService = {
  async register(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    role?: 'PROSPECTIVE_TENANT' | 'PROPERTY_OWNER' | 'BROKER';
  }) {
    const email = input.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    // Never allow self-registration as ADMIN or FACILITY_MANAGER without admin assignment
    const allowedSelfRoles: RoleName[] = ['PROSPECTIVE_TENANT', 'PROPERTY_OWNER', 'BROKER'];
    const requestedRole: RoleName =
      input.role && allowedSelfRoles.includes(input.role) ? input.role : RoleName.PROSPECTIVE_TENANT;

    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

    const result = await prisma.$transaction(async (tx) => {
      const role = await tx.role.upsert({
        where: { name: requestedRole },
        update: {},
        create: { name: requestedRole, description: `${requestedRole} role` },
      });

      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          phone: input.phone,
          userRoles: {
            create: { roleId: role.id },
          },
          notificationPreferences: {
            create: { emailEnabled: true, smsEnabled: false, inAppEnabled: true },
          },
        },
        include: {
          userRoles: { include: { role: true } },
        },
      });

      await AuditService.log(
        {
          actorId: user.id,
          action: 'USER_REGISTERED',
          entityType: 'User',
          entityId: user.id,
          after: { email: user.email, role: requestedRole },
        },
        tx,
      );

      return user;
    });

    const roles = result.userRoles.map((ur) => ur.role.name);
    const tokens = await this.issueSessionTokens(result.id, result.email, roles);

    return {
      user: {
        id: result.id,
        email: result.email,
        firstName: result.firstName,
        lastName: result.lastName,
        phone: result.phone,
        roles,
      },
      ...tokens,
    };
  },

  async login(input: { email: string; password: string; userAgent?: string; ipAddress?: string }) {
    const email = input.email.toLowerCase().trim();
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }
    if (!user.isActive) {
      throw new ForbiddenError('Account is deactivated');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const roles = user.userRoles.map((ur) => ur.role.name);
    const tokens = await this.issueSessionTokens(user.id, user.email, roles, input.userAgent, input.ipAddress);

    await AuditService.log({
      actorId: user.id,
      action: 'USER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: input.ipAddress,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        roles,
      },
      ...tokens,
    };
  },

  async issueSessionTokens(
    userId: string,
    email: string,
    roles: RoleName[],
    userAgent?: string,
    ipAddress?: string,
    existingFamilyId?: string,
  ) {
    const accessToken = signAccessToken(userId, email, roles);
    const rawRefreshToken = `${uuidv4()}.${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hashToken(rawRefreshToken);
    const familyId = existingFamilyId ?? uuidv4();
    const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

    const record = await prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        familyId,
        expiresAt,
        userAgent,
        ipAddress,
      },
    });

    return { accessToken, refreshToken: rawRefreshToken, tokenId: record.id };
  },

  async refresh(rawRefreshToken: string, userAgent?: string, ipAddress?: string) {
    const tokenHash = hashToken(rawRefreshToken);

    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { userRoles: { include: { role: true } } },
        },
      },
    });

    if (!existing) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    // Reuse detection: if token was already revoked, revoke entire family!
    if (existing.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedError('Refresh token reuse detected; session family revoked');
    }

    if (existing.expiresAt < new Date()) {
      throw new UnauthorizedError('Refresh token has expired');
    }

    if (!existing.user.isActive || existing.user.deletedAt) {
      throw new ForbiddenError('Account is inactive');
    }

    const roles = existing.user.userRoles.map((ur) => ur.role.name);

    return prisma.$transaction(async (tx) => {
      const nextRawToken = `${uuidv4()}.${crypto.randomBytes(32).toString('hex')}`;
      const nextHash = hashToken(nextRawToken);
      const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

      const newToken = await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: nextHash,
          familyId: existing.familyId,
          expiresAt,
          userAgent,
          ipAddress,
        },
      });

      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedByTokenId: newToken.id },
      });

      const accessToken = signAccessToken(existing.user.id, existing.user.email, roles);
      return {
        accessToken,
        refreshToken: nextRawToken,
        user: {
          id: existing.user.id,
          email: existing.user.email,
          firstName: existing.user.firstName,
          lastName: existing.user.lastName,
          roles,
        },
      };
    });
  },

  async logout(userId: string, rawRefreshToken?: string) {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      await prisma.refreshToken.updateMany({
        where: { userId, tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else {
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  },

  async forgotPassword(email: string) {
    const user = await prisma.user.findFirst({ where: { email: email.toLowerCase().trim(), deletedAt: null } });
    if (!user) {
      // Do not leak user existence
      return { message: 'If an account exists, password reset instructions have been sent.' };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
    });

    await NotificationAdapters.sendEmail(
      user.email,
      'PropertySphere Password Reset',
      `Use this reset token within 60 minutes: ${rawToken}`,
    );

    return {
      message: 'If an account exists, password reset instructions have been sent.',
      ...(env.NODE_ENV !== 'production' ? { sandboxResetToken: rawToken } : {}),
    };
  },

  async resetPassword(rawToken: string, newPassword: string) {
    const tokenHash = hashToken(rawToken);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedError('Invalid or expired password reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      await tx.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  },

  async getMe(userId: string) {
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        avatarUrl: true,
        isActive: true,
        emailVerified: true,
        lastLoginAt: true,
        createdAt: true,
        userRoles: { include: { role: true } },
        tenantProfile: true,
      },
    });
    if (!user) throw new NotFoundError('User');

    return {
      ...user,
      roles: user.userRoles.map((ur: { role: { name: RoleName } }) => ur.role.name),
      userRoles: undefined,
    };
  },

  async updateMe(
    userId: string,
    input: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      tenantProfile?: {
        employmentStatus?: string;
        employerName?: string;
        annualIncome?: number;
        creditScoreBand?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
      };
    },
  ) {
    await prisma.$transaction(async (tx) => {
      if (input.firstName || input.lastName || input.phone !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: {
            ...(input.firstName ? { firstName: input.firstName.trim() } : {}),
            ...(input.lastName ? { lastName: input.lastName.trim() } : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
          },
        });
      }

      if (input.tenantProfile) {
        await tx.tenantProfile.upsert({
          where: { userId },
          update: input.tenantProfile,
          create: { userId, ...input.tenantProfile },
        });
      }
    });

    return this.getMe(userId);
  },
};
