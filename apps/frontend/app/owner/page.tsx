'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, DollarSign, FileSignature, FileText, Plus, RefreshCw, TrendingUp, Wrench } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { PortfolioCharts } from '@/components/charts/PortfolioCharts';
import { Button, Card, CardHeader, EmptyState, Input, Modal, Skeleton, StatCard, StatusBadge } from '@/components/ui';
import type {
  Application,
  DashboardAnalytics,
  Deposit,
  DocumentRecord,
  Lease,
  Listing,
  MaintenanceRequest,
  PaginatedResult,
  Property,
  RentSchedule,
} from '@/types';

export default function OwnerPortalPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'overview' | 'properties' | 'applications' | 'leases' | 'rent' | 'maintenance' | 'documents'>('overview');
  const [showPropModal, setShowPropModal] = useState(false);
  const [propForm, setPropForm] = useState({
    name: '',
    propertyType: 'APARTMENT',
    addressLine1: '',
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
    estimatedValue: '1200000',
  });

  const [unitPropertyId, setUnitPropertyId] = useState<string | null>(null);
  const [unitForm, setUnitForm] = useState({
    unitNumber: '',
    floor: '1',
    bedrooms: '2',
    bathrooms: '2',
    areaSqft: '1050',
    baseRent: '2400',
    securityDepositAmount: '2400',
  });

  const [showListingModal, setShowListingModal] = useState(false);
  const [listingForm, setListingForm] = useState({
    unitId: '',
    title: '',
    description: '',
    monthlyRent: '2400',
    securityDeposit: '2400',
    availableFrom: '2027-01-01',
  });

  const [renewLeaseTarget, setRenewLeaseTarget] = useState<Lease | null>(null);
  const [renewForm, setRenewForm] = useState({
    newStartDate: '2027-09-01',
    newEndDate: '2028-08-31',
    newMonthlyRent: '2950',
    notes: 'Annual renewal offer',
  });

  const [refundDepositTarget, setRefundDepositTarget] = useState<Deposit | null>(null);
  const [refundForm, setRefundForm] = useState({
    refundAmount: '2850',
    deductionAmount: '0',
    reason: 'Move-out inspection cleared',
  });

  const [showDocModal, setShowDocModal] = useState(false);
  const [docForm, setDocForm] = useState({ title: '', category: 'PROPERTY_DEED', isPrivate: true });

  const { data: analytics } = useQuery({
    queryKey: ['owner-analytics'],
    queryFn: () => api.get<DashboardAnalytics>('/analytics/dashboard'),
    enabled: Boolean(user),
  });

  const { data: occupancy } = useQuery({
    queryKey: ['owner-occupancy'],
    queryFn: () => api.get<{ properties: Array<{ propertyName?: string; property_name?: string; occupancyRate?: number; occupancy_rate_pct?: number }> }>('/analytics/occupancy'),
    enabled: Boolean(user),
  });

  const { data: maintCost } = useQuery({
    queryKey: ['owner-maint-cost'],
    queryFn: () => api.get<{ byCategory?: Record<string, number>; by_category?: Array<{ category: string; total_cost: number }> }>('/analytics/maintenance-cost'),
    enabled: Boolean(user),
  });

  const { data: properties } = useQuery({
    queryKey: ['owner-properties'],
    queryFn: () => api.get<PaginatedResult<Property>>('/properties'),
    enabled: Boolean(user),
  });

  const { data: listings } = useQuery({
    queryKey: ['owner-listings'],
    queryFn: () => api.get<PaginatedResult<Listing>>('/listings?manage=true'),
    enabled: Boolean(user),
  });

  const { data: applications } = useQuery({
    queryKey: ['owner-applications'],
    queryFn: () => api.get<PaginatedResult<Application>>('/applications'),
    enabled: Boolean(user),
  });

  const { data: leases } = useQuery({
    queryKey: ['owner-leases'],
    queryFn: () => api.get<PaginatedResult<Lease>>('/leases'),
    enabled: Boolean(user),
  });

  const { data: schedules } = useQuery({
    queryKey: ['owner-rent-schedules'],
    queryFn: () => api.get<PaginatedResult<RentSchedule>>('/rent/schedules'),
    enabled: Boolean(user),
  });

  const { data: deposits } = useQuery({
    queryKey: ['owner-deposits'],
    queryFn: () => api.get<Deposit[]>('/deposits'),
    enabled: Boolean(user),
  });

  const { data: maintenance } = useQuery({
    queryKey: ['owner-maintenance'],
    queryFn: () => api.get<PaginatedResult<MaintenanceRequest>>('/maintenance'),
    enabled: Boolean(user),
  });

  const { data: documents } = useQuery({
    queryKey: ['owner-documents'],
    queryFn: () => api.get<DocumentRecord[]>('/documents'),
    enabled: Boolean(user),
  });

  const createPropertyMutation = useMutation({
    mutationFn: () =>
      api.post('/properties', {
        ...propForm,
        estimatedValue: Number(propForm.estimatedValue),
      }),
    onSuccess: () => {
      notify('Property registered', 'success');
      setShowPropModal(false);
      qc.invalidateQueries({ queryKey: ['owner-properties'] });
      qc.invalidateQueries({ queryKey: ['owner-analytics'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const createUnitMutation = useMutation({
    mutationFn: () =>
      api.post(`/properties/${unitPropertyId}/units`, {
        unitNumber: unitForm.unitNumber,
        floor: Number(unitForm.floor),
        bedrooms: Number(unitForm.bedrooms),
        bathrooms: Number(unitForm.bathrooms),
        areaSqft: Number(unitForm.areaSqft),
        baseRent: Number(unitForm.baseRent),
        securityDepositAmount: Number(unitForm.securityDepositAmount),
      }),
    onSuccess: () => {
      notify('Unit created', 'success');
      setUnitPropertyId(null);
      qc.invalidateQueries({ queryKey: ['owner-properties'] });
      qc.invalidateQueries({ queryKey: ['owner-analytics'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const createListingMutation = useMutation({
    mutationFn: () =>
      api.post('/listings', {
        unitId: listingForm.unitId,
        title: listingForm.title,
        description: listingForm.description,
        monthlyRent: Number(listingForm.monthlyRent),
        securityDeposit: Number(listingForm.securityDeposit),
        availableFrom: listingForm.availableFrom,
      }),
    onSuccess: () => {
      notify('Draft listing created', 'success');
      setShowListingModal(false);
      qc.invalidateQueries({ queryKey: ['owner-listings'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const uploadDocMutation = useMutation({
    mutationFn: () => api.post('/documents', docForm),
    onSuccess: () => {
      notify('Document uploaded', 'success');
      setShowDocModal(false);
      setDocForm({ title: '', category: 'PROPERTY_DEED', isPrivate: true });
      qc.invalidateQueries({ queryKey: ['owner-documents'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const actionMutation = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => api.post(path, body),
    onSuccess: () => {
      notify('Action completed', 'success');
      setRenewLeaseTarget(null);
      setRefundDepositTarget(null);
      qc.invalidateQueries();
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  if (authLoading) return <AppShell title="Property Owner Portal"><Skeleton className="h-96 w-full" /></AppShell>;
  if (!user) return <AppShell title="Property Owner Portal"><EmptyState title="Authentication required" description="Please sign in as a Property Owner." /></AppShell>;

  const occupancyChartData = (occupancy?.properties ?? []).map((p) => ({
    propertyName: p.propertyName ?? p.property_name ?? 'Property',
    occupancyRate: p.occupancyRate ?? p.occupancy_rate_pct ?? 0,
  }));

  const maintChartData = maintCost?.by_category
    ? maintCost.by_category.map((c) => ({ category: c.category, cost: c.total_cost }))
    : Object.entries(maintCost?.byCategory ?? {}).map(([category, cost]) => ({ category, cost }));

  const allUnits = (properties?.items ?? []).flatMap((p) =>
    (p.units ?? []).map((u) => ({ ...u, propertyName: p.name })),
  );

  return (
    <AppShell title="Property Owner Portal">
      <div className="space-y-6">
        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(['overview', 'properties', 'applications', 'leases', 'rent', 'maintenance', 'documents'] as const).map((t) => (
              <Button key={t} variant={tab === t ? 'primary' : 'outline'} size="sm" onClick={() => setTab(t)}>
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </Button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowListingModal(true)}>
              <Plus className="h-4 w-4" /> Create Listing
            </Button>
            <Button size="sm" onClick={() => setShowPropModal(true)}>
              <Plus className="h-4 w-4" /> Register Property
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Portfolio Occupancy"
            value={`${analytics?.occupancyRate ?? 0}%`}
            subtext={`${analytics?.occupiedUnits ?? 0} of ${analytics?.totalUnits ?? 0} units occupied`}
            icon={<Building2 className="h-5 w-5" />}
          />
          <StatCard
            label="Monthly Recurring Rent"
            value={`$${(analytics?.monthlyRecurringRent ?? 0).toLocaleString()}`}
            subtext={`Annualized: $${(analytics?.annualizedRent ?? 0).toLocaleString()}`}
            icon={<DollarSign className="h-5 w-5" />}
          />
          <StatCard
            label="Outstanding Arrears"
            value={`$${(analytics?.totalArrears ?? 0).toLocaleString()}`}
            subtext={`Collected: $${(analytics?.totalCollectedRent ?? 0).toLocaleString()}`}
            icon={<TrendingUp className="h-5 w-5" />}
          />
          <StatCard
            label="Open Maintenance"
            value={analytics?.openMaintenanceCount ?? 0}
            subtext={`Total Spend: $${(analytics?.totalMaintenanceCost ?? 0).toLocaleString()}`}
            icon={<Wrench className="h-5 w-5" />}
          />
        </div>

        {tab === 'overview' && (
          <div className="space-y-6">
            <PortfolioCharts occupancyData={occupancyChartData} maintenanceData={maintChartData} />
            <Card>
              <CardHeader title="Recent Listings" subtitle={`Engine: ${analytics?.analyticsEngine ?? 'loading'}`} />
              <div className="divide-y divide-slate-100">
                {(listings?.items ?? []).map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                    <div>
                      <div className="font-medium text-sm text-slate-900">{l.title}</div>
                      <div className="text-xs text-slate-500">
                        ${Number(l.monthlyRent).toLocaleString()}/mo • Unit {l.unit?.unitNumber}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={l.status} />
                      {l.status !== 'PUBLISHED' ? (
                        <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ path: `/listings/${l.id}/publish` })}>
                          Publish
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ path: `/listings/${l.id}/unpublish` })}>
                          Unpublish
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === 'properties' && (
          <Card>
            <CardHeader title="Owned Properties & Units" subtitle="Manage properties and add rentable units" />
            <div className="divide-y divide-slate-100">
              {(properties?.items ?? []).map((p) => (
                <div key={p.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-slate-900">{p.name}</h4>
                      <StatusBadge status={p.propertyType} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {p.addressLine1}, {p.city}, {p.state} {p.postalCode}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      Units tracked: {p.units?.length ?? 0} • Estimated Value: $
                      {Number(p.estimatedValue ?? 0).toLocaleString()}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {(p.units ?? []).map((u) => (
                        <span key={u.id} className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
                          {u.unitNumber} ({u.status})
                        </span>
                      ))}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setUnitPropertyId(p.id)}>
                    <Plus className="h-3.5 w-3.5" /> Add Unit
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        {tab === 'applications' && (
          <Card>
            <CardHeader
              title="Rental Applications"
              subtitle="Approving an application permits lease preparation; activation remains a separate contractual step"
            />
            <div className="divide-y divide-slate-100">
              {(applications?.items ?? []).map((a) => (
                <div key={a.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {a.applicant?.firstName} {a.applicant?.lastName}
                      </span>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {a.listing?.title} • Income: ${Number(a.monthlyIncome).toLocaleString()}/mo • Move-in:{' '}
                      {new Date(a.desiredMoveIn).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(a.status === 'SUBMITTED' || a.status === 'UNDER_REVIEW') && (
                      <>
                        <Button size="sm" onClick={() => actionMutation.mutate({ path: `/applications/${a.id}/approve` })}>
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => actionMutation.mutate({ path: `/applications/${a.id}/reject`, body: { reason: 'Owner decision' } })}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {a.status === 'APPROVED' && !a.lease && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          actionMutation.mutate({
                            path: '/leases',
                            body: {
                              unitId: a.unitId,
                              applicationId: a.id,
                              startDate: a.desiredMoveIn.slice(0, 10),
                              endDate: '2027-12-31',
                              monthlyRent: Number(a.listing?.monthlyRent ?? 2000),
                              securityDeposit: Number(a.listing?.monthlyRent ?? 2000),
                            },
                          })
                        }
                      >
                        <FileSignature className="h-3.5 w-3.5" /> Prepare Draft Lease
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {tab === 'leases' && (
          <Card>
            <CardHeader title="Leases & Contract Lifecycle" subtitle="Draft → Approval → Sandbox E-Sign → Active → Renew/Terminate" />
            <div className="divide-y divide-slate-100">
              {(leases?.items ?? []).map((l) => (
                <div key={l.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{l.leaseNumber}</span>
                      <StatusBadge status={l.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {l.property?.name} Unit {l.unit?.unitNumber} • Tenant: {l.primaryTenant?.firstName}{' '}
                      {l.primaryTenant?.lastName} • ${Number(l.monthlyRent).toLocaleString()}/mo
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {l.status === 'DRAFT' && (
                      <Button size="sm" variant="outline" onClick={() => actionMutation.mutate({ path: `/leases/${l.id}/submit-approval` })}>
                        Submit Approval
                      </Button>
                    )}
                    {(l.status === 'DRAFT' || l.status === 'PENDING_APPROVAL') && (
                      <Button size="sm" variant="secondary" onClick={() => actionMutation.mutate({ path: `/leases/${l.id}/send-signature` })}>
                        Send E-Sign
                      </Button>
                    )}
                    {l.status === 'PENDING_SIGNATURE' && (
                      <Button size="sm" onClick={() => actionMutation.mutate({ path: `/leases/${l.id}/activate` })}>
                        Activate Lease
                      </Button>
                    )}
                    {l.status === 'ACTIVE' && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRenewLeaseTarget(l);
                            setRenewForm({
                              newStartDate: '2027-09-01',
                              newEndDate: '2028-08-31',
                              newMonthlyRent: String(Number(l.monthlyRent) + 100),
                              notes: 'Annual renewal',
                            });
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Renew
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            actionMutation.mutate({
                              path: `/leases/${l.id}/terminate`,
                              body: { reason: 'Mutually agreed termination' },
                            })
                          }
                        >
                          Terminate
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {tab === 'rent' && (
          <div className="space-y-6">
            <Card>
              <CardHeader title="Rent Schedules & Collection" />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Lease</th>
                      <th className="px-5 py-3">Due Date</th>
                      <th className="px-5 py-3">Due</th>
                      <th className="px-5 py-3">Paid</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(schedules?.items ?? []).map((s) => (
                      <tr key={s.id}>
                        <td className="px-5 py-3 font-medium">{s.lease?.leaseNumber}</td>
                        <td className="px-5 py-3 text-slate-600">{new Date(s.dueDate).toLocaleDateString()}</td>
                        <td className="px-5 py-3">${Number(s.amountDue).toLocaleString()}</td>
                        <td className="px-5 py-3">${Number(s.amountPaid).toLocaleString()}</td>
                        <td className="px-5 py-3"><StatusBadge status={s.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <CardHeader title="Security Deposits" subtitle="Settle refunds or deductions at move-out" />
              <div className="divide-y divide-slate-100">
                {(deposits ?? []).map((d) => {
                  const remaining = Number(d.amountHeld) - Number(d.amountRefunded) - Number(d.amountDeducted);
                  return (
                    <div key={d.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium">{d.lease?.leaseNumber} — {d.tenant?.firstName} {d.tenant?.lastName}</div>
                        <div className="text-xs text-slate-500">
                          Held: ${Number(d.amountHeld).toLocaleString()} • Refunded: ${Number(d.amountRefunded).toLocaleString()} • Deducted: ${Number(d.amountDeducted).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={d.status} />
                        {remaining > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRefundDepositTarget(d);
                              setRefundForm({
                                refundAmount: String(remaining),
                                deductionAmount: '0',
                                reason: 'Move-out deposit settlement',
                              });
                            }}
                          >
                            Settle / Refund
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        )}

        {tab === 'maintenance' && (
          <Card>
            <CardHeader title="Maintenance Requests" />
            <div className="divide-y divide-slate-100">
              {(maintenance?.items ?? []).map((m) => (
                <div key={m.id} className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{m.title}</span>
                      <StatusBadge status={m.priority} />
                      <StatusBadge status={m.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {m.property?.name} Unit {m.unit?.unitNumber} • Category: {m.category}
                    </p>
                  </div>
                  {m.status !== 'COMPLETED' && m.status !== 'CANCELLED' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => actionMutation.mutate({ path: `/maintenance/${m.id}/complete`, body: { actualCost: Number(m.estimatedCost ?? 150) } })}
                    >
                      Mark Completed
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {tab === 'documents' && (
          <Card>
            <CardHeader
              title="Property & Lease Documents"
              subtitle="Access-controlled document vault"
              action={
                <Button size="sm" onClick={() => setShowDocModal(true)}>
                  <FileText className="h-3.5 w-3.5" /> Upload Document
                </Button>
              }
            />
            <div className="divide-y divide-slate-100">
              {(documents ?? []).map((d) => (
                <div key={d.id} className="px-5 py-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-900">{d.title}</div>
                    <div className="text-xs text-slate-500">{d.category} • {d.isPrivate ? 'Private ACL' : 'Shared'}</div>
                  </div>
                  <StatusBadge status={d.category} />
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Register Property Modal */}
      <Modal open={showPropModal} onClose={() => setShowPropModal(false)} title="Register New Property">
        <div className="space-y-3">
          <Input label="Property Name" value={propForm.name} onChange={(e) => setPropForm((f) => ({ ...f, name: e.target.value }))} />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Property Type</label>
            <select
              value={propForm.propertyType}
              onChange={(e) => setPropForm((f) => ({ ...f, propertyType: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="APARTMENT">Apartment</option>
              <option value="TOWNHOUSE">Townhouse</option>
              <option value="CONDO">Condo</option>
              <option value="HOUSE">House</option>
            </select>
          </div>
          <Input label="Address" value={propForm.addressLine1} onChange={(e) => setPropForm((f) => ({ ...f, addressLine1: e.target.value }))} />
          <div className="grid grid-cols-3 gap-2">
            <Input label="City" value={propForm.city} onChange={(e) => setPropForm((f) => ({ ...f, city: e.target.value }))} />
            <Input label="State" value={propForm.state} onChange={(e) => setPropForm((f) => ({ ...f, state: e.target.value }))} />
            <Input label="Postal Code" value={propForm.postalCode} onChange={(e) => setPropForm((f) => ({ ...f, postalCode: e.target.value }))} />
          </div>
          <Input label="Estimated Value ($)" type="number" value={propForm.estimatedValue} onChange={(e) => setPropForm((f) => ({ ...f, estimatedValue: e.target.value }))} />
          <Button className="w-full" onClick={() => createPropertyMutation.mutate()} disabled={createPropertyMutation.isPending}>
            Save Property
          </Button>
        </div>
      </Modal>

      {/* Add Unit Modal */}
      <Modal open={Boolean(unitPropertyId)} onClose={() => setUnitPropertyId(null)} title="Add Rentable Unit">
        <div className="space-y-3">
          <Input label="Unit Number" value={unitForm.unitNumber} onChange={(e) => setUnitForm((f) => ({ ...f, unitNumber: e.target.value }))} placeholder="B-202" />
          <div className="grid grid-cols-3 gap-2">
            <Input label="Floor" type="number" value={unitForm.floor} onChange={(e) => setUnitForm((f) => ({ ...f, floor: e.target.value }))} />
            <Input label="Bedrooms" type="number" value={unitForm.bedrooms} onChange={(e) => setUnitForm((f) => ({ ...f, bedrooms: e.target.value }))} />
            <Input label="Bathrooms" type="number" step="0.5" value={unitForm.bathrooms} onChange={(e) => setUnitForm((f) => ({ ...f, bathrooms: e.target.value }))} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Input label="Area (sqft)" type="number" value={unitForm.areaSqft} onChange={(e) => setUnitForm((f) => ({ ...f, areaSqft: e.target.value }))} />
            <Input label="Base Rent ($)" type="number" value={unitForm.baseRent} onChange={(e) => setUnitForm((f) => ({ ...f, baseRent: e.target.value }))} />
            <Input label="Deposit ($)" type="number" value={unitForm.securityDepositAmount} onChange={(e) => setUnitForm((f) => ({ ...f, securityDepositAmount: e.target.value }))} />
          </div>
          <Button className="w-full" onClick={() => createUnitMutation.mutate()} disabled={createUnitMutation.isPending}>
            Save Unit
          </Button>
        </div>
      </Modal>

      {/* Create Listing Modal */}
      <Modal open={showListingModal} onClose={() => setShowListingModal(false)} title="Create Draft Listing">
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
            <select
              value={listingForm.unitId}
              onChange={(e) => setListingForm((f) => ({ ...f, unitId: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select a unit...</option>
              {allUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.propertyName} — Unit {u.unitNumber} ({u.status})
                </option>
              ))}
            </select>
          </div>
          <Input label="Listing Title" value={listingForm.title} onChange={(e) => setListingForm((f) => ({ ...f, title: e.target.value }))} />
          <Input label="Description" value={listingForm.description} onChange={(e) => setListingForm((f) => ({ ...f, description: e.target.value }))} />
          <div className="grid grid-cols-3 gap-2">
            <Input label="Monthly Rent" type="number" value={listingForm.monthlyRent} onChange={(e) => setListingForm((f) => ({ ...f, monthlyRent: e.target.value }))} />
            <Input label="Deposit" type="number" value={listingForm.securityDeposit} onChange={(e) => setListingForm((f) => ({ ...f, securityDeposit: e.target.value }))} />
            <Input label="Available From" type="date" value={listingForm.availableFrom} onChange={(e) => setListingForm((f) => ({ ...f, availableFrom: e.target.value }))} />
          </div>
          <Button className="w-full" disabled={!listingForm.unitId || createListingMutation.isPending} onClick={() => createListingMutation.mutate()}>
            Create Listing
          </Button>
        </div>
      </Modal>

      {/* Renew Lease Modal */}
      <Modal open={Boolean(renewLeaseTarget)} onClose={() => setRenewLeaseTarget(null)} title={`Renew Lease ${renewLeaseTarget?.leaseNumber ?? ''}`}>
        <div className="space-y-3">
          <Input label="New Start Date" type="date" value={renewForm.newStartDate} onChange={(e) => setRenewForm((f) => ({ ...f, newStartDate: e.target.value }))} />
          <Input label="New End Date" type="date" value={renewForm.newEndDate} onChange={(e) => setRenewForm((f) => ({ ...f, newEndDate: e.target.value }))} />
          <Input label="New Monthly Rent ($)" type="number" value={renewForm.newMonthlyRent} onChange={(e) => setRenewForm((f) => ({ ...f, newMonthlyRent: e.target.value }))} />
          <Input label="Notes" value={renewForm.notes} onChange={(e) => setRenewForm((f) => ({ ...f, notes: e.target.value }))} />
          <Button
            className="w-full"
            onClick={() =>
              actionMutation.mutate({
                path: `/leases/${renewLeaseTarget!.id}/renew`,
                body: { ...renewForm, newMonthlyRent: Number(renewForm.newMonthlyRent) },
              })
            }
          >
            Create Renewal Lease
          </Button>
        </div>
      </Modal>

      {/* Refund Deposit Modal */}
      <Modal open={Boolean(refundDepositTarget)} onClose={() => setRefundDepositTarget(null)} title="Settle Security Deposit">
        <div className="space-y-3">
          <Input label="Refund Amount ($)" type="number" value={refundForm.refundAmount} onChange={(e) => setRefundForm((f) => ({ ...f, refundAmount: e.target.value }))} />
          <Input label="Deduction Amount ($)" type="number" value={refundForm.deductionAmount} onChange={(e) => setRefundForm((f) => ({ ...f, deductionAmount: e.target.value }))} />
          <Input label="Settlement Reason" value={refundForm.reason} onChange={(e) => setRefundForm((f) => ({ ...f, reason: e.target.value }))} />
          <Button
            className="w-full"
            onClick={() =>
              actionMutation.mutate({
                path: `/deposits/${refundDepositTarget!.id}/refund`,
                body: {
                  refundAmount: Number(refundForm.refundAmount),
                  deductionAmount: Number(refundForm.deductionAmount),
                  reason: refundForm.reason,
                },
              })
            }
          >
            Process Settlement
          </Button>
        </div>
      </Modal>

      {/* Upload Document Modal */}
      <Modal open={showDocModal} onClose={() => setShowDocModal(false)} title="Upload Vault Document">
        <div className="space-y-3">
          <Input label="Document Title" value={docForm.title} onChange={(e) => setDocForm((f) => ({ ...f, title: e.target.value }))} placeholder="Property Insurance Certificate.pdf" />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={docForm.category}
              onChange={(e) => setDocForm((f) => ({ ...f, category: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="PROPERTY_DEED">Property Deed</option>
              <option value="LEASE_CONTRACT">Lease Contract</option>
              <option value="INSPECTION_REPORT">Inspection Report</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <Button className="w-full" onClick={() => uploadDocMutation.mutate()} disabled={uploadDocMutation.isPending}>
            Save Document
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
}
