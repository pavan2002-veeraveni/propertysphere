export type RoleName =
  | 'PROPERTY_OWNER'
  | 'BROKER'
  | 'PROSPECTIVE_TENANT'
  | 'ACTIVE_TENANT'
  | 'FACILITY_MANAGER'
  | 'ADMIN';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  isActive?: boolean;
  roles: RoleName[];
}

export interface Property {
  id: string;
  name: string;
  propertyType: string;
  description?: string | null;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  latitude: number | string;
  longitude: number | string;
  yearBuilt?: number | null;
  totalUnits: number;
  estimatedValue?: number | string | null;
  status: string;
  units?: Unit[];
}

export interface Unit {
  id: string;
  propertyId: string;
  unitNumber: string;
  floor: number;
  bedrooms: number;
  bathrooms: number | string;
  areaSqft: number;
  baseRent: number | string;
  securityDepositAmount: number | string;
  status: 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'MAINTENANCE';
  description?: string | null;
}

export interface Listing {
  id: string;
  unitId: string;
  propertyId: string;
  brokerId?: string | null;
  title: string;
  description?: string | null;
  monthlyRent: number | string;
  securityDeposit: number | string;
  availableFrom: string;
  minLeaseMonths: number;
  status: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED' | 'LEASED' | 'ARCHIVED';
  isFeatured: boolean;
  unit?: Unit;
  property?: Property & { amenities?: Array<{ amenity: { id: string; name: string; category?: string } }> };
  broker?: { id: string; firstName: string; lastName: string; email: string; phone?: string } | null;
}

export interface Inquiry {
  id: string;
  listingId: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'CONTACTED' | 'VISIT_SCHEDULED' | 'CLOSED';
  responseNotes?: string | null;
  createdAt: string;
  listing?: { id: string; title: string };
  tenant?: { id: string; firstName: string; lastName: string; email: string };
}

export interface SiteVisit {
  id: string;
  listingId: string;
  scheduledAt: string;
  status: 'REQUESTED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  notes?: string | null;
  listing?: { id: string; title: string };
  visitor?: { id: string; firstName: string; lastName: string; email: string };
}

export interface Application {
  id: string;
  listingId: string;
  unitId: string;
  status: 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  desiredMoveIn: string;
  leaseTermMonths: number;
  monthlyIncome: number | string;
  occupantsCount: number;
  notes?: string | null;
  createdAt: string;
  listing?: { id: string; title: string; monthlyRent: number | string };
  unit?: { id: string; unitNumber: string; property?: { name: string } };
  applicant?: { id: string; firstName: string; lastName: string; email: string };
  lease?: { id: string; leaseNumber: string; status: string } | null;
}

export interface Lease {
  id: string;
  unitId: string;
  propertyId: string;
  leaseNumber: string;
  startDate: string;
  endDate: string;
  monthlyRent: number | string;
  securityDeposit: number | string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'PENDING_SIGNATURE' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED' | 'RENEWED';
  property?: { id: string; name: string; city: string; state: string };
  unit?: { id: string; unitNumber: string };
  primaryTenant?: { id: string; firstName: string; lastName: string; email: string };
  rentSchedules?: RentSchedule[];
}

export interface RentSchedule {
  id: string;
  leaseId: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  amountDue: number | string;
  amountPaid: number | string;
  lateFee: number | string;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED';
  lease?: {
    id: string;
    leaseNumber: string;
    property?: { name: string };
    unit?: { unitNumber: string };
    primaryTenant?: { firstName: string; lastName: string; email: string };
  };
}

export interface Deposit {
  id: string;
  leaseId: string;
  amountHeld: number | string;
  amountRefunded: number | string;
  amountDeducted: number | string;
  status: 'PENDING' | 'HELD' | 'PARTIALLY_REFUNDED' | 'REFUNDED' | 'FORFEITED';
  lease?: { leaseNumber: string; property?: { name: string }; unit?: { unitNumber: string } };
  tenant?: { firstName: string; lastName: string; email: string };
}

export interface MaintenanceRequest {
  id: string;
  propertyId: string;
  unitId: string;
  title: string;
  description: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
  estimatedCost?: number | string | null;
  actualCost?: number | string | null;
  createdAt: string;
  property?: { id: string; name: string };
  unit?: { id: string; unitNumber: string };
  requester?: { firstName: string; lastName: string; email: string };
}

export interface DocumentRecord {
  id: string;
  title: string;
  category: string;
  mimeType: string;
  sizeBytes: number;
  isPrivate: boolean;
  createdAt: string;
}

export interface DashboardAnalytics {
  propertiesCount: number;
  totalUnits: number;
  occupiedUnits: number;
  availableUnits: number;
  occupancyRate: number;
  activeLeasesCount: number;
  monthlyRecurringRent: number;
  annualizedRent: number;
  totalCollectedRent: number;
  totalArrears: number;
  openMaintenanceCount: number;
  totalMaintenanceCost: number;
  analyticsEngine: string;
}

export interface PaginatedResult<T> {
  items: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
