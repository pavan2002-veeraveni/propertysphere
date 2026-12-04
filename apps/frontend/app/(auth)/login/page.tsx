'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2 } from 'lucide-react';
import { useAuth, useToast } from '@/providers/AppProviders';
import { Button, Card, Input } from '@/components/ui';
import type { RoleName } from '@/types';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginForm = z.infer<typeof loginSchema>;

function routeForRole(roles: RoleName[]): string {
  if (roles.includes('ADMIN')) return '/admin';
  if (roles.includes('PROPERTY_OWNER')) return '/owner';
  if (roles.includes('BROKER')) return '/broker';
  if (roles.includes('FACILITY_MANAGER')) return '/facility';
  return '/tenant';
}

const DEMO_ACCOUNTS = [
  { label: 'Owner', email: 'owner@propertysphere.local' },
  { label: 'Broker', email: 'broker@propertysphere.local' },
  { label: 'Active Tenant', email: 'tenant@propertysphere.local' },
  { label: 'Prospect', email: 'prospect@propertysphere.local' },
  { label: 'Facility Mgr', email: 'facility@propertysphere.local' },
  { label: 'Admin', email: 'admin@propertysphere.local' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const { notify } = useToast();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values: LoginForm) => {
    try {
      const user = await login(values.email, values.password);
      notify(`Welcome back, ${user.firstName}`, 'success');
      router.push(routeForRole(user.roles));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Login failed', 'error');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <Card className="w-full max-w-md p-6 space-y-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sign in to PropertySphere</h1>
            <p className="text-xs text-slate-500">Access your role-based property portal</p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <Input label="Email" type="email" placeholder="you@propertysphere.local" {...register('email')} error={errors.email?.message} />
          <Input label="Password" type="password" placeholder="••••••••" {...register('password')} error={errors.password?.message} />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>

        <div className="border-t border-slate-200 pt-4">
          <p className="text-xs font-medium text-slate-600 mb-2">Synthetic Seed Demo Accounts (Password: PropertySphere@2026!)</p>
          <div className="grid grid-cols-3 gap-1.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setValue('email', acc.email);
                  setValue('password', 'PropertySphere@2026!');
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-600">
          <Link href="/forgot-password" className="text-blue-600 hover:underline">
            Forgot password?
          </Link>
          <span>
            New to PropertySphere?{' '}
            <Link href="/register" className="font-semibold text-blue-600 hover:underline">
              Create an account
            </Link>
          </span>
        </div>
      </Card>
    </div>
  );
}
