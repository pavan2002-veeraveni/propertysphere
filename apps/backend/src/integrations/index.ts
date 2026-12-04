import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { BadGatewayError } from '../utils/errors';

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  formattedAddress: string;
  provider: string;
  isSandbox: boolean;
}

export const MapsAdapter = {
  async geocode(address: string): Promise<GeocodeResult> {
    if (env.MAPS_PROVIDER === 'mock') {
      // Deterministic Austin-area synthetic coordinates when running locally without paid Maps API key
      const hash = crypto.createHash('sha256').update(address).digest();
      const latOffset = ((hash[0] / 255) - 0.5) * 0.08;
      const lngOffset = ((hash[1] / 255) - 0.5) * 0.08;
      return {
        latitude: Number((30.2672 + latOffset).toFixed(6)),
        longitude: Number((-97.7431 + lngOffset).toFixed(6)),
        formattedAddress: address,
        provider: 'mock-maps',
        isSandbox: true,
      };
    }
    throw new BadGatewayError(`External maps provider ${env.MAPS_PROVIDER} requires live API credentials`);
  },
};

export interface StoredFile {
  storageKey: string;
  sizeBytes: number;
  checksumSha256: string;
  provider: string;
}

function resolveStorageBaseDir(): string {
  if (process.env.VERCEL === '1' && env.STORAGE_LOCAL_DIR === './storage') {
    return '/tmp/propertysphere-storage';
  }
  return env.STORAGE_LOCAL_DIR;
}

export const StorageAdapter = {
  async putObject(key: string, content: Buffer): Promise<StoredFile> {
    const checksumSha256 = crypto.createHash('sha256').update(content).digest('hex');
    if (env.STORAGE_PROVIDER === 'local') {
      const safeKey = key.replace(/\.\./g, '').replace(/^\/+/, '');
      const targetPath = path.resolve(resolveStorageBaseDir(), safeKey);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, content);
      return {
        storageKey: safeKey,
        sizeBytes: content.length,
        checksumSha256,
        provider: 'local-filesystem',
      };
    }
    throw new BadGatewayError(`Object storage provider ${env.STORAGE_PROVIDER} not configured`);
  },

  async getObject(storageKey: string): Promise<Buffer> {
    if (env.STORAGE_PROVIDER === 'local') {
      const safeKey = storageKey.replace(/\.\./g, '').replace(/^\/+/, '');
      const targetPath = path.resolve(resolveStorageBaseDir(), safeKey);
      return fs.readFile(targetPath);
    }
    throw new BadGatewayError(`Object storage provider ${env.STORAGE_PROVIDER} not configured`);
  },

  async deleteObject(storageKey: string): Promise<void> {
    if (env.STORAGE_PROVIDER === 'local') {
      const safeKey = storageKey.replace(/\.\./g, '').replace(/^\/+/, '');
      const targetPath = path.resolve(resolveStorageBaseDir(), safeKey);
      await fs.rm(targetPath, { force: true });
      return;
    }
  },
};

export interface EsignEnvelope {
  envelopeId: string;
  status: 'SENT' | 'SIGNED';
  signingUrl: string;
  isSandbox: boolean;
  disclaimer: string;
}

export const EsignAdapter = {
  async createSandboxEnvelope(leaseNumber: string, signerEmail: string): Promise<EsignEnvelope> {
    const envelopeId = `env_sandbox_${crypto.randomUUID().slice(0, 12)}`;
    logger.info({ envelopeId, leaseNumber, signerEmail }, 'Created sandbox e-signature envelope (non-binding)');
    return {
      envelopeId,
      status: 'SENT',
      signingUrl: `https://sandbox-esign.propertysphere.local/sign/${envelopeId}`,
      isSandbox: true,
      disclaimer: 'SANDBOX_ONLY: Non-legally-binding simulated e-signature envelope.',
    };
  },

  async completeSandboxSignature(envelopeId: string): Promise<{ envelopeId: string; signedAt: Date; isSandbox: boolean }> {
    return {
      envelopeId,
      signedAt: new Date(),
      isSandbox: true,
    };
  },
};

export interface PaymentIntentResult {
  provider: string;
  providerPaymentId: string;
  clientSecret: string;
  status: 'PROCESSING' | 'SUCCEEDED';
  isSandbox: boolean;
}

export const PaymentAdapter = {
  async createSandboxPaymentIntent(params: {
    amount: number;
    currency: string;
    idempotencyKey: string;
    timeoutMs?: number;
  }): Promise<PaymentIntentResult> {
    const timeoutMs = params.timeoutMs ?? 5000;
    if (timeoutMs <= 0) {
      throw new BadGatewayError('Payment gateway timeout simulated');
    }
    const providerPaymentId = `pi_sandbox_${crypto
      .createHash('sha256')
      .update(params.idempotencyKey)
      .digest('hex')
      .slice(0, 18)}`;

    return {
      provider: 'sandbox',
      providerPaymentId,
      clientSecret: `${providerPaymentId}_secret_sandbox`,
      status: 'PROCESSING',
      isSandbox: true,
    };
  },

  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
    if (!signatureHeader) return false;
    const expected = crypto
      .createHmac('sha256', env.PAYMENT_WEBHOOK_SECRET)
      .update(rawPayload)
      .digest('hex');
    const provided = signatureHeader.replace(/^sha256=/, '').trim();
    if (expected.length !== provided.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
  },

  signWebhookPayload(rawPayload: string): string {
    const sig = crypto
      .createHmac('sha256', env.PAYMENT_WEBHOOK_SECRET)
      .update(rawPayload)
      .digest('hex');
    return `sha256=${sig}`;
  },
};

export const NotificationAdapters = {
  async sendEmail(to: string, subject: string, body: string): Promise<{ messageId: string; isMock: boolean }> {
    const messageId = `mail_mock_${crypto.randomUUID().slice(0, 10)}`;
    logger.info({ to, subject, bodyLength: body.length, messageId }, 'Dispatched email via mock adapter');
    return { messageId, isMock: true };
  },

  async sendSms(to: string, message: string): Promise<{ messageId: string; isMock: boolean }> {
    const messageId = `sms_mock_${crypto.randomUUID().slice(0, 10)}`;
    logger.info({ to, messageLength: message.length, messageId }, 'Dispatched SMS via mock adapter');
    return { messageId, isMock: true };
  },
};
