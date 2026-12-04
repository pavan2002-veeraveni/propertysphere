import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),
  API_PREFIX: z.string().default('/api/v1'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  DATABASE_URL: z
    .string()
    .default('postgresql://propertysphere:propertysphere_dev_password@localhost:5432/propertysphere?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(16).default('propertysphere-dev-access-secret-key-2026'),
  JWT_REFRESH_SECRET: z.string().min(16).default('propertysphere-dev-refresh-secret-key-2026'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
  ANALYTICS_SERVICE_URL: z.string().default('http://127.0.0.1:8000'),
  ANALYTICS_API_PREFIX: z.string().default('/analytics/v1'),
  ANALYTICS_INTERNAL_TOKEN: z.string().default('propertysphere-internal-token-2026'),
  MAPS_PROVIDER: z.enum(['mock', 'mapbox', 'google']).default('mock'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  ESIGN_PROVIDER: z.enum(['sandbox', 'docusign']).default('sandbox'),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'stripe']).default('sandbox'),
  PAYMENT_WEBHOOK_SECRET: z.string().default('sandbox-webhook-hmac-secret'),
  EMAIL_PROVIDER: z.enum(['mock', 'smtp']).default('mock'),
  SMS_PROVIDER: z.enum(['mock', 'twilio']).default('mock'),
});

export const env = envSchema.parse(process.env);
