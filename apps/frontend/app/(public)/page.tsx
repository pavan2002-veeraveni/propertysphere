'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Building2, Compass, MapPin, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, Input, Skeleton, StatusBadge } from '@/components/ui';
import type { Listing, PaginatedResult } from '@/types';

const PropertyMap = dynamic(() => import('@/components/maps/PropertyMap').then((m) => m.PropertyMap), {
  ssr: false,
  loading: () => <Skeleton className="h-80 w-full" />,
});

export default function HomePage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [city, setCity] = useState('');
  const [radiusKm, setRadiusKm] = useState('25');

  const { data: listingsData, isLoading } = useQuery({
    queryKey: ['public-listings', searchTerm, city],
    queryFn: () => {
      const params = new URLSearchParams();
      if (searchTerm) params.set('search', searchTerm);
      if (city) params.set('city', city);
      params.set('limit', '6');
      return api.get<PaginatedResult<Listing>>(`/listings?${params.toString()}`, true);
    },
  });

  const { data: geoData } = useQuery({
    queryKey: ['geo-nearby', radiusKm],
    queryFn: () =>
      api.get<{
        items: Array<{
          id: string;
          property_id?: string;
          name: string;
          city: string;
          state: string;
          latitude: number;
          longitude: number;
          distanceKm?: number;
          distance_km?: number;
        }>;
      }>(`/analytics/geospatial?lat=30.2672&lng=-97.7431&radiusKm=${radiusKm}`, true),
  });

  const mapPoints = (geoData?.items ?? []).map((p) => ({
    id: p.id ?? p.property_id ?? p.name,
    name: p.name,
    city: p.city,
    state: p.state,
    latitude: Number(p.latitude),
    longitude: Number(p.longitude),
    distanceKm: p.distanceKm ?? p.distance_km,
  }));

  return (
    <AppShell title="PropertySphere Marketplace">
      <div className="space-y-8">
        {/* Hero Search Banner */}
        <section className="rounded-2xl bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 p-6 lg:p-10 text-white shadow-lg">
          <div className="max-w-3xl space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-xs font-medium text-blue-200 border border-blue-400/30">
              <Sparkles className="h-3.5 w-3.5" /> End-to-End Rental Lifecycle Platform
            </span>
            <h2 className="text-3xl lg:text-4xl font-bold tracking-tight">
              Discover verified residences, schedule tours, and manage leases in one place.
            </h2>
            <p className="text-sm text-slate-300">
              Real-time availability backed by PostgreSQL lease integrity, geospatial search, and transparent rent & facility operations.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-4 gap-3 bg-white/10 backdrop-blur rounded-xl p-3 border border-white/15">
            <Input
              placeholder="Search title, building, keyword..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-white text-slate-900"
            />
            <Input
              placeholder="City (e.g. Austin)"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="bg-white text-slate-900"
            />
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              aria-label="Geospatial search radius"
            >
              <option value="5">Within 5 km</option>
              <option value="15">Within 15 km</option>
              <option value="25">Within 25 km</option>
              <option value="50">Within 50 km</option>
            </select>
            <Link href={`/listings?search=${encodeURIComponent(searchTerm)}&city=${encodeURIComponent(city)}`}>
              <Button className="w-full h-full">
                <Search className="h-4 w-4" /> Explore Listings
              </Button>
            </Link>
          </div>
        </section>

        {/* Value Highlights */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-blue-50 p-2.5 text-blue-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Conflict-Free Leases</h3>
              <p className="text-xs text-slate-500 mt-1">
                PostgreSQL exclusion constraints guarantee zero double-booked units and step-verified contract activation.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-600">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Geospatial Discovery</h3>
              <p className="text-xs text-slate-500 mt-1">
                Powered by Python FastAPI distance math and area analytics for accurate radius filtering.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-indigo-50 p-2.5 text-indigo-600">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Unified Portals</h3>
              <p className="text-xs text-slate-500 mt-1">
                Dedicated workspaces for Property Owners, Brokers, Tenants, Facility Managers, and Admins.
              </p>
            </div>
          </Card>
        </section>

        {/* Geospatial Map Preview */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Geospatial Property Explorer</h3>
              <p className="text-xs text-slate-500">
                Properties within {radiusKm} km of downtown Austin (30.2672, -97.7431)
              </p>
            </div>
            <Link href="/listings">
              <Button variant="outline" size="sm">
                Advanced Search
              </Button>
            </Link>
          </div>
          <PropertyMap points={mapPoints} />
        </section>

        {/* Featured Listings */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-slate-900">Available Listings</h3>
            <Link href="/listings" className="text-sm font-medium text-blue-600 hover:underline">
              View all listings →
            </Link>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-64 w-full" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {(listingsData?.items ?? []).map((listing) => (
                <Card key={listing.id} className="flex flex-col justify-between overflow-hidden hover:shadow-md transition-shadow">
                  <div className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={listing.unit?.status ?? listing.status} />
                      <span className="text-lg font-bold text-slate-900">
                        ${Number(listing.monthlyRent).toLocaleString()}
                        <span className="text-xs font-normal text-slate-500">/mo</span>
                      </span>
                    </div>
                    <div>
                      <h4 className="font-semibold text-slate-900 line-clamp-2">{listing.title}</h4>
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5" />
                        {listing.property?.name} • {listing.property?.city}, {listing.property?.state}
                      </p>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">{listing.description}</p>
                    <div className="flex items-center gap-3 text-xs text-slate-600 pt-1">
                      <span>{listing.unit?.bedrooms ?? 0} Beds</span>
                      <span>•</span>
                      <span>{listing.unit?.bathrooms ?? 1} Baths</span>
                      <span>•</span>
                      <span>{listing.unit?.areaSqft ?? 0} sqft</span>
                    </div>
                  </div>
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      Available {new Date(listing.availableFrom).toLocaleDateString()}
                    </span>
                    <Link href={`/listings/${listing.id}`}>
                      <Button size="sm">View & Apply</Button>
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
