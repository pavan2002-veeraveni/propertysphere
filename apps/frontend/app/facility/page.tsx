'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, DollarSign, Receipt, Wrench } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, EmptyState, Input, Modal, Skeleton, StatCard, StatusBadge } from '@/components/ui';
import type { MaintenanceRequest, PaginatedResult } from '@/types';

export default function FacilityPortalPage() {
  const { user, isLoading } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [expenseTicket, setExpenseTicket] = useState<MaintenanceRequest | null>(null);
  const [vendorName, setVendorName] = useState('');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('150');
  const [invoiceNumber, setInvoiceNumber] = useState('');

  const { data: tickets } = useQuery({
    queryKey: ['facility-tickets'],
    queryFn: () => api.get<PaginatedResult<MaintenanceRequest>>('/maintenance'),
    enabled: Boolean(user),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status, actualCost }: { id: string; status: string; actualCost?: number }) =>
      status === 'COMPLETED'
        ? api.post(`/maintenance/${id}/complete`, { actualCost: actualCost ?? 175, comment: 'Completed by Facility Operations' })
        : api.patch(`/maintenance/${id}`, { status }),
    onSuccess: () => {
      notify('Maintenance ticket updated', 'success');
      qc.invalidateQueries({ queryKey: ['facility-tickets'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const addExpenseMutation = useMutation({
    mutationFn: () =>
      api.post(`/maintenance/${expenseTicket!.id}/expenses`, {
        vendorName,
        description: expenseDesc,
        amount: Number(expenseAmount),
        invoiceNumber: invoiceNumber || undefined,
      }),
    onSuccess: () => {
      notify('Maintenance expense recorded', 'success');
      setExpenseTicket(null);
      setVendorName('');
      setExpenseDesc('');
      setInvoiceNumber('');
      qc.invalidateQueries({ queryKey: ['facility-tickets'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  if (isLoading) return <AppShell title="Facility Management Portal"><Skeleton className="h-96 w-full" /></AppShell>;
  if (!user) return <AppShell title="Facility Management Portal"><EmptyState title="Sign in required" description="Please sign in as a Facility Manager." /></AppShell>;

  const items = tickets?.items ?? [];
  const openCount = items.filter((t) => t.status === 'OPEN' || t.status === 'ASSIGNED').length;
  const inProgressCount = items.filter((t) => t.status === 'IN_PROGRESS').length;
  const completedCount = items.filter((t) => t.status === 'COMPLETED').length;
  const totalCost = items.reduce((s, t) => s + Number(t.actualCost ?? 0), 0);

  return (
    <AppShell title="Facility Management Portal">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Open / Assigned" value={openCount} icon={<Clock className="h-5 w-5" />} />
          <StatCard label="In Progress" value={inProgressCount} icon={<Wrench className="h-5 w-5" />} />
          <StatCard label="Completed" value={completedCount} icon={<CheckCircle2 className="h-5 w-5" />} />
          <StatCard label="Tracked Expenses" value={`$${totalCost.toLocaleString()}`} icon={<DollarSign className="h-5 w-5" />} />
        </div>

        <Card>
          <CardHeader title="Maintenance Work Orders" subtitle="Update work status, track priority, and log vendor expenses" />
          <div className="divide-y divide-slate-100">
            {items.map((t) => (
              <div key={t.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">{t.title}</span>
                    <StatusBadge status={t.priority} />
                    <StatusBadge status={t.status} />
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {t.property?.name} Unit {t.unit?.unitNumber} • Category: {t.category} • Actual Cost: $
                    {Number(t.actualCost ?? 0).toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">{t.description}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(t.status === 'OPEN' || t.status === 'ASSIGNED' || t.status === 'ON_HOLD') && (
                    <Button size="sm" variant="outline" onClick={() => updateStatus.mutate({ id: t.id, status: 'IN_PROGRESS' })}>
                      Start Work
                    </Button>
                  )}
                  {t.status === 'IN_PROGRESS' && (
                    <Button size="sm" variant="outline" onClick={() => updateStatus.mutate({ id: t.id, status: 'ON_HOLD' })}>
                      Put On Hold
                    </Button>
                  )}
                  {t.status !== 'COMPLETED' && t.status !== 'CANCELLED' && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setExpenseTicket(t)}>
                        <Receipt className="h-3.5 w-3.5" /> Log Expense
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => updateStatus.mutate({ id: t.id, status: 'COMPLETED', actualCost: Number(t.actualCost ?? t.estimatedCost ?? 175) })}
                      >
                        Complete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={Boolean(expenseTicket)} onClose={() => setExpenseTicket(null)} title="Log Maintenance Expense">
        <div className="space-y-3">
          <Input label="Vendor Name" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Hill Country Climate Tech" />
          <Input label="Work Description" value={expenseDesc} onChange={(e) => setExpenseDesc(e.target.value)} placeholder="Parts and labor" />
          <Input label="Amount ($)" type="number" value={expenseAmount} onChange={(e) => setExpenseAmount(e.target.value)} />
          <Input label="Invoice Number (optional)" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          <Button className="w-full" onClick={() => addExpenseMutation.mutate()} disabled={addExpenseMutation.isPending}>
            Save Expense
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
}
