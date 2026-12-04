import { RoleName } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AuthUser } from '../middleware/auth';
import { ForbiddenError, NotFoundError } from './errors';

export function isAdmin(user: AuthUser): boolean {
  return user.roles.includes(RoleName.ADMIN);
}

export async function assertPropertyOwnerOrAdmin(user: AuthUser, propertyId: string): Promise<void> {
  if (isAdmin(user)) return;

  const ownership = await prisma.propertyOwner.findUnique({
    where: { propertyId_ownerId: { propertyId, ownerId: user.id } },
  });

  if (!ownership) {
    throw new ForbiddenError('Only an authorized owner of this property or an admin can perform this action');
  }
}

export async function assertPropertyManagerAccess(user: AuthUser, propertyId: string): Promise<void> {
  if (isAdmin(user)) return;

  const [ownership, brokerage] = await Promise.all([
    prisma.propertyOwner.findUnique({
      where: { propertyId_ownerId: { propertyId, ownerId: user.id } },
    }),
    prisma.propertyBroker.findUnique({
      where: { propertyId_brokerId: { propertyId, brokerId: user.id } },
    }),
  ]);

  if (!ownership && (!brokerage || brokerage.status !== 'ACTIVE')) {
    throw new ForbiddenError('You are not authorized to access or manage this property');
  }
}

export async function getAuthorizedPropertyIds(user: AuthUser): Promise<string[] | null> {
  if (isAdmin(user)) return null; // null means unrestricted

  const [owned, brokered] = await Promise.all([
    prisma.propertyOwner.findMany({ where: { ownerId: user.id }, select: { propertyId: true } }),
    prisma.propertyBroker.findMany({
      where: { brokerId: user.id, status: 'ACTIVE' },
      select: { propertyId: true },
    }),
  ]);

  return Array.from(new Set([...owned.map((o) => o.propertyId), ...brokered.map((b) => b.propertyId)]));
}

export async function assertLeaseReadAccess(user: AuthUser, leaseId: string) {
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, deletedAt: null },
  });
  if (!lease) {
    throw new NotFoundError('Lease');
  }
  if (isAdmin(user) || lease.primaryTenantId === user.id || lease.ownerId === user.id) {
    return lease;
  }

  const brokerage = await prisma.propertyBroker.findUnique({
    where: { propertyId_brokerId: { propertyId: lease.propertyId, brokerId: user.id } },
  });
  if (brokerage && brokerage.status === 'ACTIVE') {
    return lease;
  }

  throw new ForbiddenError('You are not authorized to view this lease');
}

export async function assertDocumentAccess(user: AuthUser, documentId: string, requireDelete = false) {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, deletedAt: null },
    include: {
      permissions: true,
      leaseLinks: { include: { lease: true } },
      applicationLinks: { include: { application: true } },
    },
  });

  if (!doc) {
    throw new NotFoundError('Document');
  }

  if (isAdmin(user) || doc.ownerId === user.id) {
    return doc;
  }

  if (requireDelete) {
    const perm = doc.permissions.find((p) => p.userId === user.id && p.canDelete);
    if (!perm) {
      throw new ForbiddenError('Only the document owner or admin can delete this document');
    }
    return doc;
  }

  if (!doc.isPrivate) {
    return doc;
  }

  const explicitPerm = doc.permissions.find((p) => p.userId === user.id && p.canRead);
  if (explicitPerm) return doc;

  if (doc.propertyId) {
    const ownership = await prisma.propertyOwner.findUnique({
      where: { propertyId_ownerId: { propertyId: doc.propertyId, ownerId: user.id } },
    });
    if (ownership) return doc;
  }

  const isLeaseParty = doc.leaseLinks.some(
    (l) => l.lease.primaryTenantId === user.id || l.lease.ownerId === user.id,
  );
  if (isLeaseParty) return doc;

  const isApplicant = doc.applicationLinks.some((a) => a.application.applicantId === user.id);
  if (isApplicant) return doc;

  if (doc.maintenanceRequestId) {
    const assignment = await prisma.maintenanceAssignment.findFirst({
      where: {
        maintenanceRequestId: doc.maintenanceRequestId,
        assigneeId: user.id,
        isActive: true,
      },
    });
    if (assignment) return doc;
  }

  throw new ForbiddenError('You do not have permission to access this private document');
}
