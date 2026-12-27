import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Check, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function RegisterTenantPage() {
  const navigate = useNavigate();
  const { registerTenant } = useAuth();
  const [form, setForm] = useState({
    businessName: '',
    slug: '',
    ownerName: '',
    email: '',
    phone: '',
    password: '',
    currency: 'USD' as 'USD' | 'IDR' | 'EUR' | 'SGD',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const checks = {
    length: form.password.length >= 10,
    upper: /[A-Z]/.test(form.password),
    lower: /[a-z]/.test(form.password),
    digit: /\d/.test(form.password),
  };
  const passwordValid = checks.length && checks.upper && checks.lower && checks.digit;

  const handleBusinessName = (value: string) => {
    const autoSlug = value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40);
    setForm((prev) => ({
      ...prev,
      businessName: value,
      slug: prev.slug ? prev.slug : autoSlug,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordValid) {
      setError('Please meet all password strength requirements.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await registerTenant(form);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setSubmitting(false);
    }
  };

  const CheckItem = ({ ok, label }: { ok: boolean; label: string }) => (
    <div className={`flex items-center text-xs ${ok ? 'text-green-600' : 'text-gray-500'}`}>
      {ok ? <Check className="h-3.5 w-3.5 mr-1" /> : <X className="h-3.5 w-3.5 mr-1" />}
      <span>{label}</span>
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center py-12 px-4">
      <div className="max-w-lg w-full bg-white rounded-xl shadow-lg p-8 space-y-6">
        <div className="text-center">
          <div className="mx-auto h-12 w-12 flex items-center justify-center rounded-full bg-blue-100">
            <Building2 className="h-6 w-6 text-blue-600" />
          </div>
          <h1 className="mt-4 text-3xl font-extrabold text-gray-900">Launch Your Car Wash SaaS</h1>
          <p className="mt-2 text-sm text-gray-600">
            14-day free Pro trial with multi-branch, POS, inventory, P&amp;L &amp; online booking
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Business Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Kilat Auto Spa"
              value={form.businessName}
              onChange={(e) => handleBusinessName(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Workspace Slug</label>
              <input
                type="text"
                required
                placeholder="kilat-auto-spa"
                value={form.slug}
                onChange={(e) =>
                  setForm({
                    ...form,
                    slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                  })
                }
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm({ ...form, currency: e.target.value as 'USD' | 'IDR' | 'EUR' | 'SGD' })
                }
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
              >
                <option value="USD">USD ($)</option>
                <option value="IDR">IDR (Rp)</option>
                <option value="SGD">SGD (S$)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Owner Name</label>
              <input
                type="text"
                required
                value={form.ownerName}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Work Email</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-1 mt-2">
              <CheckItem ok={checks.length} label="Min 10 characters" />
              <CheckItem ok={checks.upper} label="Uppercase letter" />
              <CheckItem ok={checks.lower} label="Lowercase letter" />
              <CheckItem ok={checks.digit} label="At least 1 digit" />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !passwordValid}
            className="w-full bg-blue-600 text-white py-2.5 rounded-md font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Provisioning workspace...' : 'Create Workspace'}
          </button>
        </form>

        <div className="text-center text-sm text-gray-600 pt-3 border-t">
          Already have a workspace?{' '}
          <Link to="/admin/login" className="text-blue-600 font-semibold hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
