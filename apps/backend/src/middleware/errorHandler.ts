import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId;

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
      requestId,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        success: false,
        error: {
          code: 'UNIQUE_CONSTRAINT_VIOLATION',
          message: 'A record with the provided unique identifier already exists',
        },
        requestId,
      });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Requested record was not found',
        },
        requestId,
      });
      return;
    }
    if (err.code === 'P2034') {
      res.status(409).json({
        success: false,
        error: {
          code: 'CONCURRENT_MODIFICATION_CONFLICT',
          message: 'Concurrent transaction conflict detected; retry or verify state',
        },
        requestId,
      });
      return;
    }
    if (err.code === 'P2004' || err.message.includes('no_overlapping_active_leases')) {
      res.status(409).json({
        success: false,
        error: {
          code: 'OVERLAPPING_ACTIVE_LEASE',
          message: 'Unit already has an overlapping active lease for the requested date range',
        },
        requestId,
      });
      return;
    }
  }

  const message = err instanceof Error ? err.message : 'Unexpected server error';
  if (message.includes('could not serialize access') || message.includes('40001')) {
    res.status(409).json({
      success: false,
      error: {
        code: 'CONCURRENT_MODIFICATION_CONFLICT',
        message: 'Concurrent transaction conflict detected; retry or verify state',
      },
      requestId,
    });
    return;
  }
  if (message.includes('no_overlapping_active_leases') || message.includes('23P01')) {
    res.status(409).json({
      success: false,
      error: {
        code: 'OVERLAPPING_ACTIVE_LEASE',
        message: 'Unit already has an overlapping active lease for the requested date range',
      },
      requestId,
    });
    return;
  }

  logger.error({ err, requestId, path: req.originalUrl, method: req.method }, 'Unhandled error');

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    },
    requestId,
  });
}
