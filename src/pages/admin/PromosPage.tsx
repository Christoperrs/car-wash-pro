import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Tag, Trash2 } from 'lucide-react';

interface PromoItem {
  id: number;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minSpend: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  active: boolean;
}

export function PromosPage() {
  const [promos, setPromos] = useState<PromoItem[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    code: '',
    description: '',
    discountType: 'percent' as 'percent' | 'fixed',
    discountValue: '10',
    minSpend: '0',
    maxUses: '',
    expiresAt: '',
  });

  const loadPromos = useCallback(async () => {
    const res = await fetch('/api/promos', { credentials: 'include' });
    if (res.ok) {
      const d = (await res.json()) as { promos: PromoItem[] };
      setPromos(d.promos);
    }
  }, []);

  useEffect(() => {
    void loadPromos();
  }, [loadPromos]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/promos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        code: form.code.toUpperCase(),
        description: form.description,
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minSpend: Number(form.minSpend || 0),
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        expiresAt: form.expiresAt || null,
      }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || 'Failed to create promo');
      return;
    }
    setShowAdd(false);
    setForm({ code: '', description: '', discountType: 'percent', discountValue: '10', minSpend: '0', maxUses: '', expiresAt: '' });
    await loadPromos();
  };

  const toggleActive = async (p: PromoItem) => {
    const res = await fetch(`/api/promos/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ active: !p.active }),
    });
    if (res.ok) await loadPromos();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/promos/${id}`, { method: 'DELETE', credentials: 'include' });
    if (res.ok) await loadPromos();
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <Tag className="h-6 w-6 mr-2 text-blue-600" />
          Promo Vouchers
        </h1>
        <button
          onClick={() => setShowAdd(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center"
        >
          <Plus className="h-4 w-4 mr-1" /> Add Promo
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {promos.map((p) => (
          <div key={p.id} className="bg-white rounded-lg shadow p-5 space-y-3">
            <div className="flex justify-between items-start">
              <div>
                <p className="font-mono font-bold text-lg text-blue-600">{p.code}</p>
                <p className="text-xs text-gray-500">{p.description || 'Discount voucher'}</p>
              </div>
              <button onClick={() => void handleDelete(p.id)} className="text-gray-400 hover:text-red-600">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="text-sm space-y-1">
              <p>
                Value:{' '}
                <strong>
                  {p.discountType === 'percent' ? `${p.discountValue}%` : `$${p.discountValue.toFixed(2)}`}
                </strong>
              </p>
              <p>Min Spend: ${p.minSpend.toFixed(2)}</p>
              <p>
                Used: {p.usedCount} / {p.maxUses ?? '∞'}
              </p>
              <p>Expires: {p.expiresAt || 'Never'}</p>
            </div>
            <label className="flex items-center space-x-2 pt-2 border-t text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={p.active}
                onChange={() => void toggleActive(p)}
                className="rounded text-blue-600"
              />
              <span>{p.active ? 'Active' : 'Disabled'}</span>
            </label>
          </div>
        ))}
      </div>

      {showAdd && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleCreate} className="bg-white rounded-lg p-6 w-full max-w-md space-y-3">
            <h2 className="text-xl font-bold">Create Promo Voucher</h2>
            <input
              type="text"
              required
              placeholder="Code (e.g. WEEKEND15)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              className="w-full border rounded p-2 uppercase font-mono"
            />
            <input
              type="text"
              placeholder="Description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full border rounded p-2"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.discountType}
                onChange={(e) => setForm({ ...form, discountType: e.target.value as 'percent' | 'fixed' })}
                className="border rounded p-2"
              >
                <option value="percent">Percent (%)</option>
                <option value="fixed">Fixed ($)</option>
              </select>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Value"
                value={form.discountValue}
                onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Min Spend"
                value={form.minSpend}
                onChange={(e) => setForm({ ...form, minSpend: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="number"
                min="1"
                placeholder="Max Uses"
                value={form.maxUses}
                onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 bg-gray-200 rounded">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
