'use client';

import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Bookmark, Calendar, FileText, MapPin, MessageSquare } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, Input, Skeleton, StatusBadge } from '@/components/ui';
import type { Listing } from '@/types';

export default function ListingDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { notify } = useToast();

  const [inquirySubject, setInquirySubject] = useState('');
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [visitAt, setVisitAt] = useState('2026-12-20T15:00');
  const [desiredMoveIn, setDesiredMoveIn] = useState('2027-01-01');
  const [monthlyIncome, setMonthlyIncome] = useState('8500');
  const [occupantsCount, setOccupantsCount] = useState('1');

  const { data: listing, isLoading } = useQuery({
    queryKey: ['listing-detail', id],
    queryFn: () => api.get<Listing>(`/listings/${id}`, true),
  });

  const saveMutation = useMutation({
    mutationFn: () => api.post(`/listings/${id}/save`),
    onSuccess: () => notify('Saved to your favorites', 'success'),
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const inquiryMutation = useMutation({
    mutationFn: () =>
      api.post('/inquiries', {
        listingId: id,
        subject: inquirySubject,
        message: inquiryMessage,
      }),
    onSuccess: () => {
      notify('Inquiry sent to broker/owner', 'success');
      setInquirySubject('');
      setInquiryMessage('');
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const visitMutation = useMutation({
    mutationFn: () =>
      api.post('/visits', {
        listingId: id,
        scheduledAt: new Date(visitAt).toISOString(),
        notes: 'Scheduled via PropertySphere listing page',
      }),
    onSuccess: () => notify('Site visit requested', 'success'),
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      api.post('/applications', {
        listingId: id,
        desiredMoveIn,
        monthlyIncome: Number(monthlyIncome),
        occupantsCount: Number(occupantsCount),
        leaseTermMonths: listing?.minLeaseMonths ?? 12,
        submitImmediately: true,
      }),
    onSuccess: () => {
      notify('Rental application submitted!', 'success');
      router.push('/tenant');
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  if (isLoading) {
    return (
      <AppShell title="Listing Details">
        <Skeleton className="h-96 w-full" />
      </AppShell>
    );
  }

  if (!listing) {
    return (
      <AppShell title="Listing Not Found">
        <Card className="p-8 text-center">Listing could not be found.</Card>
      </AppShell>
    );
  }

  const requireLoginRedirect = () => {
    notify('Please sign in to submit inquiries, visits, or applications', 'info');
    router.push('/login');
  };

  return (
    <AppShell title={listing.title}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <StatusBadge status={listing.status} />
                <StatusBadge status={listing.unit?.status ?? 'AVAILABLE'} />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => (user ? saveMutation.mutate() : requireLoginRedirect())}
              >
                <Bookmark className="h-4 w-4" /> Save Property
              </Button>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-slate-900">{listing.title}</h2>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                <MapPin className="h-4 w-4 text-blue-600" />
                {listing.property?.name} — {listing.property?.addressLine1}, {listing.property?.city},{' '}
                {listing.property?.state} {listing.property?.postalCode}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl bg-slate-50 p-4 border border-slate-200">
              <div>
                <div className="text-xs text-slate-500">Monthly Rent</div>
                <div className="text-lg font-bold text-slate-900">${Number(listing.monthlyRent).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Security Deposit</div>
                <div className="text-lg font-bold text-slate-900">
                  ${Number(listing.securityDeposit).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Size</div>
                <div className="text-lg font-bold text-slate-900">{listing.unit?.areaSqft} sqft</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Layout</div>
                <div className="text-lg font-bold text-slate-900">
                  {listing.unit?.bedrooms} BD / {listing.unit?.bathrooms} BA
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900">Description</h3>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">{listing.description}</p>
            </div>

            {listing.property?.amenities && listing.property.amenities.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">Property Amenities</h3>
                <div className="flex flex-wrap gap-2">
                  {listing.property.amenities.map((pa) => (
                    <span
                      key={pa.amenity.id}
                      className="rounded-lg bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 border border-blue-100"
                    >
                      {pa.amenity.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* Inquiry Card */}
          <Card>
            <CardHeader title="Send Tenant Inquiry" subtitle="Ask the listing broker or owner a question" />
            <div className="p-5 space-y-3">
              <Input
                label="Subject"
                placeholder="Parking, lease term, or move-in question"
                value={inquirySubject}
                onChange={(e) => setInquirySubject(e.target.value)}
              />
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  rows={3}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Write your question..."
                  value={inquiryMessage}
                  onChange={(e) => setInquiryMessage(e.target.value)}
                />
              </div>
              <Button
                onClick={() => (user ? inquiryMutation.mutate() : requireLoginRedirect())}
                disabled={inquiryMutation.isPending || inquirySubject.length < 3}
              >
                <MessageSquare className="h-4 w-4" /> Send Inquiry
              </Button>
            </div>
          </Card>
        </div>

        {/* Right Sidebar: Visit + Application */}
        <div className="space-y-6">
          <Card>
            <CardHeader title="Schedule Site Visit" subtitle="Request a guided property tour" />
            <div className="p-5 space-y-3">
              <Input
                label="Preferred Date & Time"
                type="datetime-local"
                value={visitAt}
                onChange={(e) => setVisitAt(e.target.value)}
              />
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => (user ? visitMutation.mutate() : requireLoginRedirect())}
                disabled={visitMutation.isPending}
              >
                <Calendar className="h-4 w-4" /> Request Site Visit
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="Submit Rental Application" subtitle="Requires owner review & contract before lease activation" />
            <div className="p-5 space-y-3">
              <Input
                label="Desired Move-in Date"
                type="date"
                value={desiredMoveIn}
                onChange={(e) => setDesiredMoveIn(e.target.value)}
              />
              <Input
                label="Gross Monthly Income ($)"
                type="number"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
              />
              <Input
                label="Occupants"
                type="number"
                min={1}
                value={occupantsCount}
                onChange={(e) => setOccupantsCount(e.target.value)}
              />
              <Button
                className="w-full"
                onClick={() => (user ? applyMutation.mutate() : requireLoginRedirect())}
                disabled={applyMutation.isPending}
              >
                <FileText className="h-4 w-4" /> Submit Application
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
