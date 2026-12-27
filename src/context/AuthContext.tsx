import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

export type UserRole = 'owner' | 'manager' | 'cashier' | 'washer';

export interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  mustChangePassword?: boolean;
}

export interface TenantInfo {
  id: number;
  slug: string;
  name: string;
  plan: 'starter' | 'pro' | 'enterprise';
  status: 'trial' | 'active' | 'suspended';
  currency: string;
  taxRate: number;
}

export interface RegisterTenantInput {
  businessName: string;
  slug: string;
  ownerName: string;
  email: string;
  password: string;
  phone: string;
  currency: 'USD' | 'IDR' | 'EUR' | 'SGD';
}

interface AuthContextValue {
  user: AdminUser | null;
  tenant: TenantInfo | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  registerTenant: (input: RegisterTenantInput) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as { user: AdminUser | null; tenant: TenantInfo | null };
        setUser(data.user);
        setTenant(data.tenant);
      } else {
        setUser(null);
        setTenant(null);
      }
    } catch {
      setUser(null);
      setTenant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const signIn = async (email: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      user?: AdminUser;
      tenant?: TenantInfo;
      error?: string;
    };
    if (!res.ok || !data.user || !data.tenant) {
      throw new Error(data.error || 'Invalid email or password');
    }
    setUser(data.user);
    setTenant(data.tenant);
  };

  const registerTenant = async (input: RegisterTenantInput) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      user?: AdminUser;
      tenant?: TenantInfo;
      error?: string;
    };
    if (!res.ok || !data.user || !data.tenant) {
      throw new Error(data.error || 'Registration failed');
    }
    setUser(data.user);
    setTenant(data.tenant);
  };

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setUser(null);
    setTenant(null);
  };

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, tenant, loading, signIn, registerTenant, signOut, refreshSession, hasRole }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

export function RequireAuth({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/admin/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return (
      <div className="bg-white rounded-lg shadow p-8 max-w-lg mx-auto mt-10 text-center">
        <h2 className="text-xl font-bold text-gray-900 mb-2">Access Restricted</h2>
        <p className="text-gray-600">
          Your role (<span className="font-semibold uppercase">{user.role}</span>) does not have
          permission to access this module.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
