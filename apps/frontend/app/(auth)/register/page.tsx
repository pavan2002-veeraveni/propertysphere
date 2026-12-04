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

const registerSchema = z.object({
  firstName: z.string().min(1, 'First name is required'),
  lastName: z.string().min(1, 'Last name is required'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional(),
  password: z.string().min(8, 'Minimum 8 characters required'),
  role: z.enum(['PROSPECTIVE_TENANT', 'PROPERTY_OWNER', 'BROKER']),
});

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const { register: registerUser } = useAuth();
  const { notify } = useToast();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: 'PROSPECTIVE_TENANT' },
  });

  const onSubmit = async (values: RegisterForm) => {
    try {
      const user = await registerUser(values);
      notify('Account created successfully!', 'success');
      if (user.roles.includes('PROPERTY_OWNER')) router.push('/owner');
      else if (user.roles.includes('BROKER')) router.push('/broker');
      else router.push('/tenant');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Registration failed', 'error');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <Card className="w-full max-w-md p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Create PropertySphere Account</h1>
            <p className="text-xs text-slate-500">Start searching or managing properties</p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input label="First Name" {...register('firstName')} error={errors.firstName?.message} />
            <Input label="Last Name" {...register('lastName')} error={errors.lastName?.message} />
          </div>
          <Input label="Email" type="email" {...register('email')} error={errors.email?.message} />
          <Input label="Phone (optional)" {...register('phone')} />
          <Input label="Password" type="password" {...register('password')} error={errors.password?.message} />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Type</label>
            <select {...register('role')} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="PROSPECTIVE_TENANT">Tenant / Renter</option>
              <option value="PROPERTY_OWNER">Property Owner</option>
              <option value="BROKER">Licensed Broker</option>
            </select>
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Creating account...' : 'Register'}
          </Button>
        </form>

        <p className="text-center text-xs text-slate-600">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-blue-600 hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
