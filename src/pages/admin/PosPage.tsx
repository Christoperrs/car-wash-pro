import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Receipt, Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface ServiceItem {
  id: number;
  slug: string;
  category: 'package' | 'addon';
  name: string;
  price: number;
}

interface BranchItem {
  id: number;
  name: string;
}

interface StaffItem {
  id: number;
  name: string;
  active: boolean;
}

interface PosReceipt {
  bookingCode: string;
  invoiceNumber: string;
  customerName: string;
  plateNumber: string;
  service: string;
  addons: Array<{ name: string; price: number }>;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  price: number;
  paymentMethod: string;
  date: string;
  time: string;
  branchName: string;
  staffName: string;
}

export function PosPage() {
  const { tenant } = useAuth();
  const [packages, setPackages] = useState<ServiceItem[]>([]);
  const [addons, setAddons] = useState<ServiceItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<number[]>([]);
  const [promoCode, setPromoCode] = useState('');
  const [receipt, setReceipt] = useState<PosReceipt | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    plateNumber: '',
    brandModel: '',
    vehicleType: 'sedan',
    branchId: '',
    staffId: '',
    paymentMethod: 'cash' as 'cash' | 'qris' | 'transfer' | 'card',
    markPaid: true,
    notes: '',
  });

  useEffect(() => {
    fetch('/api/services?all=true', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { services?: ServiceItem[] } | null) => {
        if (d?.services) {
          const pkgs = d.services.filter((s) => s.category !== 'addon');
          setPackages(pkgs);
          setAddons(d.services.filter((s) => s.category === 'addon'));
          if (pkgs[0]) setSelectedServiceId(pkgs[0].id);
        }
      })
      .catch(() => {});

    fetch('/api/branches?all=true', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { branches?: BranchItem[] } | null) => {
        if (d?.branches && d.branches.length > 0) {
          setBranches(d.branches);
          setForm((prev) => ({ ...prev, branchId: prev.branchId || String(d.branches![0].id) }));
        }
      })
      .catch(() => {});

    fetch('/api/staff', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { staff?: StaffItem[] } | null) => {
        if (d?.staff) setStaff(d.staff.filter((s) => s.active));
      })
      .catch(() => {});
  }, []);

  const subtotal = useMemo(() => {
    const pkg = packages.find((p) => p.id === selectedServiceId);
    const addonTotal = addons
      .filter((a) => selectedAddonIds.includes(a.id))
      .reduce((acc, a) => acc + a.price, 0);
    return Math.round(((pkg?.price ?? 0) + addonTotal) * 100) / 100;
  }, [packages, addons, selectedServiceId, selectedAddonIds]);

  const taxRate = tenant?.taxRate ?? 0;
  const estTax = Math.round(subtotal * taxRate) / 100;
  const estTotal = Math.round((subtotal + estTax) * 100) / 100;

  const toggleAddon = (id: number) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServiceId) return;
    setError('');
    setSubmitting(true);
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key':
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `pos-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          source: 'walk_in',
          serviceId: selectedServiceId,
          addonIds: selectedAddonIds,
          promoCode: promoCode.trim().toUpperCase(),
          branchId: form.branchId ? Number(form.branchId) : null,
          staffId: form.staffId ? Number(form.staffId) : null,
          date,
          time,
          name: form.name,
          email: form.email || `${form.plateNumber.replace(/\s+/g, '').toLowerCase() || 'walkin'}@walkin.local`,
          phone: form.phone || '000000',
          vehicleType: form.vehicleType,
          plateNumber: form.plateNumber,
          brandModel: form.brandModel,
          notes: form.notes,
          markPaid: form.markPaid,
          paymentMethod: form.paymentMethod,
        }),
      });
      const data = (await res.json()) as { appointment?: PosReceipt; error?: string };
      if (!res.ok || !data.appointment) {
        throw new Error(data.error || 'Checkout failed');
      }
      setReceipt(data.appointment);
      setSelectedAddonIds([]);
      setPromoCode('');
      setForm((prev) => ({ ...prev, name: '', email: '', phone: '', plateNumber: '', brandModel: '', notes: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <Receipt className="h-6 w-6 mr-2 text-blue-600" />
          Walk-In POS Checkout
        </h1>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleCheckout} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-lg shadow p-6 space-y-4">
            <h2 className="text-lg font-semibold">1. Select Package</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {packages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedServiceId(p.id)}
                  className={`border rounded-lg p-4 text-left transition ${
                    selectedServiceId === p.id
                      ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                      : 'hover:border-blue-400'
                  }`}
                >
                  <p className="font-semibold text-gray-900">{p.name}</p>
                  <p className="text-blue-600 font-bold mt-1">${p.price.toFixed(2)}</p>
                </button>
              ))}
            </div>
          </div>

          {addons.length > 0 && (
            <div className="bg-white rounded-lg shadow p-6 space-y-4">
              <h2 className="text-lg font-semibold">2. Add-ons</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {addons.map((a) => {
                  const active = selectedAddonIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => toggleAddon(a.id)}
                      className={`border rounded-lg p-3 flex justify-between items-center text-sm ${
                        active ? 'border-blue-600 bg-blue-50' : 'hover:border-blue-300'
                      }`}
                    >
                      <span className="font-medium">{a.name}</span>
                      <span className="text-blue-600 font-semibold">+${a.price.toFixed(2)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="bg-white rounded-lg shadow p-6 space-y-4">
            <h2 className="text-lg font-semibold">3. Customer &amp; Vehicle</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="text"
                required
                placeholder="Customer Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="border rounded-lg p-2.5 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Plate Number (e.g. B 1234 XYZ)"
                value={form.plateNumber}
                onChange={(e) => setForm({ ...form, plateNumber: e.target.value.toUpperCase() })}
                className="border rounded-lg p-2.5 text-sm uppercase"
              />
              <input
                type="email"
                placeholder="Email (optional for walk-in)"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="border rounded-lg p-2.5 text-sm"
              />
              <input
                type="tel"
                placeholder="Phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="border rounded-lg p-2.5 text-sm"
              />
              <input
                type="text"
                placeholder="Car Brand / Model"
                value={form.brandModel}
                onChange={(e) => setForm({ ...form, brandModel: e.target.value })}
                className="border rounded-lg p-2.5 text-sm"
              />
              <select
                value={form.vehicleType}
                onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
                className="border rounded-lg p-2.5 text-sm"
              >
                <option value="sedan">Sedan</option>
                <option value="suv">SUV</option>
                <option value="truck">Truck</option>
                <option value="van">Van</option>
              </select>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white rounded-lg shadow p-6 space-y-4">
            <h2 className="text-lg font-semibold">Payment Summary</h2>

            <select
              value={form.branchId}
              onChange={(e) => setForm({ ...form, branchId: e.target.value })}
              className="w-full border rounded-lg p-2 text-sm"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Branch: {b.name}
                </option>
              ))}
            </select>

            <select
              value={form.staffId}
              onChange={(e) => setForm({ ...form, staffId: e.target.value })}
              className="w-full border rounded-lg p-2 text-sm"
            >
              <option value="">Assign Washer (optional)</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <div className="relative">
              <Tag className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Promo Code"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                className="pl-9 w-full border rounded-lg p-2 text-sm uppercase"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['cash', 'qris', 'transfer', 'card'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setForm({ ...form, paymentMethod: m })}
                  className={`py-2 rounded-lg text-xs font-semibold uppercase border ${
                    form.paymentMethod === m
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-gray-50 text-gray-700'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <label className="flex items-center space-x-2 text-sm">
              <input
                type="checkbox"
                checked={form.markPaid}
                onChange={(e) => setForm({ ...form, markPaid: e.target.checked })}
                className="rounded text-blue-600"
              />
              <span>Mark Paid &amp; Complete Immediately</span>
            </label>

            <div className="border-t pt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              {taxRate > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-600">Tax ({taxRate}%)</span>
                  <span>${estTax.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-lg pt-1 border-t">
                <span>Est. Total</span>
                <span className="text-blue-600">${estTotal.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedServiceId}
              className="w-full bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Processing...' : 'Complete Order & Print Receipt'}
            </button>
          </div>
        </div>
      </form>

      {receipt && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="text-center border-b pb-3">
              <h3 className="text-xl font-bold">{tenant?.name || 'ProWash'}</h3>
              <p className="text-xs text-gray-500">{receipt.branchName}</p>
              <p className="text-xs font-mono mt-1">{receipt.invoiceNumber}</p>
            </div>
            <div className="text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Booking Code</span>
                <span className="font-mono font-semibold">{receipt.bookingCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Customer</span>
                <span>{receipt.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Plate</span>
                <span className="font-mono">{receipt.plateNumber || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Washer</span>
                <span>{receipt.staffName || 'Unassigned'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Date &amp; Time</span>
                <span>
                  {receipt.date} {receipt.time}
                </span>
              </div>
            </div>
            <div className="border-t border-b py-3 text-sm space-y-1">
              <div className="flex justify-between font-medium">
                <span>{receipt.service}</span>
                <span>${receipt.subtotal.toFixed(2)}</span>
              </div>
              {(receipt.addons || []).map((ad, i) => (
                <div key={i} className="flex justify-between text-xs text-gray-600 pl-2">
                  <span>+ {ad.name}</span>
                  <span>${Number(ad.price).toFixed(2)}</span>
                </div>
              ))}
              {receipt.discountAmount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Discount</span>
                  <span>-${receipt.discountAmount.toFixed(2)}</span>
                </div>
              )}
              {receipt.taxAmount > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>Tax</span>
                  <span>${receipt.taxAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base pt-2">
                <span>TOTAL ({receipt.paymentMethod.toUpperCase()})</span>
                <span>${receipt.price.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex gap-2 print:hidden">
              <button
                onClick={() => window.print()}
                className="flex-1 flex items-center justify-center bg-blue-600 text-white py-2 rounded-lg"
              >
                <Printer className="h-4 w-4 mr-2" /> Print
              </button>
              <button
                onClick={() => setReceipt(null)}
                className="flex-1 bg-gray-200 text-gray-800 py-2 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
