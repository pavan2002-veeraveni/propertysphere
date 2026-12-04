import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RoleName } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface AuthUser {
  id: string;
  email: string;
  roles: RoleName[];
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

interface JwtPayload {
  sub: string;
  email: string;
  roles: RoleName[];
  type: 'access';
}

function extractToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.accessToken;
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    next(new UnauthorizedError('Missing access token'));
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    if (decoded.type !== 'access' || !decoded.sub) {
      next(new UnauthorizedError('Invalid access token'));
      return;
    }
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      roles: decoded.roles ?? [],
    };
    next();
  } catch {
    next(new UnauthorizedError('Invalid or expired access token'));
  }
}

export function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload;
    if (decoded.type === 'access' && decoded.sub) {
      req.user = {
        id: decoded.sub,
        email: decoded.email,
        roles: decoded.roles ?? [],
      };
    }
  } catch {
    // Ignore invalid optional tokens on public routes
  }
  next();
}

export function requireRoles(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (req.user.roles.includes(RoleName.ADMIN)) {
      next();
      return;
    }
    const hasRole = req.user.roles.some((role) => allowedRoles.includes(role));
    if (!hasRole) {
      next(new ForbiddenError(`Requires one of roles: ${allowedRoles.join(', ')}`));
      return;
    }
    next();
  };
}

export function requirePermission(permissionCode: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (req.user.roles.includes(RoleName.ADMIN)) {
      next();
      return;
    }
    try {
      const granted = await prisma.rolePermission.findFirst({
        where: {
          permission: { code: permissionCode },
          role: { userRoles: { some: { userId: req.user.id } } },
        },
      });
      if (!granted) {
        next(new ForbiddenError(`Missing required permission: ${permissionCode}`));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
