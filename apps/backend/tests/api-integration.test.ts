import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleName } from '@prisma/client';
import { env } from '../src/config/env';
import { PaymentAdapter } from '../src/integrations';

// Mock Prisma client to verify all Express routes, middleware, RBAC, resource-level auth,
// state transitions, and incident regressions without requiring an external DB daemon during unit/API CI.
const mockPrisma = vi.hoisted(() => ({
  property: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  propertyOwner: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  propertyBroker: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  unit: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  listing: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  listingHistory: {
    create: vi.fn(),
  },
  application: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  lease: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  leaseEvent: { create: vi.fn() },
  leaseRenewal: { create: vi.fn() },
  rentSchedule: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
  },
  rentTransaction: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  deposit: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  depositTransaction: { create: vi.fn() },
  payment: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
  paymentWebhookEvent: { findUnique: vi.fn(), create: vi.fn() },
  maintenanceRequest: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
  maintenanceUpdate: { create: vi.fn() },
  maintenanceExpense: { create: vi.fn(), aggregate: vi.fn() },
  document: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  notification: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  backgroundJobLog: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  auditLog: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  role: { findUnique: vi.fn(), upsert: vi.fn() },
  userRole: { upsert: vi.fn() },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock('../src/config/prisma', () => ({ prisma: mockPrisma }));

import { createApp } from '../src/app';

const app = createApp();

function makeToken(id: string, email: string, roles: RoleName[]) {
  return jwt.sign({ sub: id, email, roles, type: 'access' }, env.JWT_ACCESS_SECRET, { expiresIn: '15m' });
}

const OWNER_ID = '11111111-1111-4111-8111-111111111102';
const OTHER_OWNER_ID = '11111111-1111-4111-8111-111111111999';
const TENANT_ID = '11111111-1111-4111-8111-111111111104';
const OTHER_TENANT_ID = '11111111-1111-4111-8111-111111111105';
const PROP_ID = '22222222-2222-4222-8222-222222222201';
const UNIT_ID = '33333333-3333-4333-8333-333333333302';
const LISTING_ID = '44444444-4444-4444-8444-444444444401';

describe('PropertySphere Core API Integration & Security Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma));
    mockPrisma.backgroundJobLog.findUnique.mockResolvedValue(null);
    mockPrisma.backgroundJobLog.create.mockResolvedValue({ id: 'job-1' });
    mockPrisma.backgroundJobLog.update.mockResolvedValue({});
    mockPrisma.notification.create.mockResolvedValue({ id: 'notif-1' });
    mockPrisma.auditLog.create.mockResolvedValue({ id: 'audit-1' });
  });

  it('1. Rejects unauthenticated access to protected endpoints', async () => {
    const res = await request(app).get('/api/v1/properties');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('2. Prevents unauthorized property modification by non-owner (Assessment 04 & 12)', async () => {
    const otherOwnerToken = makeToken(OTHER_OWNER_ID, 'intruder@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    mockPrisma.property.findFirst.mockResolvedValue({ id: PROP_ID, name: 'Barton Creek', deletedAt: null });
    mockPrisma.propertyOwner.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .patch(`/api/v1/properties/${PROP_ID}`)
      .set('Authorization', `Bearer ${otherOwnerToken}`)
      .send({ name: 'Hijacked Property' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('3. Prevents unauthorized access to private tenant documents (Incident 4 & Assessment 04)', async () => {
    const intruderToken = makeToken(OTHER_TENANT_ID, 'aria@propertysphere.local', [RoleName.PROSPECTIVE_TENANT]);
    mockPrisma.document.findFirst.mockResolvedValue({
      id: 'doc-1',
      ownerId: TENANT_ID,
      propertyId: PROP_ID,
      isPrivate: true,
      deletedAt: null,
      permissions: [],
      leaseLinks: [{ lease: { primaryTenantId: TENANT_ID, ownerId: OWNER_ID } }],
      applicationLinks: [],
      maintenanceRequestId: null,
    });
    mockPrisma.propertyOwner.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/documents/doc-1')
      .set('Authorization', `Bearer ${intruderToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('4. Prevents duplicate rental applications for the same unit & applicant (Incident 2 & Assessment 12)', async () => {
    const tenantToken = makeToken(OTHER_TENANT_ID, 'aria@propertysphere.local', [RoleName.PROSPECTIVE_TENANT]);
    mockPrisma.application.findUnique.mockResolvedValue(null);
    mockPrisma.listing.findFirst.mockResolvedValue({
      id: LISTING_ID,
      unitId: UNIT_ID,
      status: 'PUBLISHED',
      unit: { id: UNIT_ID, status: 'AVAILABLE' },
    });
    mockPrisma.application.findFirst.mockResolvedValue({ id: 'existing-app-1', status: 'SUBMITTED' });

    const res = await request(app)
      .post('/api/v1/applications')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        listingId: LISTING_ID,
        desiredMoveIn: '2027-01-01',
        monthlyIncome: 8500,
        occupantsCount: 1,
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('5. Approving an application never automatically creates or activates a lease (Assessment 07)', async () => {
    const ownerToken = makeToken(OWNER_ID, 'owner@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    mockPrisma.application.findUnique.mockResolvedValue({
      id: 'app-1',
      applicantId: OTHER_TENANT_ID,
      status: 'UNDER_REVIEW',
      unit: { id: UNIT_ID, propertyId: PROP_ID },
      listing: { id: LISTING_ID, title: 'Unit A-308' },
    });
    mockPrisma.propertyOwner.findUnique.mockResolvedValue({ propertyId: PROP_ID, ownerId: OWNER_ID });
    mockPrisma.application.update.mockResolvedValue({ id: 'app-1', status: 'APPROVED' });

    const res = await request(app)
      .post('/api/v1/applications/app-1/approve')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('APPROVED');
    expect(mockPrisma.lease.create).not.toHaveBeenCalled();
    expect(mockPrisma.lease.update).not.toHaveBeenCalled();
  });

  it('6. Prevents overlapping active lease activation on the same unit (Assessment 03, 07, 12)', async () => {
    const ownerToken = makeToken(OWNER_ID, 'owner@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    const targetLease = {
      id: 'lease-new',
      unitId: UNIT_ID,
      propertyId: PROP_ID,
      primaryTenantId: OTHER_TENANT_ID,
      ownerId: OWNER_ID,
      leaseNumber: 'PS-2026-0002',
      startDate: new Date('2026-10-01'),
      endDate: new Date('2027-09-30'),
      status: 'PENDING_SIGNATURE',
      deletedAt: null,
    };

    mockPrisma.lease.findFirst
      .mockResolvedValueOnce(targetLease) // assertLeaseReadAccess
      .mockResolvedValueOnce(targetLease) // inside transaction
      .mockResolvedValueOnce({ id: 'lease-existing', leaseNumber: 'PS-2026-0001', status: 'ACTIVE' }); // overlap check
    mockPrisma.propertyOwner.findUnique.mockResolvedValue({ propertyId: PROP_ID, ownerId: OWNER_ID });

    const res = await request(app)
      .post('/api/v1/leases/lease-new/activate')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.message).toContain('overlapping active lease');
  });

  it('7. Prevents publishing a listing for an already occupied unit (Incident 1 regression)', async () => {
    const ownerToken = makeToken(OWNER_ID, 'owner@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    mockPrisma.listing.findFirst.mockResolvedValue({
      id: LISTING_ID,
      unitId: UNIT_ID,
      propertyId: PROP_ID,
      status: 'UNPUBLISHED',
      unit: { id: UNIT_ID, status: 'OCCUPIED' },
    });
    mockPrisma.propertyOwner.findUnique.mockResolvedValue({ propertyId: PROP_ID, ownerId: OWNER_ID });
    mockPrisma.lease.findFirst.mockResolvedValue({ id: 'active-lease-1', status: 'ACTIVE' });

    const res = await request(app)
      .post(`/api/v1/listings/${LISTING_ID}/publish`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(409);
  });

  it('8. Rejects deposit over-refund and processes valid deposit settlement (Assessment 12)', async () => {
    const ownerToken = makeToken(OWNER_ID, 'owner@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    mockPrisma.deposit.findUnique.mockResolvedValue({
      id: 'dep-1',
      amountHeld: 2000,
      amountRefunded: 0,
      amountDeducted: 0,
      lease: { propertyId: PROP_ID },
    });
    mockPrisma.propertyOwner.findUnique.mockResolvedValue({ propertyId: PROP_ID, ownerId: OWNER_ID });

    const overRes = await request(app)
      .post('/api/v1/deposits/dep-1/refund')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ refundAmount: 1800, deductionAmount: 500, reason: 'Cleaning' });

    expect(overRes.status).toBe(422);

    mockPrisma.deposit.update.mockResolvedValue({ id: 'dep-1', status: 'REFUNDED', amountRefunded: 1800, amountDeducted: 200 });
    const okRes = await request(app)
      .post('/api/v1/deposits/dep-1/refund')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ refundAmount: 1800, deductionAmount: 200, reason: 'Carpet cleaning' });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('REFUNDED');
  });

  it('9. Deduplicates payment webhooks and blocks payment amount mismatch (Incident 3 & Assessment 12)', async () => {
    const mismatchPayload = {
      eventId: 'evt_mismatch_1',
      eventType: 'payment.succeeded',
      providerPaymentId: 'pi_sandbox_123',
      amount: 100, // mismatch vs recorded 2850
    };
    const rawMismatch = JSON.stringify(mismatchPayload);
    const sigMismatch = PaymentAdapter.signWebhookPayload(rawMismatch);

    mockPrisma.paymentWebhookEvent.findUnique.mockResolvedValueOnce(null);
    mockPrisma.payment.findUnique.mockResolvedValueOnce({
      id: 'pay-1',
      amount: 2850,
      providerPaymentId: 'pi_sandbox_123',
      status: 'PROCESSING',
    });

    const mismatchRes = await request(app)
      .post('/api/v1/payments/webhooks/sandbox')
      .set('x-webhook-signature', sigMismatch)
      .send(mismatchPayload);

    expect(mismatchRes.status).toBe(409);

    // Duplicate webhook event test
    const dupPayload = {
      eventId: 'evt_dup_1',
      eventType: 'payment.succeeded',
      providerPaymentId: 'pi_sandbox_123',
      amount: 2850,
    };
    const sigDup = PaymentAdapter.signWebhookPayload(JSON.stringify(dupPayload));
    mockPrisma.paymentWebhookEvent.findUnique.mockResolvedValueOnce({ id: 'wh-1', providerEventId: 'evt_dup_1' });

    const dupRes = await request(app)
      .post('/api/v1/payments/webhooks/sandbox')
      .set('x-webhook-signature', sigDup)
      .send(dupPayload);

    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.duplicate).toBe(true);
  });

  it('10. Calculates overdue rent arrears accurately (Assessment 02 & 12)', async () => {
    const ownerToken = makeToken(OWNER_ID, 'owner@propertysphere.local', [RoleName.PROPERTY_OWNER]);
    mockPrisma.propertyOwner.findMany.mockResolvedValue([{ propertyId: PROP_ID }]);
    mockPrisma.propertyBroker.findMany.mockResolvedValue([]);
    mockPrisma.rentSchedule.findMany.mockResolvedValue([
      {
        id: 'rs-1',
        dueDate: new Date(Date.now() - 10 * 86400_000),
        amountDue: 2850,
        lateFee: 75,
        amountPaid: 1400,
        status: 'PARTIAL',
      },
    ]);

    const res = await request(app)
      .get('/api/v1/rent/arrears')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.totalArrears).toBe(1525);
  });
});
