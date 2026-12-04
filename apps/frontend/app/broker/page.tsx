'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Calendar, MessageSquare, Users } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, EmptyState, Modal, Skeleton, StatCard, StatusBadge } from '@/components/ui';
import type { Application, Inquiry, PaginatedResult, Property, SiteVisit } from '@/types';

export default function BrokerPortalPage() {
  const { user, isLoading } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [selectedInquiry, setSelectedInquiry] = useState<Inquiry | null>(null);
  const [responseNotes, setResponseNotes] = useState('');
  const [inquiryStatus, setInquiryStatus] = useState<'CONTACTED' | 'VISIT_SCHEDULED' | 'CLOSED'>('CONTACTED');

  const { data: properties } = useQuery({
    queryKey: ['broker-properties'],
    queryFn: () => api.get<PaginatedResult<Property & { brokers?: Array<{ broker: { id: string }; commissionRate: string | number }> }>>('/properties'),
    enabled: Boolean(user),
  });

  const { data: inquiries } = useQuery({
    queryKey: ['broker-inquiries'],
    queryFn: () => api.get<PaginatedResult<Inquiry>>('/inquiries'),
    enabled: Boolean(user),
  });

  const { data: visits } = useQuery({
    queryKey: ['broker-visits'],
    queryFn: () => api.get<PaginatedResult<SiteVisit>>('/visits'),
    enabled: Boolean(user),
  });

  const { data: applications } = useQuery({
    queryKey: ['broker-applications'],
    queryFn: () => api.get<PaginatedResult<Application>>('/applications'),
    enabled: Boolean(user),
  });

  const visitAction = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'confirm' | 'cancel' }) => api.post(`/visits/${id}/${action}`),
    onSuccess: () => {
      notify('Site visit updated', 'success');
      qc.invalidateQueries({ queryKey: ['broker-visits'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const updateInquiryMutation = useMutation({
    mutationFn: () =>
      api.patch(`/inquiries/${selectedInquiry!.id}`, {
        status: inquiryStatus,
        responseNotes,
      }),
    onSuccess: () => {
      notify('Inquiry follow-up saved', 'success');
      setSelectedInquiry(null);
      setResponseNotes('');
      qc.invalidateQueries({ queryKey: ['broker-inquiries'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  if (isLoading) return <AppShell title="Broker CRM"><Skeleton className="h-96 w-full" /></AppShell>;
  if (!user) return <AppShell title="Broker CRM"><EmptyState title="Sign in required" description="Please sign in as a Broker." /></AppShell>;

  return (
    <AppShell title="Broker CRM">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Assigned Properties" value={properties?.items.length ?? 0} icon={<Briefcase className="h-5 w-5" />} />
          <StatCard label="Active Inquiries" value={inquiries?.items.length ?? 0} icon={<MessageSquare className="h-5 w-5" />} />
          <StatCard label="Scheduled Visits" value={visits?.items.length ?? 0} icon={<Calendar className="h-5 w-5" />} />
          <StatCard label="Tracked Applications" value={applications?.items.length ?? 0} icon={<Users className="h-5 w-5" />} />
        </div>

        <Card>
          <CardHeader title="Assigned Properties & Commission Schedule" subtitle="Active portfolio mandates" />
          <div className="divide-y divide-slate-100">
            {(properties?.items ?? []).map((p) => {
              const myBrokerage = p.brokers?.find((b) => b.broker.id === user.id);
              return (
                <div key={p.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-sm text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.city}, {p.state} • Units: {p.units?.length ?? 0}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-blue-700 bg-blue-50 px-2.5 py-1 rounded">
                      Commission: {myBrokerage ? `${Number(myBrokerage.commissionRate)}%` : 'Standard'}
                    </span>
                    <StatusBadge status={p.status} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Tenant Inquiries & Leads" subtitle="Follow up on listing leads" />
            <div className="divide-y divide-slate-100">
              {(inquiries?.items ?? []).map((inq) => (
                <div key={inq.id} className="p-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{inq.subject}</span>
                      <StatusBadge status={inq.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {inq.tenant?.firstName} {inq.tenant?.lastName} ({inq.tenant?.email}) • {inq.listing?.title}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">{inq.message}</p>
                    {inq.responseNotes && (
                      <p className="text-xs text-emerald-700 mt-1 bg-emerald-50 px-2 py-1 rounded">
                        Note: {inq.responseNotes}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedInquiry(inq);
                      setResponseNotes(inq.responseNotes ?? '');
                    }}
                  >
                    Follow Up
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Site Visits Schedule" subtitle="Confirm or cancel prospective tenant tours" />
            <div className="divide-y divide-slate-100">
              {(visits?.items ?? []).map((v) => (
                <div key={v.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{v.listing?.title}</span>
                      <StatusBadge status={v.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Visitor: {v.visitor?.firstName} {v.visitor?.lastName} •{' '}
                      {new Date(v.scheduledAt).toLocaleString()}
                    </p>
                  </div>
                  {v.status === 'REQUESTED' && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => visitAction.mutate({ id: v.id, action: 'confirm' })}>
                        Confirm
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => visitAction.mutate({ id: v.id, action: 'cancel' })}>
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Tracked Rental Applications" subtitle="Pipeline status across assigned properties" />
          <div className="divide-y divide-slate-100">
            {(applications?.items ?? []).map((a) => (
              <div key={a.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-sm">
                    {a.applicant?.firstName} {a.applicant?.lastName} — {a.listing?.title}
                  </div>
                  <div className="text-xs text-slate-500">
                    Unit {a.unit?.unitNumber} • Move-in: {new Date(a.desiredMoveIn).toLocaleDateString()}
                  </div>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={Boolean(selectedInquiry)} onClose={() => setSelectedInquiry(null)} title="Log Inquiry Follow-up">
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Lead Status</label>
            <select
              value={inquiryStatus}
              onChange={(e) => setInquiryStatus(e.target.value as typeof inquiryStatus)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="CONTACTED">Contacted</option>
              <option value="VISIT_SCHEDULED">Visit Scheduled</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Follow-up Notes</label>
            <textarea
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={responseNotes}
              onChange={(e) => setResponseNotes(e.target.value)}
            />
          </div>
          <Button className="w-full" onClick={() => updateInquiryMutation.mutate()} disabled={updateInquiryMutation.isPending}>
            Save Follow-up
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
}
