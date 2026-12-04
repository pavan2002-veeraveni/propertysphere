import { describe, expect, it } from 'vitest';
import { ApplicationStatus, LeaseStatus, ListingStatus, MaintenanceStatus, SiteVisitStatus } from '@prisma/client';
import { StateMachine } from '../src/utils/stateMachine';
import { buildMonthlySchedules } from '../src/modules/leases/leases.service';
import { EsignAdapter, MapsAdapter, PaymentAdapter } from '../src/integrations';
import { BadGatewayError, UnprocessableError } from '../src/utils/errors';

describe('Rental Lifecycle State Machine & Business Calculations', () => {
  it('allows valid application transitions and rejects invalid ones', () => {
    expect(() =>
      StateMachine.assertApplicationTransition(ApplicationStatus.SUBMITTED, ApplicationStatus.UNDER_REVIEW),
    ).not.toThrow();
    expect(() =>
      StateMachine.assertApplicationTransition(ApplicationStatus.UNDER_REVIEW, ApplicationStatus.APPROVED),
    ).not.toThrow();
    expect(() =>
      StateMachine.assertApplicationTransition(ApplicationStatus.REJECTED, ApplicationStatus.APPROVED),
    ).toThrow(UnprocessableError);
    expect(() =>
      StateMachine.assertApplicationTransition(ApplicationStatus.WITHDRAWN, ApplicationStatus.SUBMITTED),
    ).toThrow(UnprocessableError);
  });

  it('prevents lease activation before PENDING_SIGNATURE contract step', () => {
    expect(() =>
      StateMachine.assertLeaseTransition(LeaseStatus.DRAFT, LeaseStatus.ACTIVE),
    ).toThrow(UnprocessableError);
    expect(() =>
      StateMachine.assertLeaseTransition(LeaseStatus.PENDING_APPROVAL, LeaseStatus.ACTIVE),
    ).toThrow(UnprocessableError);
    expect(() =>
      StateMachine.assertLeaseTransition(LeaseStatus.PENDING_SIGNATURE, LeaseStatus.ACTIVE),
    ).not.toThrow();
  });

  it('validates maintenance and visit state transitions', () => {
    expect(() =>
      StateMachine.assertMaintenanceTransition(MaintenanceStatus.OPEN, MaintenanceStatus.ASSIGNED),
    ).not.toThrow();
    expect(() =>
      StateMachine.assertMaintenanceTransition(MaintenanceStatus.COMPLETED, MaintenanceStatus.IN_PROGRESS),
    ).toThrow(UnprocessableError);
    expect(() =>
      StateMachine.assertVisitTransition(SiteVisitStatus.COMPLETED, SiteVisitStatus.CANCELLED),
    ).toThrow(UnprocessableError);
    expect(() =>
      StateMachine.assertListingTransition(ListingStatus.ARCHIVED, ListingStatus.PUBLISHED),
    ).toThrow(UnprocessableError);
  });

  it('calculates monthly rent schedules accurately including February clamping', () => {
    const schedules = buildMonthlySchedules({
      leaseId: 'lease-1',
      startDate: new Date('2026-01-01T00:00:00Z'),
      endDate: new Date('2026-03-31T00:00:00Z'),
      monthlyRent: 2500,
      paymentDueDay: 30,
    });

    expect(schedules).toHaveLength(3);
    expect(schedules[0].dueDate.toISOString().slice(0, 10)).toBe('2026-01-30');
    expect(schedules[1].dueDate.toISOString().slice(0, 10)).toBe('2026-02-28');
    expect(schedules[2].dueDate.toISOString().slice(0, 10)).toBe('2026-03-30');
    expect(schedules.every((s) => s.amountDue === 2500 && s.status === 'PENDING')).toBe(true);
  });

  it('verifies sandbox payment webhook HMAC signatures and rejects tampering', () => {
    const payload = JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded', amount: 2850 });
    const sig = PaymentAdapter.signWebhookPayload(payload);
    expect(PaymentAdapter.verifyWebhookSignature(payload, sig)).toBe(true);
    expect(PaymentAdapter.verifyWebhookSignature(payload, 'sha256=deadbeef')).toBe(false);
    expect(PaymentAdapter.verifyWebhookSignature(`${payload} `, sig)).toBe(false);
  });

  it('handles external integration timeouts and sandbox adapters safely', async () => {
    await expect(
      PaymentAdapter.createSandboxPaymentIntent({
        amount: 1000,
        currency: 'USD',
        idempotencyKey: 'timeout-test',
        timeoutMs: 0,
      }),
    ).rejects.toThrow(BadGatewayError);

    const geo = await MapsAdapter.geocode('1420 Barton Springs Rd, Austin, TX');
    expect(geo.isSandbox).toBe(true);
    expect(geo.latitude).toBeGreaterThan(-90);
    expect(geo.latitude).toBeLessThan(90);

    const env = await EsignAdapter.createSandboxEnvelope('PS-2026-0001', 'tenant@propertysphere.local');
    expect(env.isSandbox).toBe(true);
    expect(env.disclaimer).toContain('SANDBOX_ONLY');
  });
});
