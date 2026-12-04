'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { MapPin, SlidersHorizontal } from 'lucide-react';
import { api } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, EmptyState, Input, Skeleton, StatusBadge } from '@/components/ui';
import type { Listing, PaginatedResult } from '@/types';

export default function ListingsSearchPage() {
  const [filters, setFilters] = useState({
    search: '',
    city: '',
    propertyType: '',
    minPrice: '',
    maxPrice: '',
    bedrooms: '',
    bathrooms: '',
    amenity: '',
    availableOnly: true,
    page: 1,
  });

  const queryString = (() => {
    const p = new URLSearchParams();
    if (filters.search) p.set('search', filters.search);
    if (filters.city) p.set('city', filters.city);
    if (filters.propertyType) p.set('propertyType', filters.propertyType);
    if (filters.minPrice) p.set('minPrice', filters.minPrice);
    if (filters.maxPrice) p.set('maxPrice', filters.maxPrice);
    if (filters.bedrooms) p.set('bedrooms', filters.bedrooms);
    if (filters.bathrooms) p.set('bathrooms', filters.bathrooms);
    if (filters.amenity) p.set('amenity', filters.amenity);
    if (filters.availableOnly) p.set('availableOnly', 'true');
    p.set('page', String(filters.page));
    p.set('limit', '12');
    return p.toString();
  })();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['listings-search', queryString],
    queryFn: () => api.get<PaginatedResult<Listing>>(`/listings?${queryString}`, true),
  });

  return (
    <AppShell title="Property & Listing Search">
      <div className="space-y-6">
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-4 text-sm font-semibold text-slate-900">
            <SlidersHorizontal className="h-4 w-4 text-blue-600" />
            Advanced Filters
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Input
              label="Keyword"
              placeholder="Loft, penthouse, address..."
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value, page: 1 }))}
            />
            <Input
              label="City"
              placeholder="Austin"
              value={filters.city}
              onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value, page: 1 }))}
            />
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Property Type</label>
              <select
                value={filters.propertyType}
                onChange={(e) => setFilters((f) => ({ ...f, propertyType: e.target.value, page: 1 }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">All Types</option>
                <option value="APARTMENT">Apartment</option>
                <option value="TOWNHOUSE">Townhouse</option>
                <option value="CONDO">Condo</option>
                <option value="HOUSE">House</option>
                <option value="STUDIO">Studio</option>
              </select>
            </div>
            <Input
              label="Amenity"
              placeholder="EV Charging, Fiber..."
              value={filters.amenity}
              onChange={(e) => setFilters((f) => ({ ...f, amenity: e.target.value, page: 1 }))}
            />
            <Input
              label="Min Rent ($)"
              type="number"
              placeholder="1000"
              value={filters.minPrice}
              onChange={(e) => setFilters((f) => ({ ...f, minPrice: e.target.value, page: 1 }))}
            />
            <Input
              label="Max Rent ($)"
              type="number"
              placeholder="5000"
              value={filters.maxPrice}
              onChange={(e) => setFilters((f) => ({ ...f, maxPrice: e.target.value, page: 1 }))}
            />
            <Input
              label="Min Bedrooms"
              type="number"
              min={0}
              value={filters.bedrooms}
              onChange={(e) => setFilters((f) => ({ ...f, bedrooms: e.target.value, page: 1 }))}
            />
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.availableOnly}
                  onChange={(e) => setFilters((f) => ({ ...f, availableOnly: e.target.checked, page: 1 }))}
                  className="rounded border-slate-300"
                />
                Available Units Only
              </label>
            </div>
          </div>
        </Card>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-56 w-full" />
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Unable to load listings"
            description="Ensure the PropertySphere backend API is running and reachable."
          />
        ) : (data?.items.length ?? 0) === 0 ? (
          <EmptyState
            title="No matching listings found"
            description="Try widening your rent range, city, or bedroom criteria."
            action={
              <Button
                variant="outline"
                onClick={() =>
                  setFilters({
                    search: '',
                    city: '',
                    propertyType: '',
                    minPrice: '',
                    maxPrice: '',
                    bedrooms: '',
                    bathrooms: '',
                    amenity: '',
                    availableOnly: false,
                    page: 1,
                  })
                }
              >
                Reset Filters
              </Button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {data!.items.map((l) => (
                <Card key={l.id} className="p-5 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <StatusBadge status={l.unit?.status ?? l.status} />
                      <span className="text-lg font-bold text-slate-900">
                        ${Number(l.monthlyRent).toLocaleString()}/mo
                      </span>
                    </div>
                    <h3 className="font-semibold text-slate-900">{l.title}</h3>
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {l.property?.addressLine1}, {l.property?.city}, {l.property?.state}
                    </p>
                    <p className="text-xs text-slate-600 line-clamp-2">{l.description}</p>
                    <div className="text-xs text-slate-500">
                      {l.unit?.bedrooms} BR • {l.unit?.bathrooms} BA • {l.unit?.areaSqft} sqft
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-xs text-slate-500">Deposit: ${Number(l.securityDeposit).toLocaleString()}</span>
                    <Link href={`/listings/${l.id}`}>
                      <Button size="sm">Details</Button>
                    </Link>
                  </div>
                </Card>
              ))}
            </div>

            {data!.meta.totalPages > 1 && (
              <div className="flex justify-center gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={filters.page <= 1}
                  onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
                >
                  Previous
                </Button>
                <span className="px-3 py-1.5 text-xs text-slate-600">
                  Page {data!.meta.page} of {data!.meta.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={filters.page >= data!.meta.totalPages}
                  onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
