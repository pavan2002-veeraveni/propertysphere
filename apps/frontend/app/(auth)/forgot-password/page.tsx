'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2 } from 'lucide-react';
import { api } from '@/services/api';
import { useToast } from '@/providers/AppProviders';
import { Button, Card, Input } from '@/components/ui';

export default function ForgotPasswordPage() {
  const { notify } = useToast();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sandboxToken, setSandboxToken] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.post<{ message: string; sandboxResetToken?: string }>('/auth/forgot-password', { email });
      notify(res.message, 'success');
      if (res.sandboxResetToken) {
        setSandboxToken(res.sandboxResetToken);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Request failed', 'error');
    } finally {
      setLoading(false);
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
            <h1 className="text-xl font-bold text-slate-900">Forgot Password</h1>
            <p className="text-xs text-slate-500">Request a password reset token</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Account Email"
            type="email"
            required
            placeholder="you@propertysphere.local"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Sending...' : 'Request Reset Token'}
          </Button>
        </form>

        {sandboxToken && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
            <div className="font-semibold">Development Sandbox Reset Token:</div>
            <code className="block break-all bg-white p-1.5 rounded border border-amber-200">{sandboxToken}</code>
            <Link href={`/reset-password?token=${encodeURIComponent(sandboxToken)}`} className="text-blue-700 font-semibold hover:underline">
              Proceed to Reset Password →
            </Link>
          </div>
        )}

        <p className="text-center text-xs text-slate-600">
          Remembered your password?{' '}
          <Link href="/login" className="font-semibold text-blue-600 hover:underline">
            Back to Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
