'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Building2, ShieldCheck, Users } from 'lucide-react';
import { api } from '@/services/api';
import { useAuth, useToast } from '@/providers/AppProviders';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, EmptyState, Modal, Skeleton, StatCard, StatusBadge } from '@/components/ui';
import type { DashboardAnalytics, Lease, Listing, PaginatedResult, RoleName, User } from '@/types';

interface AuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor?: { email: string; firstName: string; lastName: string } | null;
}

const ALL_ROLES: RoleName[] = [
  'PROPERTY_OWNER',
  'BROKER',
  'PROSPECTIVE_TENANT',
  'ACTIVE_TENANT',
  'FACILITY_MANAGER',
  'ADMIN',
];

export default function AdminPortalPage() {
  const { user, isLoading } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<RoleName[]>([]);

  const { data: analytics } = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => api.get<DashboardAnalytics>('/analytics/dashboard'),
    enabled: Boolean(user),
  });

  const { data: users } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get<PaginatedResult<User>>('/users'),
    enabled: Boolean(user),
  });

  const { data: listings } = useQuery({
    queryKey: ['admin-listings'],
    queryFn: () => api.get<PaginatedResult<Listing>>('/listings?manage=true'),
    enabled: Boolean(user),
  });

  const { data: leases } = useQuery({
    queryKey: ['admin-leases'],
    queryFn: () => api.get<PaginatedResult<Lease>>('/leases'),
    enabled: Boolean(user),
  });

  const { data: audits } = useQuery({
    queryKey: ['admin-audits'],
    queryFn: () => api.get<PaginatedResult<AuditEntry>>('/audit/logs'),
    enabled: Boolean(user),
  });

  const toggleUserStatus = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch(`/users/${id}/status`, { isActive }),
    onSuccess: () => {
      notify('User status updated', 'success');
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const updateRolesMutation = useMutation({
    mutationFn: () => api.patch(`/users/${editingUser!.id}/roles`, { roles: selectedRoles }),
    onSuccess: () => {
      notify('User roles updated', 'success');
      setEditingUser(null);
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  const moderateListing = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'publish' | 'unpublish' }) =>
      api.post(`/listings/${id}/${action}`),
    onSuccess: () => {
      notify('Listing moderation applied', 'success');
      qc.invalidateQueries({ queryKey: ['admin-listings'] });
    },
    onError: (e: Error) => notify(e.message, 'error'),
  });

  if (isLoading) return <AppShell title="Admin Console"><Skeleton className="h-96 w-full" /></AppShell>;
  if (!user || !user.roles.includes('ADMIN')) {
    return <AppShell title="Admin Console"><EmptyState title="Admin access required" description="Sign in with an ADMIN account." /></AppShell>;
  }

  return (
    <AppShell title="Platform Admin Console">
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Registered Users" value={users?.meta.total ?? 0} icon={<Users className="h-5 w-5" />} />
          <StatCard label="Total Properties" value={analytics?.propertiesCount ?? 0} icon={<Building2 className="h-5 w-5" />} />
          <StatCard label="Active Leases" value={analytics?.activeLeasesCount ?? 0} icon={<ShieldCheck className="h-5 w-5" />} />
          <StatCard label="Audit Events" value={audits?.meta.total ?? 0} icon={<Activity className="h-5 w-5" />} />
        </div>

        <Card>
          <CardHeader title="User & Role Governance" subtitle="Manage platform accounts, roles, and active status" />
          <div className="divide-y divide-slate-100">
            {(users?.items ?? []).map((u) => (
              <div key={u.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-sm text-slate-900">
                    {u.firstName} {u.lastName} ({u.email})
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {u.roles.map((r) => (
                      <StatusBadge key={r} status={r} />
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingUser(u);
                      setSelectedRoles(u.roles);
                    }}
                  >
                    Edit Roles
                  </Button>
                  <Button
                    size="sm"
                    variant={u.isActive ? 'outline' : 'primary'}
                    onClick={() => toggleUserStatus.mutate({ id: u.id, isActive: !u.isActive })}
                  >
                    {u.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Listing Moderation" subtitle="Review and publish/unpublish marketplace listings" />
            <div className="divide-y divide-slate-100">
              {(listings?.items ?? []).map((l) => (
                <div key={l.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{l.title}</div>
                    <div className="text-xs text-slate-500">${Number(l.monthlyRent).toLocaleString()}/mo</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={l.status} />
                    {l.status === 'PUBLISHED' ? (
                      <Button size="sm" variant="outline" onClick={() => moderateListing.mutate({ id: l.id, action: 'unpublish' })}>
                        Unpublish
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => moderateListing.mutate({ id: l.id, action: 'publish' })}>
                        Publish
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Platform Lease Monitoring" subtitle="Active and pending contracts" />
            <div className="divide-y divide-slate-100">
              {(leases?.items ?? []).map((l) => (
                <div key={l.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{l.leaseNumber} — {l.property?.name}</div>
                    <div className="text-xs text-slate-500">
                      Unit {l.unit?.unitNumber} • ${Number(l.monthlyRent).toLocaleString()}/mo
                    </div>
                  </div>
                  <StatusBadge status={l.status} />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Security & Lifecycle Audit Log" subtitle="Immutable operational trail across all services" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-5 py-3">Actor</th>
                  <th className="px-5 py-3">Action</th>
                  <th className="px-5 py-3">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(audits?.items ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 text-slate-500">{new Date(a.createdAt).toLocaleString()}</td>
                    <td className="px-5 py-3">{a.actor?.email ?? 'System'}</td>
                    <td className="px-5 py-3 font-medium text-slate-900">{a.action}</td>
                    <td className="px-5 py-3 text-slate-600">{a.entityType} ({a.entityId.slice(0, 8)}…)</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Modal open={Boolean(editingUser)} onClose={() => setEditingUser(null)} title={`Assign Roles — ${editingUser?.email ?? ''}`}>
        <div className="space-y-3">
          <div className="space-y-2">
            {ALL_ROLES.map((role) => {
              const checked = selectedRoles.includes(role);
              return (
                <label key={role} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedRoles((prev) => [...prev, role]);
                      else setSelectedRoles((prev) => prev.filter((r) => r !== role));
                    }}
                  />
                  {role}
                </label>
              );
            })}
          </div>
          <Button
            className="w-full"
            disabled={selectedRoles.length === 0 || updateRolesMutation.isPending}
            onClick={() => updateRolesMutation.mutate()}
          >
            Save Roles
          </Button>
        </div>
      </Modal>
    </AppShell>
  );
}
