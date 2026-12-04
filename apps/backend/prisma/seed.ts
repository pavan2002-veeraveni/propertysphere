import { PrismaClient, RoleName } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding PropertySphere database with synthetic data...');

  const passwordHash = await bcrypt.hash('PropertySphere@2026!', 10);

  // 1. Roles & Permissions
  const roleDefinitions: Array<{ name: RoleName; description: string }> = [
    { name: RoleName.PROPERTY_OWNER, description: 'Owns and manages properties, units, leases, and financials' },
    { name: RoleName.BROKER, description: 'Manages assigned listings, inquiries, visits, and lead follow-ups' },
    { name: RoleName.PROSPECTIVE_TENANT, description: 'Searches listings, schedules visits, submits applications' },
    { name: RoleName.ACTIVE_TENANT, description: 'Manages active lease, rent payments, and maintenance tickets' },
    { name: RoleName.FACILITY_MANAGER, description: 'Manages assigned maintenance requests, vendors, and expenses' },
    { name: RoleName.ADMIN, description: 'Full platform governance, moderation, and audit oversight' },
  ];

  const rolesMap = new Map<RoleName, string>();
  for (const r of roleDefinitions) {
    const role = await prisma.role.upsert({
      where: { name: r.name },
      update: { description: r.description },
      create: r,
    });
    rolesMap.set(r.name, role.id);
  }

  const permissionCodes = [
    'property:read', 'property:write', 'unit:write', 'listing:publish',
    'inquiry:manage', 'visit:manage', 'application:submit', 'application:review',
    'lease:manage', 'rent:manage', 'deposit:manage', 'payment:create',
    'maintenance:create', 'maintenance:manage', 'document:manage', 'admin:all',
  ];
  const permMap = new Map<string, string>();
  for (const code of permissionCodes) {
    const p = await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, description: `Permission for ${code}` },
    });
    permMap.set(code, p.id);
  }

  const rolePermMapping: Record<RoleName, string[]> = {
    PROPERTY_OWNER: ['property:read', 'property:write', 'unit:write', 'listing:publish', 'inquiry:manage', 'visit:manage', 'application:review', 'lease:manage', 'rent:manage', 'deposit:manage', 'document:manage'],
    BROKER: ['property:read', 'listing:publish', 'inquiry:manage', 'visit:manage', 'document:manage'],
    PROSPECTIVE_TENANT: ['property:read', 'application:submit', 'document:manage'],
    ACTIVE_TENANT: ['property:read', 'application:submit', 'payment:create', 'maintenance:create', 'document:manage'],
    FACILITY_MANAGER: ['property:read', 'maintenance:manage', 'document:manage'],
    ADMIN: permissionCodes,
  };

  for (const [roleName, codes] of Object.entries(rolePermMapping) as Array<[RoleName, string[]]>) {
    const roleId = rolesMap.get(roleName)!;
    for (const code of codes) {
      const permissionId = permMap.get(code)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // 2. Users (Synthetic Demo Accounts for all 6 Roles)
  const seedUsers = [
    {
      id: '11111111-1111-4111-8111-111111111101',
      email: 'admin@propertysphere.local',
      firstName: 'Elena',
      lastName: 'Vance',
      phone: '+1-512-555-0100',
      role: RoleName.ADMIN,
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      email: 'owner@propertysphere.local',
      firstName: 'Marcus',
      lastName: 'Sterling',
      phone: '+1-512-555-0101',
      role: RoleName.PROPERTY_OWNER,
    },
    {
      id: '11111111-1111-4111-8111-111111111103',
      email: 'broker@propertysphere.local',
      firstName: 'Sophia',
      lastName: 'Chen',
      phone: '+1-512-555-0102',
      role: RoleName.BROKER,
    },
    {
      id: '11111111-1111-4111-8111-111111111104',
      email: 'tenant@propertysphere.local',
      firstName: 'Liam',
      lastName: 'OConnor',
      phone: '+1-512-555-0103',
      role: RoleName.ACTIVE_TENANT,
    },
    {
      id: '11111111-1111-4111-8111-111111111105',
      email: 'prospect@propertysphere.local',
      firstName: 'Aria',
      lastName: 'Patel',
      phone: '+1-512-555-0104',
      role: RoleName.PROSPECTIVE_TENANT,
    },
    {
      id: '11111111-1111-4111-8111-111111111106',
      email: 'facility@propertysphere.local',
      firstName: 'Devon',
      lastName: 'Brooks',
      phone: '+1-512-555-0105',
      role: RoleName.FACILITY_MANAGER,
    },
  ];

  for (const u of seedUsers) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { firstName: u.firstName, lastName: u.lastName, phone: u.phone },
      create: {
        id: u.id,
        email: u.email,
        passwordHash,
        firstName: u.firstName,
        lastName: u.lastName,
        phone: u.phone,
        isActive: true,
        emailVerified: true,
      },
    });
    const roleId = rolesMap.get(u.role)!;
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: u.id, roleId } },
      update: {},
      create: { userId: u.id, roleId },
    });
    await prisma.notificationPreference.upsert({
      where: { userId: u.id },
      update: {},
      create: { userId: u.id, emailEnabled: true, smsEnabled: false, inAppEnabled: true },
    });
  }

  // Tenant profiles
  await prisma.tenantProfile.upsert({
    where: { userId: '11111111-1111-4111-8111-111111111104' },
    update: {},
    create: {
      userId: '11111111-1111-4111-8111-111111111104',
      employmentStatus: 'FULL_TIME',
      employerName: 'Northstar Systems Inc.',
      annualIncome: 118000,
      creditScoreBand: '760-800',
      emergencyContactName: 'Nora OConnor',
      emergencyContactPhone: '+1-512-555-0199',
    },
  });

  await prisma.tenantProfile.upsert({
    where: { userId: '11111111-1111-4111-8111-111111111105' },
    update: {},
    create: {
      userId: '11111111-1111-4111-8111-111111111105',
      employmentStatus: 'FULL_TIME',
      employerName: 'Crestline Analytics',
      annualIncome: 105000,
      creditScoreBand: '740-780',
    },
  });

  // 3. Amenities
  const amenityNames = [
    { name: 'High-Speed Fiber', category: 'Connectivity', icon: 'wifi' },
    { name: 'EV Charging', category: 'Parking', icon: 'zap' },
    { name: 'Fitness Center', category: 'Wellness', icon: 'dumbbell' },
    { name: 'Rooftop Lounge', category: 'Community', icon: 'sun' },
    { name: 'In-Unit Laundry', category: 'Appliances', icon: 'shirt' },
    { name: 'Pet Friendly', category: 'Policy', icon: 'paw-print' },
    { name: '24/7 Smart Access', category: 'Security', icon: 'shield' },
    { name: 'Pool & Courtyard', category: 'Wellness', icon: 'waves' },
  ];
  const amenities: Record<string, string> = {};
  for (const a of amenityNames) {
    const rec = await prisma.amenity.upsert({
      where: { name: a.name },
      update: { category: a.category, icon: a.icon },
      create: a,
    });
    amenities[a.name] = rec.id;
  }

  // 4. Properties (Austin, TX synthetic portfolio)
  const prop1Id = '22222222-2222-4222-8222-222222222201';
  const prop2Id = '22222222-2222-4222-8222-222222222202';
  const prop3Id = '22222222-2222-4222-8222-222222222203';

  const propertiesData = [
    {
      id: prop1Id,
      name: 'The Barton Creek Residences',
      propertyType: 'APARTMENT' as const,
      description: 'Modern mid-rise luxury residences overlooking Lady Bird Lake with smart home automation and walkable trail access.',
      addressLine1: '1420 Barton Springs Rd',
      city: 'Austin',
      state: 'TX',
      postalCode: '78704',
      country: 'US',
      latitude: 30.2615,
      longitude: -97.7612,
      yearBuilt: 2022,
      totalUnits: 3,
      estimatedValue: 2450000,
    },
    {
      id: prop2Id,
      name: 'Mueller Courtyard Townhomes',
      propertyType: 'TOWNHOUSE' as const,
      description: 'Energy-efficient urban townhomes in the Mueller district featuring private garages and landscaped courtyards.',
      addressLine1: '2108 Berkman Dr',
      city: 'Austin',
      state: 'TX',
      postalCode: '78723',
      country: 'US',
      latitude: 30.2981,
      longitude: -97.7054,
      yearBuilt: 2020,
      totalUnits: 2,
      estimatedValue: 1680000,
    },
    {
      id: prop3Id,
      name: 'Congress Avenue Innovation Lofts',
      propertyType: 'CONDO' as const,
      description: 'Downtown architectural lofts steps from tech corridors, dining, and transit hubs.',
      addressLine1: '615 Congress Ave',
      city: 'Austin',
      state: 'TX',
      postalCode: '78701',
      country: 'US',
      latitude: 30.2682,
      longitude: -97.7429,
      yearBuilt: 2019,
      totalUnits: 2,
      estimatedValue: 1920000,
    },
  ];

  for (const p of propertiesData) {
    await prisma.property.upsert({
      where: { id: p.id },
      update: p,
      create: p,
    });
    await prisma.propertyOwner.upsert({
      where: {
        propertyId_ownerId: {
          propertyId: p.id,
          ownerId: '11111111-1111-4111-8111-111111111102',
        },
      },
      update: {},
      create: {
        propertyId: p.id,
        ownerId: '11111111-1111-4111-8111-111111111102',
        ownershipPercentage: 100,
        isPrimary: true,
      },
    });
    await prisma.propertyBroker.upsert({
      where: {
        propertyId_brokerId: {
          propertyId: p.id,
          brokerId: '11111111-1111-4111-8111-111111111103',
        },
      },
      update: {},
      create: {
        propertyId: p.id,
        brokerId: '11111111-1111-4111-8111-111111111103',
        commissionRate: 5.5,
      },
    });
  }

  for (const amenityId of Object.values(amenities)) {
    await prisma.propertyAmenity.upsert({
      where: { propertyId_amenityId: { propertyId: prop1Id, amenityId } },
      update: {},
      create: { propertyId: prop1Id, amenityId },
    });
  }

  // 5. Units
  const unitsData = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      propertyId: prop1Id,
      unitNumber: 'A-204',
      floor: 2,
      bedrooms: 2,
      bathrooms: 2.0,
      areaSqft: 1180,
      baseRent: 2850,
      securityDepositAmount: 2850,
      status: 'OCCUPIED' as const,
      description: 'Corner 2BR suite with park balcony and quartz island.',
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      propertyId: prop1Id,
      unitNumber: 'A-308',
      floor: 3,
      bedrooms: 1,
      bathrooms: 1.0,
      areaSqft: 780,
      baseRent: 2150,
      securityDepositAmount: 2150,
      status: 'AVAILABLE' as const,
      description: 'Sunlit 1BR residence with study alcove and smart thermostat.',
    },
    {
      id: '33333333-3333-4333-8333-333333333303',
      propertyId: prop1Id,
      unitNumber: 'PH-501',
      floor: 5,
      bedrooms: 3,
      bathrooms: 2.5,
      areaSqft: 1740,
      baseRent: 4200,
      securityDepositAmount: 4200,
      status: 'AVAILABLE' as const,
      description: 'Top-floor penthouse with wraparound terrace.',
    },
    {
      id: '33333333-3333-4333-8333-333333333304',
      propertyId: prop2Id,
      unitNumber: 'TH-101',
      floor: 1,
      bedrooms: 3,
      bathrooms: 2.5,
      areaSqft: 1620,
      baseRent: 3400,
      securityDepositAmount: 3400,
      status: 'AVAILABLE' as const,
      description: 'Two-story townhome with private patio and EV-ready garage.',
    },
    {
      id: '33333333-3333-4333-8333-333333333305',
      propertyId: prop3Id,
      unitNumber: 'L-402',
      floor: 4,
      bedrooms: 2,
      bathrooms: 2.0,
      areaSqft: 1310,
      baseRent: 3250,
      securityDepositAmount: 3250,
      status: 'OCCUPIED' as const,
      description: 'Industrial-chic loft with exposed brick and skyline views.',
    },
  ];

  for (const u of unitsData) {
    await prisma.unit.upsert({
      where: { id: u.id },
      update: u,
      create: u,
    });
  }

  // 6. Listings
  const listingsData = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      unitId: '33333333-3333-4333-8333-333333333302',
      propertyId: prop1Id,
      brokerId: '11111111-1111-4111-8111-111111111103',
      title: 'Sunlit 1BR Suite at Barton Creek Residences (Unit A-308)',
      description: 'Spacious 1-bedroom apartment featuring floor-to-ceiling windows, fiber internet, and direct access to Barton Springs.',
      monthlyRent: 2150,
      securityDeposit: 2150,
      availableFrom: new Date('2026-12-15'),
      minLeaseMonths: 12,
      status: 'PUBLISHED' as const,
      isFeatured: true,
      publishedAt: new Date('2026-11-15T10:00:00Z'),
    },
    {
      id: '44444444-4444-4444-8444-444444444402',
      unitId: '33333333-3333-4333-8333-333333333303',
      propertyId: prop1Id,
      brokerId: '11111111-1111-4111-8111-111111111103',
      title: 'Barton Creek Sky Penthouse 3BR with Terrace (PH-501)',
      description: 'Executive penthouse residence with panoramic Austin skyline views, private EV stall, and concierge smart access.',
      monthlyRent: 4200,
      securityDeposit: 4200,
      availableFrom: new Date('2026-12-20'),
      minLeaseMonths: 12,
      status: 'PUBLISHED' as const,
      isFeatured: true,
      publishedAt: new Date('2026-11-20T10:00:00Z'),
    },
    {
      id: '44444444-4444-4444-8444-444444444403',
      unitId: '33333333-3333-4333-8333-333333333304',
      propertyId: prop2Id,
      brokerId: '11111111-1111-4111-8111-111111111103',
      title: 'Mueller Courtyard 3BR Townhome with Garage (TH-101)',
      description: 'Modern townhome adjacent to Mueller Lake Park with dedicated office space and private fenced yard.',
      monthlyRent: 3400,
      securityDeposit: 3400,
      availableFrom: new Date('2027-01-01'),
      minLeaseMonths: 12,
      status: 'PUBLISHED' as const,
      isFeatured: false,
      publishedAt: new Date('2026-11-25T10:00:00Z'),
    },
  ];

  for (const l of listingsData) {
    await prisma.listing.upsert({
      where: { id: l.id },
      update: l,
      create: l,
    });
  }

  // 7. Active Lease for Liam OConnor (Unit A-204)
  const lease1Id = '55555555-5555-4555-8555-555555555501';
  await prisma.lease.upsert({
    where: { id: lease1Id },
    update: {},
    create: {
      id: lease1Id,
      unitId: '33333333-3333-4333-8333-333333333301',
      propertyId: prop1Id,
      primaryTenantId: '11111111-1111-4111-8111-111111111104',
      ownerId: '11111111-1111-4111-8111-111111111102',
      leaseNumber: 'PS-2026-0001',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-08-31'),
      monthlyRent: 2850,
      securityDeposit: 2850,
      paymentDueDay: 1,
      lateFeeAmount: 75,
      status: 'ACTIVE',
      esignEnvelopeId: 'env_sandbox_0001',
      signedAt: new Date('2026-08-24T15:00:00Z'),
      activatedAt: new Date('2026-08-25T09:00:00Z'),
      termsSummary: 'Standard 12-month residential lease with pet addendum and smart-lock access.',
    },
  });

  // Deposit for lease1
  const deposit1Id = '66666666-6666-4666-8666-666666666601';
  await prisma.deposit.upsert({
    where: { id: deposit1Id },
    update: {},
    create: {
      id: deposit1Id,
      leaseId: lease1Id,
      tenantId: '11111111-1111-4111-8111-111111111104',
      amountHeld: 2850,
      status: 'HELD',
      heldAt: new Date('2026-08-25T09:00:00Z'),
    },
  });

  // Rent Schedules for lease1 (Sep, Oct, Nov paid; Dec overdue/pending)
  const schedules = [
    {
      id: '77777777-7777-4777-8777-777777777701',
      periodStart: new Date('2026-09-01'),
      periodEnd: new Date('2026-09-30'),
      dueDate: new Date('2026-09-01'),
      amountDue: 2850,
      amountPaid: 2850,
      status: 'PAID' as const,
    },
    {
      id: '77777777-7777-4777-8777-777777777702',
      periodStart: new Date('2026-10-01'),
      periodEnd: new Date('2026-10-31'),
      dueDate: new Date('2026-10-01'),
      amountDue: 2850,
      amountPaid: 2850,
      status: 'PAID' as const,
    },
    {
      id: '77777777-7777-4777-8777-777777777703',
      periodStart: new Date('2026-11-01'),
      periodEnd: new Date('2026-11-30'),
      dueDate: new Date('2026-11-01'),
      amountDue: 2850,
      amountPaid: 1400,
      status: 'PARTIAL' as const,
    },
    {
      id: '77777777-7777-4777-8777-777777777704',
      periodStart: new Date('2026-12-01'),
      periodEnd: new Date('2026-12-31'),
      dueDate: new Date('2026-12-01'),
      amountDue: 2850,
      amountPaid: 0,
      status: 'OVERDUE' as const,
    },
  ];

  for (const s of schedules) {
    await prisma.rentSchedule.upsert({
      where: { id: s.id },
      update: s,
      create: { ...s, leaseId: lease1Id },
    });
  }

  // Inquiry, Visit, Application for Aria Patel
  await prisma.inquiry.upsert({
    where: { id: '88888888-8888-4888-8888-888888888801' },
    update: {},
    create: {
      id: '88888888-8888-4888-8888-888888888801',
      listingId: '44444444-4444-4444-8444-444444444401',
      tenantId: '11111111-1111-4111-8111-111111111105',
      assignedBrokerId: '11111111-1111-4111-8111-111111111103',
      subject: 'EV parking & move-in flexibility for Unit A-308',
      message: 'Hello, does Unit A-308 include a reserved EV charging stall and can we tour this Friday?',
      status: 'VISIT_SCHEDULED',
    },
  });

  await prisma.siteVisit.upsert({
    where: { id: '99999999-9999-4999-8999-999999999901' },
    update: {},
    create: {
      id: '99999999-9999-4999-8999-999999999901',
      listingId: '44444444-4444-4444-8444-444444444401',
      inquiryId: '88888888-8888-4888-8888-888888888801',
      visitorId: '11111111-1111-4111-8111-111111111105',
      hostId: '11111111-1111-4111-8111-111111111103',
      scheduledAt: new Date('2026-12-08T16:00:00Z'),
      status: 'CONFIRMED',
      notes: 'Meet at main leasing lobby.',
    },
  });

  await prisma.application.upsert({
    where: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' },
    update: {},
    create: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
      listingId: '44444444-4444-4444-8444-444444444401',
      unitId: '33333333-3333-4333-8333-333333333302',
      applicantId: '11111111-1111-4111-8111-111111111105',
      status: 'UNDER_REVIEW',
      desiredMoveIn: new Date('2026-12-15'),
      leaseTermMonths: 12,
      monthlyIncome: 8750,
      occupantsCount: 1,
      notes: 'Clean rental history, references attached.',
    },
  });

  // Maintenance Request assigned to Facility Manager
  const maint1Id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01';
  await prisma.maintenanceRequest.upsert({
    where: { id: maint1Id },
    update: {},
    create: {
      id: maint1Id,
      propertyId: prop1Id,
      unitId: '33333333-3333-4333-8333-333333333301',
      leaseId: lease1Id,
      requesterId: '11111111-1111-4111-8111-111111111104',
      title: 'HVAC smart thermostat calibration & filter replacement',
      description: 'Bedroom zone runs 3 degrees warmer than living area setpoint.',
      category: 'HVAC',
      priority: 'HIGH',
      status: 'IN_PROGRESS',
      estimatedCost: 220,
      actualCost: 195,
    },
  });

  await prisma.maintenanceAssignment.upsert({
    where: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01' },
    update: {},
    create: {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01',
      maintenanceRequestId: maint1Id,
      assigneeId: '11111111-1111-4111-8111-111111111106',
      assignedBy: '11111111-1111-4111-8111-111111111102',
      notes: 'Inspect damper actuator and replace MERV-13 filter.',
      isActive: true,
    },
  });

  await prisma.maintenanceExpense.upsert({
    where: { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddd01' },
    update: {},
    create: {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddd01',
      maintenanceRequestId: maint1Id,
      vendorName: 'Hill Country Climate Tech',
      description: 'Damper recalibration & HEPA/MERV-13 replacement',
      amount: 195,
      invoiceNumber: 'INV-HC-9042',
    },
  });

  console.log('PropertySphere seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
