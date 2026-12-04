import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from '../config/swagger';
import { prisma } from '../config/prisma';
import { getRedisClient } from '../config/redis';
import { env } from '../config/env';
import authRoutes from '../modules/auth/auth.routes';
import usersRoutes from '../modules/users/users.routes';
import propertiesRoutes from '../modules/properties/properties.routes';
import unitsRoutes from '../modules/units/units.routes';
import listingsRoutes from '../modules/listings/listings.routes';
import inquiriesRoutes from '../modules/inquiries/inquiries.routes';
import visitsRoutes from '../modules/visits/visits.routes';
import applicationsRoutes from '../modules/applications/applications.routes';
import leasesRoutes from '../modules/leases/leases.routes';
import rentRoutes from '../modules/rent/rent.routes';
import depositsRoutes from '../modules/deposits/deposits.routes';
import paymentsRoutes from '../modules/payments/payments.routes';
import maintenanceRoutes from '../modules/maintenance/maintenance.routes';
import documentsRoutes from '../modules/documents/documents.routes';
import notificationsRoutes from '../modules/notifications/notifications.routes';
import analyticsRoutes from '../modules/analytics/analytics.routes';
import auditRoutes from '../modules/audit/audit.routes';

const router = Router();

router.get('/health', async (_req, res) => {
  let postgresStatus: 'connected' | 'unreachable' = 'unreachable';
  let redisStatus: 'connected' | 'degraded' = 'degraded';
  let analyticsStatus: 'connected' | 'unreachable' = 'unreachable';

  try {
    await prisma.$queryRaw`SELECT 1`;
    postgresStatus = 'connected';
  } catch {
    postgresStatus = 'unreachable';
  }

  try {
    const redis = getRedisClient();
    if (redis) {
      await Promise.race([
        redis.ping(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000)),
      ]);
      redisStatus = 'connected';
    }
  } catch {
    redisStatus = 'degraded';
  }

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 1500);
    const r = await fetch(`${env.ANALYTICS_SERVICE_URL}${env.ANALYTICS_API_PREFIX}/health`, {
      signal: controller.signal,
    });
    clearTimeout(t);
    if (r.ok) analyticsStatus = 'connected';
  } catch {
    analyticsStatus = 'unreachable';
  }

  const healthy = postgresStatus === 'connected';
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    data: {
      status: healthy ? 'healthy' : 'unhealthy',
      service: 'propertysphere-backend',
      dependencies: { postgres: postgresStatus, redis: redisStatus, analytics: analyticsStatus },
      timestamp: new Date().toISOString(),
    },
  });
});

router.get('/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});
router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/properties', propertiesRoutes);
router.use('/', unitsRoutes);
router.use('/listings', listingsRoutes);
router.use('/inquiries', inquiriesRoutes);
router.use('/visits', visitsRoutes);
router.use('/applications', applicationsRoutes);
router.use('/leases', leasesRoutes);
router.use('/rent', rentRoutes);
router.use('/deposits', depositsRoutes);
router.use('/payments', paymentsRoutes);
router.use('/maintenance', maintenanceRoutes);
router.use('/documents', documentsRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/audit', auditRoutes);

export default router;
