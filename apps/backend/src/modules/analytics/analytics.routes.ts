import { Router, Request, Response, NextFunction } from 'express';
import { RoleName } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { authenticate, optionalAuthenticate, requireRoles } from '../../middleware/auth';
import { getAuthorizedPropertyIds } from '../../utils/authorization';

const router = Router();

async function fetchFromPythonAnalytics(path: string, query: Record<string, string | undefined>) {
  const url = new URL(`${env.ANALYTICS_SERVICE_URL}${env.ANALYTICS_API_PREFIX}${path}`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) url.searchParams.set(k, v);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url.toString(), {
      headers: {
        'x-internal-token': env.ANALYTICS_INTERNAL_TOKEN,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

router.get(
  '/dashboard',
  authenticate,
  requireRoles(RoleName.PROPERTY_OWNER, RoleName.BROKER, RoleName.FACILITY_MANAGER, RoleName.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const propertyIds = await getAuthorizedPropertyIds(req.user!);
      const propWhere = propertyIds ? { id: { in: propertyIds }, deletedAt: null } : { deletedAt: null };
      const unitWhere = propertyIds ? { propertyId: { in: propertyIds }, deletedAt: null } : { deletedAt: null };

      const [propertiesCount, totalUnits, occupiedUnits, activeLeases, openMaintenance, schedules, expenses] =
        await Promise.all([
          prisma.property.count({ where: propWhere }),
          prisma.unit.count({ where: unitWhere }),
          prisma.unit.count({ where: { ...unitWhere, status: 'OCCUPIED' } }),
          prisma.lease.findMany({
            where: { ...(propertyIds ? { propertyId: { in: propertyIds } } : {}), status: 'ACTIVE', deletedAt: null },
            select: { monthlyRent: true },
          }),
          prisma.maintenanceRequest.count({
            where: {
              ...(propertyIds ? { propertyId: { in: propertyIds } } : {}),
              status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] },
            },
          }),
          prisma.rentSchedule.findMany({
            where: {
              ...(propertyIds ? { lease: { propertyId: { in: propertyIds } } } : {}),
            },
            select: { amountDue: true, amountPaid: true, lateFee: true, status: true },
          }),
          prisma.maintenanceExpense.aggregate({
            where: propertyIds ? { maintenanceRequest: { propertyId: { in: propertyIds } } } : {},
            _sum: { amount: true },
          }),
        ]);

      const monthlyRecurringRent = activeLeases.reduce((s, l) => s + Number(l.monthlyRent), 0);
      const totalCollected = schedules.reduce((s, sc) => s + Number(sc.amountPaid), 0);
      const totalArrears = schedules
        .filter((sc) => sc.status === 'OVERDUE' || sc.status === 'PARTIAL')
        .reduce((s, sc) => s + Math.max(0, Number(sc.amountDue) + Number(sc.lateFee) - Number(sc.amountPaid)), 0);

      const occupancyRate = totalUnits > 0 ? Number(((occupiedUnits / totalUnits) * 100).toFixed(2)) : 0;

      // Attempt enrichment from Python FastAPI analytics service
      const pythonSummary = await fetchFromPythonAnalytics('/portfolio/summary', {
        property_ids: propertyIds ? propertyIds.join(',') : undefined,
      });

      res.json({
        success: true,
        data: {
          propertiesCount,
          totalUnits,
          occupiedUnits,
          availableUnits: Math.max(0, totalUnits - occupiedUnits),
          occupancyRate,
          activeLeasesCount: activeLeases.length,
          monthlyRecurringRent: Number(monthlyRecurringRent.toFixed(2)),
          annualizedRent: Number((monthlyRecurringRent * 12).toFixed(2)),
          totalCollectedRent: Number(totalCollected.toFixed(2)),
          totalArrears: Number(totalArrears.toFixed(2)),
          openMaintenanceCount: openMaintenance,
          totalMaintenanceCost: Number(Number(expenses._sum.amount ?? 0).toFixed(2)),
          analyticsEngine: pythonSummary ? 'fastapi-live' : 'prisma-aggregate-fallback',
          pythonAnalytics: pythonSummary,
        },
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/occupancy', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const pythonData = await fetchFromPythonAnalytics('/occupancy', {
      property_ids: propertyIds ? propertyIds.join(',') : undefined,
    });
    if (pythonData) {
      res.json({ success: true, data: pythonData, source: 'fastapi', requestId: req.requestId });
      return;
    }

    const properties = await prisma.property.findMany({
      where: { ...(propertyIds ? { id: { in: propertyIds } } : {}), deletedAt: null },
      include: { units: { where: { deletedAt: null } } },
    });
    const breakdown = properties.map((p) => {
      const total = p.units.length;
      const occupied = p.units.filter((u) => u.status === 'OCCUPIED').length;
      return {
        propertyId: p.id,
        propertyName: p.name,
        totalUnits: total,
        occupiedUnits: occupied,
        occupancyRate: total > 0 ? Number(((occupied / total) * 100).toFixed(2)) : 0,
      };
    });
    res.json({ success: true, data: { properties: breakdown }, source: 'prisma-fallback', requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/rental-yield', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const pythonData = await fetchFromPythonAnalytics('/rental-yield', {
      property_ids: propertyIds ? propertyIds.join(',') : undefined,
    });
    if (pythonData) {
      res.json({ success: true, data: pythonData, source: 'fastapi', requestId: req.requestId });
      return;
    }

    const properties = await prisma.property.findMany({
      where: { ...(propertyIds ? { id: { in: propertyIds } } : {}), deletedAt: null },
      include: {
        leases: { where: { status: 'ACTIVE', deletedAt: null } },
        maintenanceRequests: { include: { expenses: true } },
      },
    });

    const items = properties.map((p) => {
      const annualRent = p.leases.reduce((s, l) => s + Number(l.monthlyRent) * 12, 0);
      const maintCost = p.maintenanceRequests.reduce(
        (s, m) => s + m.expenses.reduce((es, e) => es + Number(e.amount), 0),
        0,
      );
      const estVal = Number(p.estimatedValue ?? 0);
      const grossYield = estVal > 0 ? Number(((annualRent / estVal) * 100).toFixed(2)) : 0;
      const netYield = estVal > 0 ? Number((((annualRent - maintCost) / estVal) * 100).toFixed(2)) : 0;
      return {
        propertyId: p.id,
        propertyName: p.name,
        estimatedValue: estVal,
        annualRent,
        annualMaintenanceCost: maintCost,
        grossYieldPercent: grossYield,
        netYieldPercent: netYield,
      };
    });

    res.json({ success: true, data: { items }, source: 'prisma-fallback', requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/arrears', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const pythonData = await fetchFromPythonAnalytics('/arrears', {
      property_ids: propertyIds ? propertyIds.join(',') : undefined,
    });
    if (pythonData) {
      res.json({ success: true, data: pythonData, source: 'fastapi', requestId: req.requestId });
      return;
    }
    const schedules = await prisma.rentSchedule.findMany({
      where: {
        status: { in: ['OVERDUE', 'PARTIAL'] },
        ...(propertyIds ? { lease: { propertyId: { in: propertyIds } } } : {}),
      },
    });
    const totalArrears = schedules.reduce(
      (s, sc) => s + Math.max(0, Number(sc.amountDue) + Number(sc.lateFee) - Number(sc.amountPaid)),
      0,
    );
    res.json({
      success: true,
      data: { totalArrears: Number(totalArrears.toFixed(2)), overdueCount: schedules.length },
      source: 'prisma-fallback',
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/maintenance-cost', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const propertyIds = await getAuthorizedPropertyIds(req.user!);
    const pythonData = await fetchFromPythonAnalytics('/maintenance-cost', {
      property_ids: propertyIds ? propertyIds.join(',') : undefined,
    });
    if (pythonData) {
      res.json({ success: true, data: pythonData, source: 'fastapi', requestId: req.requestId });
      return;
    }

    const tickets = await prisma.maintenanceRequest.findMany({
      where: propertyIds ? { propertyId: { in: propertyIds } } : {},
      include: { expenses: true },
    });
    const byCategory: Record<string, number> = {};
    for (const t of tickets) {
      const sum = t.expenses.reduce((s, e) => s + Number(e.amount), 0) || Number(t.actualCost ?? 0);
      byCategory[t.category] = Number(((byCategory[t.category] ?? 0) + sum).toFixed(2));
    }
    res.json({ success: true, data: { byCategory }, source: 'prisma-fallback', requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

router.get('/geospatial', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lat = Number(req.query.lat ?? 30.2672);
    const lng = Number(req.query.lng ?? -97.7431);
    const radiusKm = Number(req.query.radiusKm ?? 25);

    const pythonData = await fetchFromPythonAnalytics('/geospatial/search', {
      lat: String(lat),
      lng: String(lng),
      radius_km: String(radiusKm),
    });

    if (pythonData) {
      res.json({ success: true, data: pythonData, source: 'fastapi', requestId: req.requestId });
      return;
    }

    // Haversine fallback in Node when FastAPI isn't running
    const properties = await prisma.property.findMany({
      where: { deletedAt: null },
      include: { listings: { where: { status: 'PUBLISHED', deletedAt: null } } },
    });

    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const nearby = properties
      .map((p) => {
        const pLat = Number(p.latitude);
        const pLng = Number(p.longitude);
        const dLat = toRad(pLat - lat);
        const dLng = toRad(pLng - lng);
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(toRad(lat)) * Math.cos(toRad(pLat)) * Math.sin(dLng / 2) ** 2;
        const distanceKm = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)));
        return {
          id: p.id,
          name: p.name,
          city: p.city,
          state: p.state,
          latitude: pLat,
          longitude: pLng,
          distanceKm: Number(distanceKm.toFixed(2)),
          publishedListingsCount: p.listings.length,
        };
      })
      .filter((p) => p.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    res.json({ success: true, data: { items: nearby }, source: 'prisma-fallback', requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

export default router;
