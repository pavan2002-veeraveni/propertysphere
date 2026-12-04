import {
  ApplicationStatus,
  LeaseStatus,
  ListingStatus,
  MaintenanceStatus,
  SiteVisitStatus,
} from '@prisma/client';
import { UnprocessableError } from './errors';

const APPLICATION_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  DRAFT: ['SUBMITTED', 'WITHDRAWN'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'WITHDRAWN'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED', 'WITHDRAWN'],
  APPROVED: ['WITHDRAWN'],
  REJECTED: [],
  WITHDRAWN: [],
};

const LEASE_TRANSITIONS: Record<LeaseStatus, LeaseStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'PENDING_SIGNATURE', 'TERMINATED'],
  PENDING_APPROVAL: ['PENDING_SIGNATURE', 'DRAFT', 'TERMINATED'],
  PENDING_SIGNATURE: ['ACTIVE', 'TERMINATED'],
  ACTIVE: ['RENEWED', 'EXPIRED', 'TERMINATED'],
  EXPIRED: ['RENEWED'],
  TERMINATED: [],
  RENEWED: [],
};

const MAINTENANCE_TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'CANCELLED'],
  ASSIGNED: ['IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const VISIT_TRANSITIONS: Record<SiteVisitStatus, SiteVisitStatus[]> = {
  REQUESTED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const LISTING_TRANSITIONS: Record<ListingStatus, ListingStatus[]> = {
  DRAFT: ['PUBLISHED', 'ARCHIVED'],
  PUBLISHED: ['UNPUBLISHED', 'LEASED', 'ARCHIVED'],
  UNPUBLISHED: ['PUBLISHED', 'ARCHIVED'],
  LEASED: ['PUBLISHED', 'UNPUBLISHED', 'ARCHIVED'],
  ARCHIVED: [],
};

function assertTransition<T extends string>(
  entity: string,
  transitions: Record<T, T[]>,
  from: T,
  to: T,
): void {
  const allowed = transitions[from] ?? [];
  if (!allowed.includes(to)) {
    throw new UnprocessableError(
      `Invalid ${entity} state transition from ${from} to ${to}`,
      { entity, from, to, allowed },
    );
  }
}

export const StateMachine = {
  assertApplicationTransition: (from: ApplicationStatus, to: ApplicationStatus) =>
    assertTransition('Application', APPLICATION_TRANSITIONS, from, to),
  assertLeaseTransition: (from: LeaseStatus, to: LeaseStatus) =>
    assertTransition('Lease', LEASE_TRANSITIONS, from, to),
  assertMaintenanceTransition: (from: MaintenanceStatus, to: MaintenanceStatus) =>
    assertTransition('MaintenanceRequest', MAINTENANCE_TRANSITIONS, from, to),
  assertVisitTransition: (from: SiteVisitStatus, to: SiteVisitStatus) =>
    assertTransition('SiteVisit', VISIT_TRANSITIONS, from, to),
  assertListingTransition: (from: ListingStatus, to: ListingStatus) =>
    assertTransition('Listing', LISTING_TRANSITIONS, from, to),
};
