import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Calendar, Car, CheckCircle, Clock, CreditCard, MapPin, Tag } from 'lucide-react';

interface ServiceOption {
  id: number;
  slug: string;
  category?: 'package' | 'addon';
  name: string;
  duration: string;
  price: number;
}

interface BranchOption {
  id: number;
  code: string;
  name: string;
  address: string;
}

interface SlotOption {
  time: string;
  remaining: number;
  available: boolean;
}

interface BookingResult {
  id: number;
  bookingCode: string;
  invoiceNumber: string;
  date: string;
  time: string;
  price: number;
  discountAmount: number;
  taxAmount: number;
  subtotal: number;
  plateNumber: string;
}

export function BookPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1);
  const [payLoading, setPayLoading] = useState(false);
  const [packages, setPackages] = useState<ServiceOption[]>([]);
  const [addons, setAddons] = useState<ServiceOption[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<number[]>([]);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [taxRate, setTaxRate] = useState(0);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountAmount: number;
    description: string;
  } | null>(null);
  const [promoError, setPromoError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BookingResult | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `bk-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );

  const [form, setForm] = useState({
    branchId: '',
    service: searchParams.get('service') || '',
    date: '',
    time: '',
    name: '',
    email: '',
    phone: '',
    vehicleType: '',
    plateNumber: '',
    brandModel: '',
    notes: '',
  });

  useEffect(() => {
    fetch('/api/services')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { services?: ServiceOption[] } | null) => {
        if (data?.services) {
          setPackages(data.services.filter((s) => s.category !== 'addon'));
          setAddons(data.services.filter((s) => s.category === 'addon'));
        }
      })
      .catch(() => {});

    fetch('/api/branches')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { branches?: BranchOption[] } | null) => {
        if (data?.branches && data.branches.length > 0) {
          setBranches(data.branches);
          setForm((prev) => ({ ...prev, branchId: prev.branchId || String(data.branches![0].id) }));
        }
      })
      .catch(() => {});

    fetch('/api/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { settings?: { taxRate?: number } } | null) => {
        if (data?.settings?.taxRate !== undefined) {
          setTaxRate(data.settings.taxRate);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!form.date) {
      setSlots([]);
      return;
    }
    const qs = new URLSearchParams({ date: form.date });
    if (form.branchId) qs.set('branchId', form.branchId);
    fetch(`/api/availability?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { slots?: SlotOption[] } | null) => {
        if (data?.slots) setSlots(data.slots);
      })
      .catch(() => setSlots([]));
  }, [form.date, form.branchId]);

  const selectedPackage = useMemo(
    () => packages.find((p) => p.slug === form.service || String(p.id) === form.service),
    [packages, form.service]
  );

  const subtotal = useMemo(() => {
    const pkgPrice = selectedPackage?.price ?? 0;
    const addonTotal = addons
      .filter((a) => selectedAddonIds.includes(a.id))
      .reduce((acc, a) => acc + a.price, 0);
    return Math.round((pkgPrice + addonTotal) * 100) / 100;
  }, [selectedPackage, addons, selectedAddonIds]);

  const discountAmount = appliedPromo ? Math.min(subtotal, appliedPromo.discountAmount) : 0;
  const taxAmount = Math.round(Math.max(0, subtotal - discountAmount) * taxRate) / 100;
  const grandTotal = Math.round((Math.max(0, subtotal - discountAmount) + taxAmount) * 100) / 100;

  const toggleAddon = (id: number) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setAppliedPromo(null);
  };

  const applyPromo = async () => {
    if (!promoInput.trim() || subtotal <= 0) return;
    setPromoError('');
    try {
      const res = await fetch('/api/promos/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: promoInput.trim().toUpperCase(), subtotal }),
      });
      const data = (await res.json()) as {
        valid?: boolean;
        promo?: { code: string; discountAmount: number; description: string };
        error?: string;
      };
      if (!res.ok || !data.valid || !data.promo) {
        setAppliedPromo(null);
        setPromoError(data.error || 'Invalid promo code');
        return;
      }
      setAppliedPromo(data.promo);
    } catch {
      setPromoError('Unable to validate promo code');
    }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (name === 'service') setAppliedPromo(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          ...form,
          branchId: form.branchId ? Number(form.branchId) : null,
          addonIds: selectedAddonIds,
          promoCode: appliedPromo?.code || '',
        }),
      });
      const data = (await res.json()) as { appointment?: BookingResult; error?: string };
      if (!res.ok || !data.appointment) {
        throw new Error(data.error || 'Failed to book appointment');
      }
      setResult(data.appointment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="py-16">
        <div className="max-w-xl mx-auto px-4 bg-white rounded-lg shadow-lg p-8 text-center space-y-4">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto" />
          <h2 className="text-3xl font-bold text-gray-900">Appointment Confirmed!</h2>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <p className="text-xs uppercase text-blue-600 font-semibold">Your Secret Booking Code</p>
            <p className="text-2xl font-mono font-bold text-blue-900 mt-1">{result.bookingCode}</p>
            <p className="text-xs text-gray-600 mt-1">Invoice: {result.invoiceNumber}</p>
          </div>
          <p className="text-gray-600 text-sm">
            Scheduled for <strong>{result.date}</strong> at <strong>{result.time}</strong>
            {result.plateNumber ? ` • Plate: ${result.plateNumber}` : ''}. Total:{' '}
            <strong>${result.price.toFixed(2)}</strong>
          </p>
          <p className="text-xs text-gray-500">
            Save your Booking Code to track live wash progress securely at /track.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              disabled={payLoading}
              onClick={async () => {
                setPayLoading(true);
                try {
                  const res = await fetch('/api/payments/checkout', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      bookingCode: result.bookingCode,
                      verify: form.email || result.plateNumber,
                    }),
                  });
                  const data = (await res.json()) as { checkoutUrl?: string; error?: string };
                  if (!res.ok || !data.checkoutUrl) {
                    setError(data.error || 'Unable to start online payment');
                    return;
                  }
                  if (data.checkoutUrl.startsWith('http')) {
                    window.location.href = data.checkoutUrl;
                  } else {
                    navigate(data.checkoutUrl);
                  }
                } finally {
                  setPayLoading(false);
                }
              }}
              className="flex items-center bg-green-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-green-700 disabled:opacity-50"
            >
              <CreditCard className="h-4 w-4 mr-2" />
              {payLoading ? 'Opening...' : 'Pay Now Online'}
            </button>
            <Link
              to={`/track?code=${encodeURIComponent(result.bookingCode)}`}
              className="bg-gray-100 text-gray-800 px-6 py-2 rounded-lg hover:bg-gray-200"
            >
              Track Booking
            </Link>
            <button
              onClick={() => {
                setResult(null);
                setStep(1);
                setSelectedAddonIds([]);
                setAppliedPromo(null);
                setPromoInput('');
                setIdempotencyKey(
                  typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `bk-${Date.now()}-${Math.random().toString(16).slice(2)}`
                );
              }}
              className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700"
            >
              Book Another Wash
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="py-12">
      <div className="max-w-3xl mx-auto px-4">
        <div className="text-center mb-10">
          <h1 className="text-4xl font-bold text-gray-900 mb-3">Book Your Appointment</h1>
          <p className="text-lg text-gray-600">
            Choose branch, wash package, add-ons, and reserve your bay slot
          </p>
        </div>

        <div className="flex justify-between mb-8">
          {[1, 2, 3].map((s) => (
            <div key={s} className={`flex items-center ${s < 3 ? 'flex-1' : ''}`}>
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center ${
                  step >= s ? 'bg-blue-600 text-white' : 'bg-gray-200'
                }`}
              >
                {s}
              </div>
              {s < 3 && (
                <div className={`flex-1 h-1 mx-4 ${step > s ? 'bg-blue-600' : 'bg-gray-200'}`} />
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-lg p-8">
          {error && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-6">
              {branches.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center">
                    <MapPin className="h-4 w-4 mr-1 text-blue-600" />
                    Select Branch
                  </label>
                  <select
                    name="branchId"
                    value={form.branchId}
                    onChange={handleChange}
                    className="w-full border rounded-lg p-2.5"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.address ? `— ${b.address}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <h2 className="text-xl font-semibold mb-3">Select Wash Package</h2>
                <div className="grid gap-3">
                  {packages.map((svc) => (
                    <label
                      key={svc.id}
                      className={`border rounded-lg p-4 cursor-pointer hover:border-blue-500 ${
                        form.service === svc.slug ? 'border-blue-500 bg-blue-50' : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="service"
                        value={svc.slug}
                        checked={form.service === svc.slug}
                        onChange={handleChange}
                        className="hidden"
                      />
                      <div className="flex justify-between items-center">
                        <div>
                          <h3 className="font-semibold">{svc.name}</h3>
                          <p className="text-sm text-gray-500">Duration: {svc.duration}</p>
                        </div>
                        <span className="text-blue-600 font-semibold">${svc.price.toFixed(2)}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {addons.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-2">Optional Add-ons</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {addons.map((ad) => {
                      const checked = selectedAddonIds.includes(ad.id);
                      return (
                        <label
                          key={ad.id}
                          className={`border rounded-lg p-3 cursor-pointer flex justify-between items-center ${
                            checked ? 'border-blue-500 bg-blue-50' : 'hover:border-blue-300'
                          }`}
                        >
                          <div className="flex items-center space-x-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAddon(ad.id)}
                              className="rounded text-blue-600"
                            />
                            <span className="text-sm font-medium">{ad.name}</span>
                          </div>
                          <span className="text-sm text-blue-600 font-semibold">
                            +${ad.price.toFixed(2)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!form.service}
                onClick={() => setStep(2)}
                className="w-full bg-blue-600 text-white py-2.5 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                Continue ({subtotal > 0 ? `$${subtotal.toFixed(2)}` : 'Select Package'})
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <h2 className="text-2xl font-semibold">Choose Date &amp; Time</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Select Date
                  </label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
                    <input
                      type="date"
                      name="date"
                      value={form.date}
                      onChange={handleChange}
                      className="pl-10 w-full border rounded-lg p-2"
                      required
                    />
                  </div>
                </div>

                {slots.length > 0 ? (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Available Bay Slots
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.available}
                          onClick={() => setForm((prev) => ({ ...prev, time: slot.time }))}
                          className={`py-2 px-3 rounded-lg border text-sm font-medium ${
                            form.time === slot.time
                              ? 'bg-blue-600 text-white border-blue-600'
                              : slot.available
                              ? 'bg-white text-gray-700 hover:border-blue-500'
                              : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                          }`}
                        >
                          <div>{slot.time}</div>
                          <div className="text-[11px] opacity-80">
                            {slot.available ? `${slot.remaining} left` : 'Full'}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Select Time
                    </label>
                    <div className="relative">
                      <Clock className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
                      <input
                        type="time"
                        name="time"
                        value={form.time}
                        onChange={handleChange}
                        className="pl-10 w-full border rounded-lg p-2"
                        required
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="flex space-x-4">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg hover:bg-gray-300"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!form.date || !form.time}
                  onClick={() => setStep(3)}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <h2 className="text-2xl font-semibold">Your Information &amp; Order Summary</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    name="name"
                    value={form.name}
                    onChange={handleChange}
                    className="w-full border rounded-lg p-2"
                    required
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                    <input
                      type="email"
                      name="email"
                      value={form.email}
                      onChange={handleChange}
                      className="w-full border rounded-lg p-2"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      name="phone"
                      value={form.phone}
                      onChange={handleChange}
                      className="w-full border rounded-lg p-2"
                      required
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      License Plate Number
                    </label>
                    <input
                      type="text"
                      name="plateNumber"
                      placeholder="e.g. B 1234 XYZ"
                      value={form.plateNumber}
                      onChange={handleChange}
                      className="w-full border rounded-lg p-2 uppercase"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Car Brand &amp; Model
                    </label>
                    <input
                      type="text"
                      name="brandModel"
                      placeholder="e.g. Toyota Avanza"
                      value={form.brandModel}
                      onChange={handleChange}
                      className="w-full border rounded-lg p-2"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Vehicle Type
                  </label>
                  <div className="relative">
                    <Car className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
                    <select
                      name="vehicleType"
                      value={form.vehicleType}
                      onChange={handleChange}
                      className="pl-10 w-full border rounded-lg p-2"
                      required
                    >
                      <option value="">Select vehicle type</option>
                      <option value="sedan">Sedan</option>
                      <option value="suv">SUV</option>
                      <option value="truck">Truck</option>
                      <option value="van">Van</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Special Notes
                  </label>
                  <textarea
                    name="notes"
                    value={form.notes}
                    onChange={handleChange}
                    className="w-full border rounded-lg p-2"
                    rows={2}
                  />
                </div>

                {/* Promo code */}
                <div className="bg-gray-50 rounded-lg p-4 space-y-3">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Promo code (e.g. WELCOME10)"
                        value={promoInput}
                        onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                        className="pl-9 w-full border rounded-lg p-2 text-sm uppercase"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void applyPromo()}
                      className="px-4 py-2 bg-gray-800 text-white rounded-lg text-sm hover:bg-gray-900"
                    >
                      Apply
                    </button>
                  </div>
                  {promoError && <p className="text-xs text-red-600">{promoError}</p>}
                  {appliedPromo && (
                    <p className="text-xs text-green-700">
                      Applied <strong>{appliedPromo.code}</strong>: {appliedPromo.description} (-$
                      {appliedPromo.discountAmount.toFixed(2)})
                    </p>
                  )}

                  <div className="border-t pt-3 space-y-1 text-sm">
                    <div className="flex justify-between text-gray-600">
                      <span>Subtotal</span>
                      <span>${subtotal.toFixed(2)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-green-600">
                        <span>Discount ({appliedPromo?.code})</span>
                        <span>-${discountAmount.toFixed(2)}</span>
                      </div>
                    )}
                    {taxRate > 0 && (
                      <div className="flex justify-between text-gray-600">
                        <span>Tax ({taxRate}%)</span>
                        <span>${taxAmount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-base pt-1 border-t">
                      <span>Estimated Total</span>
                      <span className="text-blue-600">${grandTotal.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex space-x-4">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg hover:bg-gray-300"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {submitting ? 'Booking...' : 'Confirm Booking'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
