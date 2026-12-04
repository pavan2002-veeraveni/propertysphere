'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api, clearStoredTokens, getStoredTokens, setStoredTokens } from '@/services/api';
import type { RoleName, User } from '@/types';

interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'info';
}

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    role?: 'PROSPECTIVE_TENANT' | 'PROPERTY_OWNER' | 'BROKER';
  }) => Promise<User>;
  logout: () => Promise<void>;
  hasRole: (...roles: RoleName[]) => boolean;
  refreshUser: () => Promise<void>;
}

interface ToastContextValue {
  notify: (title: string, variant?: 'success' | 'error' | 'info', description?: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const ToastContext = createContext<ToastContextValue | null>(null);

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1 },
        },
      }),
  );

  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (title: string, variant: 'success' | 'error' | 'info' = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, title, description, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const refreshUser = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const me = await api.get<User>('/auth/me');
      setUser(me);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{ user: User; accessToken: string; refreshToken: string }>('/auth/login', {
      email,
      password,
    });
    setStoredTokens(res.accessToken, res.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const register = async (input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    role?: 'PROSPECTIVE_TENANT' | 'PROPERTY_OWNER' | 'BROKER';
  }) => {
    const res = await api.post<{ user: User; accessToken: string; refreshToken: string }>('/auth/register', input);
    setStoredTokens(res.accessToken, res.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    const { refreshToken } = getStoredTokens();
    try {
      await api.post('/auth/logout', { refreshToken });
    } catch {
      // ignore network error on logout
    }
    clearStoredTokens();
    setUser(null);
    queryClient.clear();
  };

  const hasRole = useCallback(
    (...roles: RoleName[]) => {
      if (!user) return false;
      if (user.roles.includes('ADMIN')) return true;
      return user.roles.some((r) => roles.includes(r));
    },
    [user],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ToastContext.Provider value={{ notify }}>
        <AuthContext.Provider value={{ user, isLoading, login, register, logout, hasRole, refreshUser }}>
          {children}
          <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
            {toasts.map((t) => (
              <div
                key={t.id}
                role="status"
                className={`rounded-lg border px-4 py-3 shadow-lg text-sm transition-all ${
                  t.variant === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : t.variant === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-white border-slate-200 text-slate-900'
                }`}
              >
                <div className="font-semibold">{t.title}</div>
                {t.description && <div className="text-xs opacity-80 mt-0.5">{t.description}</div>}
              </div>
            ))}
          </div>
        </AuthContext.Provider>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AppProviders');
  return ctx;
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside AppProviders');
  return ctx;
}
