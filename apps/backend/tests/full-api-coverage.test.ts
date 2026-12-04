import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const runLive = process.env.RUN_LIVE_DB_TESTS === 'true';

describe.skipIf(!runLive)('PropertySphere Full Endpoint & Role Coverage (Live PostgreSQL)', () => {
  const app = createApp();
  const cleanupPropertyIds: string[] = [];
  const cleanupEmails: string[] = [];

  afterAll(async () => {
    for (const propId of cleanupPropertyIds) {
      await prisma.maintenanceRequest.deleteMany({ where: { propertyId: propId } });
      await prisma.lease.deleteMany({ where: { propertyId: propId } });
      await prisma.listing.deleteMany({ where: { propertyId: propId } });
      await prisma.unit.deleteMany({ where: { propertyId: propId } });
      await prisma.property.deleteMany({ where: { id: propId } });
    }
    for (const email of cleanupEmails) {
      await prisma.user.deleteMany({ where: { email } });
    }
    await prisma.$disconnect();
  });

  it('covers auth profile/reset, admin users/audit, broker CRM, maintenance, rent scan, lease renew/terminate, and SQL haversine', async () => {
    // 1. SQL haversine_km function verification in live PostgreSQL
    const geoSql = await prisma.$queryRaw<Array<{ dist: number }>>`
      SELECT haversine_km(30.2672, -97.7431, 30.2615, -97.7612) AS dist
    `;
    expect(Number(geoSql[0].dist)).toBeGreaterThan(1.5);
    expect(Number(geoSql[0].dist)).toBeLessThan(2.5);

    // 2. Register, Forgot/Reset Password, Update Me, Logout
    const testEmail = `coverage-${Date.now()}@propertysphere.local`;
    cleanupEmails.push(testEmail);
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: testEmail,
      password: 'OldPassword@2026!',
      firstName: 'Cov',
      lastName: 'User',
      role: 'PROSPECTIVE_TENANT',
    });
    expect(reg.status).toBe(201);
    const userId = reg.body.data.user.id as string;

    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({ email: testEmail });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.data.sandboxResetToken as string;
    expect(resetToken).toBeTruthy();

    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      newPassword: 'NewPassword@2026!',
    });
    expect(reset.status).toBe(200);

    const loginNew = await request(app).post('/api/v1/auth/login').send({
      email: testEmail,
      password: 'NewPassword@2026!',
    });
    expect(loginNew.status).toBe(200);
    const userToken = loginNew.body.data.accessToken as string;

    const patchMe = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        phone: '+1-512-555-0190',
        tenantProfile: { employerName: 'TestCorp', annualIncome: 95000 },
      });
    expect(patchMe.status).toBe(200);
    expect(patchMe.body.data.tenantProfile.employerName).toBe('TestCorp');

    // Non-admin blocked from Admin /users and /audit/logs
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${userToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/audit/logs').set('Authorization', `Bearer ${userToken}`)).status).toBe(403);

    // 3. Admin Users, Roles, Status & Audit Logs
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    const adminToken = adminLogin.body.data.accessToken as string;

    const usersList = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${adminToken}`);
    expect(usersList.status).toBe(200);
    expect(usersList.body.data.items.length).toBeGreaterThanOrEqual(6);

    const roleUpdate = await request(app)
      .patch(`/api/v1/users/${userId}/roles`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roles: ['PROSPECTIVE_TENANT', 'ACTIVE_TENANT'] });
    expect(roleUpdate.status).toBe(200);

    const statusUpdate = await request(app)
      .patch(`/api/v1/users/${userId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(statusUpdate.status).toBe(200);

    const auditLogs = await request(app).get('/api/v1/audit/logs').set('Authorization', `Bearer ${adminToken}`);
    expect(auditLogs.status).toBe(200);
    expect(auditLogs.body.data.items.length).toBeGreaterThan(0);

    // 4. Owner Property/Unit/Broker/Listing + Inquiry/Visit + Lease Renew/Terminate
    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    const ownerToken = ownerLogin.body.data.accessToken as string;

    const brokerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'broker@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    const brokerToken = brokerLogin.body.data.accessToken as string;
    const brokerId = brokerLogin.body.data.user.id as string;

    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: `Full Coverage Plaza ${Date.now()}`,
        propertyType: 'CONDO',
        addressLine1: '500 E 4th St',
        city: 'Austin',
        state: 'TX',
        postalCode: '78701',
      });
    expect(prop.status).toBe(201);
    const propId = prop.body.data.id as string;
    cleanupPropertyIds.push(propId);

    expect(
      (
        await request(app)
          .patch(`/api/v1/properties/${propId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ yearBuilt: 2024 })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post(`/api/v1/properties/${propId}/brokers`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ brokerId, commissionRate: 4.5 })
      ).status,
    ).toBe(201);

    const unit1 = await request(app)
      .post(`/api/v1/properties/${propId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ unitNumber: 'U1', bedrooms: 1, bathrooms: 1, areaSqft: 750, baseRent: 1900, securityDepositAmount: 1900 });
    const unit2 = await request(app)
      .post(`/api/v1/properties/${propId}/units`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ unitNumber: 'U2', bedrooms: 2, bathrooms: 2, areaSqft: 1050, baseRent: 2600, securityDepositAmount: 2600 });
    const unit1Id = unit1.body.data.id as string;
    const unit2Id = unit2.body.data.id as string;

    expect(
      (await request(app).patch(`/api/v1/units/${unit2Id}`).set('Authorization', `Bearer ${ownerToken}`).send({ baseRent: 2650 })).status,
    ).toBe(200);
    expect((await request(app).delete(`/api/v1/units/${unit2Id}`).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);

    const listing = await request(app)
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({
        unitId: unit1Id,
        title: 'Coverage Condo U1',
        monthlyRent: 1900,
        securityDeposit: 1900,
        availableFrom: '2026-12-01',
      });
    expect(listing.status).toBe(201);
    const listingId = listing.body.data.id as string;

    await request(app).post(`/api/v1/listings/${listingId}/publish`).set('Authorization', `Bearer ${brokerToken}`);
    await request(app).post(`/api/v1/listings/${listingId}/save`).set('Authorization', `Bearer ${userToken}`);
    expect((await request(app).get('/api/v1/listings/saved/me').set('Authorization', `Bearer ${userToken}`)).body.data.length).toBeGreaterThanOrEqual(1);

    // Inquiry + Visit lifecycle
    const inq = await request(app)
      .post('/api/v1/inquiries')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ listingId, subject: 'Tour availability', message: 'Can I view tomorrow?' });
    expect(inq.status).toBe(201);
    const inqId = inq.body.data.id as string;

    const inqPatch = await request(app)
      .patch(`/api/v1/inquiries/${inqId}`)
      .set('Authorization', `Bearer ${brokerToken}`)
      .send({ status: 'CONTACTED', responseNotes: 'Scheduled for tomorrow.' });
    expect(inqPatch.status).toBe(200);

    const visit = await request(app)
      .post('/api/v1/visits')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ listingId, inquiryId: inqId, scheduledAt: '2026-12-10T15:00:00Z' });
    expect(visit.status).toBe(201);
    const visitId = visit.body.data.id as string;

    expect((await request(app).post(`/api/v1/visits/${visitId}/confirm`).set('Authorization', `Bearer ${brokerToken}`)).status).toBe(200);
    expect((await request(app).post(`/api/v1/visits/${visitId}/cancel`).set('Authorization', `Bearer ${userToken}`).send({ reason: 'Rescheduling' })).status).toBe(200);

    // Notifications read & read-all
    const notifs = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${userToken}`);
    expect(notifs.status).toBe(200);
    if (notifs.body.data.items.length > 0) {
      await request(app)
        .patch(`/api/v1/notifications/${notifs.body.data.items[0].id}/read`)
        .set('Authorization', `Bearer ${userToken}`);
    }
    expect((await request(app).patch('/api/v1/notifications/read-all').set('Authorization', `Bearer ${userToken}`)).status).toBe(200);

    // Lease activate -> overdue scan -> renew -> terminate
    const lease = await request(app)
      .post('/api/v1/leases')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        unitId: unit1Id,
        primaryTenantId: userId,
        startDate: '2026-10-01',
        endDate: '2026-12-31',
        monthlyRent: 1900,
        securityDeposit: 1900,
      });
    const leaseId = lease.body.data.id as string;
    await request(app).post(`/api/v1/leases/${leaseId}/send-signature`).set('Authorization', `Bearer ${ownerToken}`);
    expect((await request(app).post(`/api/v1/leases/${leaseId}/activate`).set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);

    const scanRes = await request(app).post('/api/v1/rent/scan-overdue').set('Authorization', `Bearer ${ownerToken}`);
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.data.markedOverdueCount).toBeGreaterThanOrEqual(1);

    // Maintenance ticket -> assign -> expense -> complete
    const facLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'facility@propertysphere.local',
      password: 'PropertySphere@2026!',
    });
    const facToken = facLogin.body.data.accessToken as string;
    const facId = facLogin.body.data.user.id as string;

    const ticket = await request(app)
      .post('/api/v1/maintenance')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ unitId: unit1Id, leaseId, title: 'Leaky kitchen faucet', description: 'Drip under sink', priority: 'HIGH' });
    expect(ticket.status).toBe(201);
    const ticketId = ticket.body.data.id as string;

    expect(
      (await request(app).post(`/api/v1/maintenance/${ticketId}/assign`).set('Authorization', `Bearer ${ownerToken}`).send({ assigneeId: facId })).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/maintenance/${ticketId}/expenses`)
          .set('Authorization', `Bearer ${facToken}`)
          .send({ vendorName: 'Austin Plumbing Co', description: 'Cartridge replacement', amount: 145 })
      ).status,
    ).toBe(201);
    expect(
      (await request(app).post(`/api/v1/maintenance/${ticketId}/complete`).set('Authorization', `Bearer ${facToken}`).send({ actualCost: 145 })).status,
    ).toBe(200);

    // Lease renew
    const renew = await request(app)
      .post(`/api/v1/leases/${leaseId}/renew`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ newStartDate: '2027-01-01', newEndDate: '2027-12-31', newMonthlyRent: 2050 });
    expect(renew.status).toBe(201);
    const renewedId = renew.body.data.renewedLease.id as string;
    expect(
      (await request(app).post(`/api/v1/leases/${renewedId}/terminate`).set('Authorization', `Bearer ${ownerToken}`).send({ reason: 'Test cleanup' })).status,
    ).toBe(200);

    // Logout revokes token
    expect((await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${userToken}`)).status).toBe(200);
  });
});
