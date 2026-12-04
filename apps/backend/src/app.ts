import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { logger } from './utils/logger';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import apiRouter from './routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  const allowedOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim());
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ].filter((value): value is string => Boolean(value));

  app.use((req, res, next) => {
    const requestHost = req.header('x-forwarded-host') || req.header('host');
    return cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin)) {
          cb(null, true);
          return;
        }
        try {
          const originHost = new URL(origin).host;
          if ((requestHost && originHost === requestHost) || vercelHosts.includes(originHost)) {
            cb(null, true);
            return;
          }
        } catch {
          // Ignore malformed Origin header and reject below
        }
        cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })(req, res, next);
  });

  app.use(compression());
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.requestId ?? '',
      }),
    );
  }

  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 5000 : 600,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 5000 : 50,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use(globalLimiter);
  app.use(`${env.API_PREFIX}/auth`, authLimiter);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'propertysphere-backend' });
  });

  app.use(env.API_PREFIX, apiRouter);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: `Route ${req.method} ${req.originalUrl} not found` },
      requestId: req.requestId,
    });
  });

  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
