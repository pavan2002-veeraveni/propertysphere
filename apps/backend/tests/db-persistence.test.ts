import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { PaymentAdapter } from '../src/integrations';

const runLive = process.env.RUN_LIVE_DB_TESTS === 'true';

describe.skipIf(!runLive)('PropertySphere Live PostgreSQL Persistence & Lifecycle Tests', () => {
  const app = createApp();
  const createdPropertyIds: string[] = [];

  afterAll(async () => {
    // Cleanup only synthetic records created by this test run
    for (const propId of createdPropertyIds) {
      await prisma.lease.deleteMany({ where: { propertyId: propId } });
      await prisma.listing.deleteMany({ where: { propertyId: propId } });
      await prisma.unit.deleteMany({ where: { propertyId: propId } });
      await prisma.property.deleteMany({ where: { id: propId } });
    }
    await prisma.$disconnect();
  });

  it('executes full rental lifecycle end-to-end against real PostgreSQL with constraints', async () => {
    // 1. Login seeded Owner & Prospective Tenant
    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = ownerLogin.body.data.accessToken as string;
    const ownerRefresh = ownerLogin.body.data.refreshToken as string;

    // Verify Refresh Token Rotation + Reuse Detection
    const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: ownerRefresh });
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.refreshToken).not.toBe(ownerRefresh);
    const reuseAttempt = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: ownerRefresh });
    expect(reuseAttempt.status).toBe(401);

    const tenantLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'prospect@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    expect(tenantLogin.status).toBe(200);
    const tenantToken = tenantLogin.body.data.accessToken as string;

    // 2. Owner creates Property -> Unit -> Listing -> Publish
    const propRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: `Live DB Test Tower ${Date.now()}`,
        propertyType: 'APARTMENT',
        addressLine1: '900 Congress Ave',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
        latitude: 30.271,
        longitude: -97.742,
        estimatedValue: 1500000,
      });
    expect(propRes.status).toBe(201);
    const propId = propRes.body.data.id as string;
    createdPropertyIds.push(propId);

    const unitRes = await request(app)
      .post(`/api/v1/properties/${propId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitNumber: 'T-101',
        floor: 1,
        bedrooms: 2,
        bathrooms: 2,
        areaSqft: 1100,
        baseRent: 2400,
        securityDepositAmount: 2400,
      });
    expect(unitRes.status).toBe(201);
    const unitId = unitRes.body.data.id as string;

    const listingRes = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId,
        title: 'Live DB Test 2BR Suite',
        monthlyRent: 2400,
        securityDeposit: 2400,
        availableFrom: '2027-01-01',
      });
    expect(listingRes.status).toBe(201);
    const listingId = listingRes.body.data.id as string;

    const pubRes = await request(app)
      .post(`/api/v1/listings/${listingId}/publish`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe('PUBLISHED');

    // 3. Tenant submits Application + Duplicate Prevention verified in PostgreSQL
    const appRes = await request(app)
      .post('/api/v1/applications')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        listingId,
        desiredMoveIn: '2027-01-01',
        monthlyIncome: 9200,
        occupantsCount: 2,
      });
    expect(appRes.status).toBe(201);
    const appId = appRes.body.data.id as string;

    const dupAppRes = await request(app)
      .post('/api/v1/applications')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        listingId,
        desiredMoveIn: '2027-01-01',
        monthlyIncome: 9200,
        occupantsCount: 2,
      });
    expect(dupAppRes.status).toBe(409);

    // 4. Owner approves application (no auto-lease created!)
    const approveRes = await request(app)
      .post(`/api/v1/applications/${appId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');
    const leasesBefore = await prisma.lease.count({ where: { applicationId: appId } });
    expect(leasesBefore).toBe(0);

    // 5. Draft Lease -> Submit Approval -> Send E-Sign -> Activate
    const draftRes = await request(app)
      .post('/api/v1/leases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId,
        applicationId: appId,
        startDate: '2027-01-01',
        endDate: '2027-03-31',
        monthlyRent: 2400,
        securityDeposit: 2400,
      });
    expect(draftRes.status).toBe(201);
    const leaseId = draftRes.body.data.id as string;

    // Premature activation from DRAFT must fail
    const badActivate = await request(app)
      .post(`/api/v1/leases/${leaseId}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(badActivate.status).toBe(422);

    await request(app).post(`/api/v1/leases/${leaseId}/submit-approval`).set('Authorization', `Bearer ${ownerToken}`);
    await request(app).post(`/api/v1/leases/${leaseId}/send-signature`).set('Authorization', `Bearer ${ownerToken}`);

    const activateRes = await request(app)
      .post(`/api/v1/leases/${leaseId}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.data.status).toBe('ACTIVE');

    // Verify PostgreSQL persisted rent schedules, deposit, unit=OCCUPIED, listing=LEASED
    const schedules = await prisma.rentSchedule.findMany({ where: { leaseId } });
    expect(schedules).toHaveLength(3);
    const updatedUnit = await prisma.unit.findUnique({ where: { id: unitId } });
    expect(updatedUnit?.status).toBe('OCCUPIED');
    const updatedListing = await prisma.listing.findUnique({ where: { id: listingId } });
    expect(updatedListing?.status).toBe('LEASED');

    // 6. Overlapping Active Lease Prevention in PostgreSQL
    const overlapDraft = await request(app)
      .post('/api/v1/leases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId,
        primaryTenantId: tenantLogin.body.data.user.id,
        startDate: '2027-02-01',
        endDate: '2027-06-30',
        monthlyRent: 2500,
        securityDeposit: 2500,
      });
    expect(overlapDraft.status).toBe(201);
    const overlapId = overlapDraft.body.data.id as string;
    await request(app).post(`/api/v1/leases/${overlapId}/send-signature`).set('Authorization', `Bearer ${ownerToken}`);
    const overlapActivate = await request(app)
      .post(`/api/v1/leases/${overlapId}/activate`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(overlapActivate.status).toBe(409);

    // 7. Sandbox Payment + Webhook Idempotency against PostgreSQL
    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        leaseId,
        rentScheduleId: schedules[0].id,
        amount: 2400,
        idempotencyKey: `live-pay-${leaseId}`,
        autoConfirmSandbox: false,
      });
    expect(payRes.status).toBe(201);
    const providerPaymentId = payRes.body.data.payment.providerPaymentId as string;

    const whPayload = {
      eventId: `evt_live_${leaseId}`,
      eventType: 'payment.succeeded',
      providerPaymentId,
      amount: 2400,
    };
    const whSig = PaymentAdapter.signWebhookPayload(JSON.stringify(whPayload));
    const whRes = await request(app)
      .post('/api/v1/payments/webhooks/sandbox')
      .set('x-webhook-signature', whSig)
      .send(whPayload);
    expect(whRes.status).toBe(200);
    expect(whRes.body.data.processed).toBe(true);

    const paidSchedule = await prisma.rentSchedule.findUnique({ where: { id: schedules[0].id } });
    expect(paidSchedule?.status).toBe('PAID');
    expect(Number(paidSchedule?.amountPaid)).toBe(2400);

    // Replay same webhook -> idempotent duplicate: true
    const whReplay = await request(app)
      .post('/api/v1/payments/webhooks/sandbox')
      .set('x-webhook-signature', whSig)
      .send(whPayload);
    expect(whReplay.status).toBe(200);
    expect(whReplay.body.data.duplicate).toBe(true);

    // 7b. Payment Refund Idempotency & Over-Refund Guard
    const paymentId = payRes.body.data.payment.id as string;
    const payRefund1 = await request(app)
      .post(`/api/v1/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', `pay-refund-${paymentId}`)
      .send({ amount: 500, reason: 'Overpayment adjustment' });
    expect(payRefund1.status).toBe(201);

    const payRefundReplay = await request(app)
      .post(`/api/v1/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', `pay-refund-${paymentId}`)
      .send({ amount: 500, reason: 'Overpayment adjustment' });
    expect(payRefundReplay.status).toBe(200);
    expect(payRefundReplay.body.deduplicated).toBe(true);

    const payOverRefund = await request(app)
      .post(`/api/v1/payments/${paymentId}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', `pay-refund-over-${paymentId}`)
      .send({ amount: 2500, reason: 'Excess refund' });
    expect(payOverRefund.status).toBe(422);

    // 7c. Deposit Refund Idempotency
    const dep = await prisma.deposit.findFirst({ where: { leaseId } });
    expect(dep).toBeTruthy();
    const depRefund1 = await request(app)
      .post(`/api/v1/deposits/${dep!.id}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', `dep-refund-${dep!.id}`)
      .send({ refundAmount: 1000, deductionAmount: 0, reason: 'Partial early refund' });
    expect(depRefund1.status).toBe(200);

    const depRefundReplay = await request(app)
      .post(`/api/v1/deposits/${dep!.id}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Idempotency-Key', `dep-refund-${dep!.id}`)
      .send({ refundAmount: 1000, deductionAmount: 0, reason: 'Partial early refund' });
    expect(depRefundReplay.status).toBe(200);
    expect(depRefundReplay.body.deduplicated).toBe(true);
    const depAfter = await prisma.deposit.findUnique({ where: { id: dep!.id } });
    expect(Number(depAfter?.amountRefunded)).toBe(1000);

    // 8. Private Document ACL & Owner Data Isolation in PostgreSQL
    const docRes = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({ title: 'Live_Secret_Income.pdf', category: 'INCOME_PROOF', isPrivate: true });
    expect(docRes.status).toBe(201);
    const docId = docRes.body.data.id as string;

    const otherTenant = await request(app).post('/api/v1/auth/login').send({
      email: 'tenant@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    const forbiddenDoc = await request(app)
      .get(`/api/v1/documents/${docId}`)
      .set('Authorization', `Bearer ${otherTenant.body.data.accessToken}`);
    expect(forbiddenDoc.status).toBe(403);

    // Owner Isolation: Register a second owner and verify 403 on first owner's property & deposit
    const secondOwnerEmail = `owner2-${Date.now()}@propertysphere.local`;
    const owner2Reg = await request(app).post('/api/v1/auth/register').send({
      email: secondOwnerEmail,
      password: 'Password@2026!',
      firstName: 'Second',
      lastName: 'Owner',
      role: 'PROPERTY_OWNER',
    });
    expect(owner2Reg.status).toBe(201);
    const owner2Token = owner2Reg.body.data.accessToken as string;

    const owner2ReadProp = await request(app)
      .get(`/api/v1/properties/${propId}`)
      .set('Authorization', `Bearer ${owner2Token}`);
    expect(owner2ReadProp.status).toBe(403);

    const owner2RefundDep = await request(app)
      .post(`/api/v1/deposits/${dep!.id}/refund`)
      .set('Authorization', `Bearer ${owner2Token}`)
      .send({ refundAmount: 100, deductionAmount: 0, reason: 'Unauthorized' });
    expect(owner2RefundDep.status).toBe(403);

    // 9. Concurrent Lease Activation Race Condition Test on a fresh unit
    const unit2Res = await request(app)
      .post(`/api/v1/properties/${propId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitNumber: 'RACE-1',
        floor: 1,
        bedrooms: 1,
        bathrooms: 1,
        areaSqft: 700,
        baseRent: 1800,
        securityDepositAmount: 1800,
      });
    const unit2Id = unit2Res.body.data.id as string;

    const lA = await request(app)
      .post('/api/v1/leases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId: unit2Id,
        primaryTenantId: tenantLogin.body.data.user.id,
        startDate: '2027-05-01',
        endDate: '2028-04-30',
        monthlyRent: 1800,
        securityDeposit: 1800,
      });
    const lB = await request(app)
      .post('/api/v1/leases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId: unit2Id,
        primaryTenantId: otherTenant.body.data.user.id,
        startDate: '2027-06-01',
        endDate: '2028-05-31',
        monthlyRent: 1800,
        securityDeposit: 1800,
      });
    await request(app).post(`/api/v1/leases/${lA.body.data.id}/send-signature`).set('Authorization', `Bearer ${ownerToken}`);
    await request(app).post(`/api/v1/leases/${lB.body.data.id}/send-signature`).set('Authorization', `Bearer ${ownerToken}`);

    const [race1, race2] = await Promise.all([
      request(app).post(`/api/v1/leases/${lA.body.data.id}/activate`).set('Authorization', `Bearer ${ownerToken}`),
      request(app).post(`/api/v1/leases/${lB.body.data.id}/activate`).set('Authorization', `Bearer ${ownerToken}`),
    ]);
    const statuses = [race1.status, race2.status].sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBe(409);

    await prisma.user.deleteMany({ where: { email: secondOwnerEmail } });
  });
});
