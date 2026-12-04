'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { api } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import { Card, CardHeader, Skeleton, StatusBadge } from '@/components/ui';
import type { Property } from '@/types';

export default function PropertyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: property, isLoading } = useQuery({
    queryKey: ['property', id],
    queryFn: () => api.get<Property>(`/properties/${id}`),
  });

  if (isLoading) return <AppShell title="Property Details"><Skeleton className="h-80 w-full" /></AppShell>;
  if (!property) return <AppShell title="Property Details"><Card className="p-6">Property unavailable or unauthorized.</Card></AppShell>;

  return (
    <AppShell title={property.name}>
      <div className="space-y-6">
        <Card className="p-6 space-y-3">
          <div className="flex items-center gap-2">
            <StatusBadge status={property.propertyType} />
            <StatusBadge status={property.status} />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">{property.name}</h2>
          <p className="text-sm text-slate-600 flex items-center gap-1">
            <MapPin className="h-4 w-4 text-blue-600" />
            {property.addressLine1}, {property.city}, {property.state} {property.postalCode}
          </p>
          <p className="text-sm text-slate-600">{property.description}</p>
        </Card>

        <Card>
          <CardHeader title="Units Inventory" />
          <div className="divide-y divide-slate-100">
            {(property.units ?? []).map((u) => (
              <div key={u.id} className="px-5 py-3.5 flex items-center justify-between">
                <div>
                  <span className="font-medium text-sm">Unit {u.unitNumber}</span>
                  <span className="text-xs text-slate-500 ml-3">
                    {u.bedrooms} BD / {u.bathrooms} BA • {u.areaSqft} sqft
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold">${Number(u.baseRent).toLocaleString()}/mo</span>
                  <StatusBadge status={u.status} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
