'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Bookmark, CreditCard, FileText, KeyRound, Shield, Wrench } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, EmptyState, Input, Modal, Skeleton, StatCard, StatusBadge } from '@/components/ui';
import type {
  Application,
  Deposit,
  DocumentRecord,
  Lease,
  Listing,
  MaintenanceRequest,
  PaginatedResult,
  RentSchedule,
  SiteVisit,
} from '@/types';

interface PaymentRecord {
  id: string;
  amount: string | number;
  currency: string;
  status: string;
  providerPaymentId?: string;
  createdAt: string;
  lease?: { leaseNumber: string } | null;
}

interface SavedRecord {
  id: string;
  listingId: string;
  listing: Listing;
}

interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export default function TenantPortalPage() {
  const { user, isLoading } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [showMaintModal, setShowMaintModal] = useState(false);
  const [maintTitle, setMaintTitle] = useState('');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintPriority, setMaintPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');

  const [showDocModal, setShowDocModal] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('INCOME_PROOF');

  const { data: leases } = useQuery({
    queryKey: ['tenant-leases'],
    queryFn: () => api.get<PaginatedResult<Lease>>('/leases'),
    enabled: Boolean(user),
  });

  const { data: schedules } = useQuery({
    queryKey: ['tenant-schedules'],
    queryFn: () => api.get<PaginatedResult<RentSchedule>>('/rent/schedules'),
    enabled: Boolean(user),
  });

  const { data: payments } = useQuery({
    queryKey: ['tenant-payments'],
    queryFn: () => api.get<PaginatedResult<PaymentRecord>>('/payments'),
    enabled: Boolean(user),
  });

  const { data: deposits } = useQuery({
    queryKey: ['tenant-deposits'],
    queryFn: () => api.get<Deposit[]>('/deposits'),
    enabled: Boolean(user),
  });

  const { data: saved } = useQuery({
    queryKey: ['tenant-saved'],
    queryFn: () => api.get<SavedRecord[]>('/listings/saved/me'),
    enabled: Boolean(user),
  });

  const { data: applications } = useQuery({
    queryKey: ['tenant-applications'],
    queryFn: () => api.get<PaginatedResult<Application>>('/applications'),
    enabled: Boolean(user),
  });

  const { data: visits } = useQuery({
    queryKey: ['tenant-visits'],
    queryFn: () => api.get<PaginatedResult<SiteVisit>>('/visits'),
    enabled: Boolean(user),
  });

  const { data: maintenance } = useQuery({
    queryKey: ['tenant-maintenance'],
    queryFn: () => api.get<PaginatedResult<MaintenanceRequest>>('/maintenance'),
    enabled: Boolean(user),
  });

  const { data: documents } = useQuery({
    queryKey: ['tenant-documents'],
    queryFn: () => api.get<DocumentRecord[]>('/documents'),
    enabled: Boolean(user),
  });

  const { data: notifications } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: NotificationRecord[]; unreadCount: number }>('/notifications'),
    enabled: Boolean(user),
  });

  const payMutation = useMutation({
    mutationFn: (schedule: RentSchedule) => {
      const remaining = Math.max(0, Number(schedule.amountDue) + Number(schedule.lateFee) - Number(schedule.amountPaid));
      return api.post('/payments', {
        leaseId: schedule.leaseId,
        rentScheduleId: schedule.id,
        amount: remaining,
        idempotencyKey: `ui-pay-${schedule.id}-${Date.now()}`,
        autoConfirmSandbox: true,
      });
    },
    onSuccess: () => {
      notify('Sandbox rent payment recorded!', 'success');
      qc.invalidateQueries();
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const createMaintMutation = useMutation({
    mutationFn: () => {
      const activeLease = leases?.items.find((l) => l.status === 'ACTIVE');
      if (!activeLease) throw new Error('An active lease is required to submit unit maintenance');
      return api.post('/maintenance', {
        unitId: activeLease.unitId,
        leaseId: activeLease.id,
        title: maintTitle,
        description: maintDesc,
        priority: maintPriority,
      });
    },
    onSuccess: () => {
      notify('Maintenance ticket created', 'success');
      setShowMaintModal(false);
      setMaintTitle('');
      setMaintDesc('');
      qc.invalidateQueries({ queryKey: ['tenant-maintenance'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const uploadDocMutation = useMutation({
    mutationFn: () => api.post('/documents', { title: docTitle, category: docCategory, isPrivate: true }),
    onSuccess: () => {
      notify('Private document uploaded', 'success');
      setShowDocModal(false);
      setDocTitle('');
      qc.invalidateQueries({ queryKey: ['tenant-documents'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const removeSavedMutation = useMutation({
    mutationFn: (listingId: string) => api.delete(`/listings/${listingId}/save`),
    onSuccess: () => {
      notify('Removed from saved properties', 'info');
      qc.invalidateQueries({ queryKey: ['tenant-saved'] });
    },
  });

  const cancelVisitMutation = useMutation({
    mutationFn: (visitId: string) => api.post(`/visits/${visitId}/cancel`, { reason: 'Cancelled by visitor' }),
    onSuccess: () => {
      notify('Site visit cancelled', 'info');
      qc.invalidateQueries({ queryKey: ['tenant-visits'] });
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id?: string) => (id ? api.patch(`/notifications/${id}/read`) : api.patch('/notifications/read-all')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (isLoading) return <AppShell title="Tenant Portal"><Skeleton className="h-96 w-full" /></AppShell>;
  if (!user) return <AppShell title="Tenant Portal"><EmptyState title="Sign in required" description="Please sign in to access your Tenant Portal." /></AppShell>;

  const activeLease = leases?.items.find((l) => l.status === 'ACTIVE');

  return (
    <AppShell title="Tenant Portal">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Active Lease"
            value={activeLease?.leaseNumber ?? 'None'}
            subtext={activeLease ? `${activeLease.property?.name} Unit ${activeLease.unit?.unitNumber}` : 'No active lease'}
            icon={<KeyRound className="h-5 w-5" />}
          />
          <StatCard
            label="Monthly Rent"
            value={activeLease ? `$${Number(activeLease.monthlyRent).toLocaleString()}` : '$0'}
            icon={<CreditCard className="h-5 w-5" />}
          />
          <StatCard
            label="Security Deposit Held"
            value={`$${(deposits ?? []).reduce((s, d) => s + Number(d.amountHeld), 0).toLocaleString()}`}
            icon={<Shield className="h-5 w-5" />}
          />
          <StatCard
            label="Applications / Visits"
            value={`${applications?.items.length ?? 0} / ${visits?.items.length ?? 0}`}
            icon={<FileText className="h-5 w-5" />}
          />
        </div>

        {/* Rent Schedule & Sandbox Pay */}
        <Card>
          <CardHeader title="Rent Schedules & Payments" subtitle="Pay scheduled rent via Sandbox Payment Gateway" />
          <div className="divide-y divide-slate-100">
            {(schedules?.items ?? []).length === 0 ? (
              <div className="p-5 text-xs text-slate-500">No rent schedules yet.</div>
            ) : (
              schedules!.items.map((s) => {
                const balance = Math.max(0, Number(s.amountDue) + Number(s.lateFee) - Number(s.amountPaid));
                return (
                  <div key={s.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900">
                        Due {new Date(s.dueDate).toLocaleDateString()} — ${Number(s.amountDue).toLocaleString()}
                      </div>
                      <div className="text-xs text-slate-500">
                        Paid: ${Number(s.amountPaid).toLocaleString()} • Balance: ${balance.toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={s.status} />
                      {balance > 0 && (
                        <Button size="sm" onClick={() => payMutation.mutate(s)} disabled={payMutation.isPending}>
                          Pay ${balance.toLocaleString()} (Sandbox)
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader
              title="Maintenance Requests"
              action={
                activeLease && (
                  <Button size="sm" onClick={() => setShowMaintModal(true)}>
                    <Wrench className="h-3.5 w-3.5" /> New Ticket
                  </Button>
                )
              }
            />
            <div className="divide-y divide-slate-100">
              {(maintenance?.items ?? []).map((m) => (
                <div key={m.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="font-medium text-sm">{m.title}</div>
                    <div className="text-xs text-slate-500">{m.category} • {m.priority}</div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Private Documents & Applications"
              action={
                <Button size="sm" variant="outline" onClick={() => setShowDocModal(true)}>
                  Upload Document
                </Button>
              }
            />
            <div className="divide-y divide-slate-100">
              {(applications?.items ?? []).map((a) => (
                <div key={a.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="font-medium text-sm">{a.listing?.title}</div>
                    <div className="text-xs text-slate-500">Move-in: {new Date(a.desiredMoveIn).toLocaleDateString()}</div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
              {(documents ?? []).map((doc) => (
                <div key={doc.id} className="p-4 flex items-center justify-between">
                  <div className="text-sm font-medium">{doc.title}</div>
                  <StatusBadge status={doc.category} />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Saved Properties & Site Visits" />
            <div className="divide-y divide-slate-100">
              {(saved ?? []).map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-2">
                  <div>
                    <Link href={`/listings/${s.listingId}`} className="text-sm font-medium text-blue-600 hover:underline flex items-center gap-1">
                      <Bookmark className="h-3.5 w-3.5" /> {s.listing.title}
                    </Link>
                    <div className="text-xs text-slate-500">${Number(s.listing.monthlyRent).toLocaleString()}/mo</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => removeSavedMutation.mutate(s.listingId)}>
                    Remove
                  </Button>
                </div>
              ))}
              {(visits?.items ?? []).map((v) => (
                <div key={v.id} className="p-4 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{v.listing?.title}</div>
                    <div className="text-xs text-slate-500">Visit: {new Date(v.scheduledAt).toLocaleString()}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={v.status} />
                    {(v.status === 'REQUESTED' || v.status === 'CONFIRMED') && (
                      <Button size="sm" variant="outline" onClick={() => cancelVisitMutation.mutate(v.id)}>
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Notifications & Payment History"
              action={
                (notifications?.unreadCount ?? 0) > 0 && (
                  <Button size="sm" variant="outline" onClick={() => markReadMutation.mutate(undefined)}>
                    Mark All Read
                  </Button>
                )
              }
            />
            <div className="divide-y divide-slate-100">
              {(notifications?.items ?? []).map((n) => (
                <div key={n.id} className="p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium flex items-center gap-1.5">
                      <Bell className="h-3.5 w-3.5 text-blue-600" /> {n.title}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                  </div>
                  {!n.isRead && (
                    <Button size="sm" variant="ghost" onClick={() => markReadMutation.mutate(n.id)}>
                      Read
                    </Button>
                  )}
                </div>
              ))}
              {(payments?.items ?? []).map((p) => (
                <div key={p.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium">${Number(p.amount).toLocaleString()} ({p.lease?.leaseNumber ?? 'Lease'})</div>
                    <div className="text-xs text-slate-500">{new Date(p.createdAt).toLocaleString()}</div>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Modal open={showMaintModal} onClose={() => setShowMaintModal(false)} title="Submit Maintenance Request">
        <div className="space-y-3">
          <Input label="Issue Title" value={maintTitle} onChange={(e) => setMaintTitle(e.target.value)} />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
            <select
              value={maintPriority}
              onChange={(e) => setMaintPriority(e.target.value as typeof maintPriority)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={maintDesc}
              onChange={(e) => setMaintDesc(e.target.value)}
            />
          </div>
          <Button className="w-full" onClick={() => createMaintMutation.mutate()} disabled={createMaintMutation.isPending}>
            Submit Request
          </Button>
        </div>
      </Modal>

      <Modal open={showDocModal} onClose={() => setShowDocModal(false)} title="Upload Private Document">
        <div className="space-y-3">
          <Input label="Document Title" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Paystub_Nov2026.pdf" />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="INCOME_PROOF">Income Proof</option>
              <option value="IDENTITY">Identity</option>
              <option value="LEASE_CONTRACT">Lease Contract</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <Button className="w-full" onClick={() => uploadDocMutation.mutate()} disabled={uploadDocMutation.isPending}>
            Save Private Document
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
}
