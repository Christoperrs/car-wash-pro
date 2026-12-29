import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Car, CheckCircle, Clock, CreditCard, Search, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';

interface TrackedBooking {
  bookingCode: string;
  invoiceNumber: string;
  branchName: string;
  customerName: string;
  service: string;
  plateNumber: string;
  staffName: string;
  date: string;
  time: string;
  vehicleType: string;
  status: 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  paymentStatus: 'unpaid' | 'paid' | 'refunded';
  price: number;
}

const STEPS: Array<{ key: TrackedBooking['status']; label: string }> = [
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'in_progress', label: 'Washing' },
  { key: 'completed', label: 'Ready / Done' },
];

export function TrackBookingPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState(searchParams.get('code') || '');
  const [verify, setVerify] = useState('');
  const [bookings, setBookings] = useState<TrackedBooking[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    setSearched(false);
    try {
      const params = new URLSearchParams({
        code: code.trim().toUpperCase(),
        verify: verify.trim(),
      });
      const res = await fetch(`/api/track?${params.toString()}`);
      const data = (await res.json()) as { bookings?: TrackedBooking[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to look up booking');
      setBookings(data.bookings ?? []);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setLoading(false);
    }
  };

  const getStepIndex = (status: TrackedBooking['status']) => {
    if (status === 'cancelled') return -1;
    return STEPS.findIndex((s) => s.key === status);
  };

  return (
    <div className="py-12">
      <div className="max-w-3xl mx-auto px-4">
        <div className="text-center mb-10">
          <h1 className="text-4xl font-bold text-gray-900 mb-3">Track Your Wash</h1>
          <p className="text-lg text-gray-600">
            Verify with your Booking Code and email or license plate for private real-time status
          </p>
        </div>

        <form onSubmit={handleSearch} className="bg-white rounded-lg shadow-lg p-6 mb-8 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded text-sm">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Booking Code (required)
              </label>
              <input
                type="text"
                required
                placeholder="e.g. PW-1A2B3C4D"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full border rounded-lg p-2.5 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Email or Plate Number (verification)
              </label>
              <input
                type="text"
                required
                placeholder="e.g. john@example.com or B 1234 XYZ"
                value={verify}
                onChange={(e) => setVerify(e.target.value)}
                className="w-full border rounded-lg p-2.5"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading || !code.trim() || !verify.trim()}
            className="w-full flex items-center justify-center bg-blue-600 text-white py-2.5 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Search className="h-5 w-5 mr-2" />
            {loading ? 'Verifying...' : 'Check Status'}
          </button>
          <p className="text-xs text-gray-500 flex items-center justify-center">
            <ShieldCheck className="h-3.5 w-3.5 mr-1 text-green-600" />
            Personal details are masked publicly to protect customer privacy.
          </p>
        </form>

        {searched && bookings.length === 0 && (
          <div className="bg-white rounded-lg shadow p-8 text-center text-gray-600">
            No matching booking found. Please verify your Booking Code and email/plate number.
          </div>
        )}

        <div className="space-y-6">
          {bookings.map((b) => {
            const activeStep = getStepIndex(b.status);
            return (
              <div key={b.bookingCode} className="bg-white rounded-lg shadow-lg p-6 space-y-6">
                <div className="flex flex-wrap justify-between items-start gap-4 border-b pb-4">
                  <div>
                    <span className="text-xs font-mono text-gray-500">
                      {b.bookingCode} • {b.branchName}
                    </span>
                    <h2 className="text-xl font-bold text-gray-900">{b.service}</h2>
                    <p className="text-sm text-gray-600">
                      {b.customerName} • {b.vehicleType.toUpperCase()}
                      {b.plateNumber ? ` (${b.plateNumber})` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold text-blue-600">${b.price.toFixed(2)}</p>
                    <span
                      className={`inline-block mt-1 px-2.5 py-0.5 text-xs font-semibold rounded-full ${
                        b.paymentStatus === 'paid'
                          ? 'bg-green-100 text-green-800'
                          : 'bg-yellow-100 text-yellow-800'
                      }`}
                    >
                      Payment: {b.paymentStatus.toUpperCase()}
                    </span>
                  </div>
                </div>

                {b.status === 'cancelled' ? (
                  <div className="bg-red-50 text-red-700 p-4 rounded-lg font-medium">
                    This booking has been cancelled.
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {STEPS.map((st, idx) => {
                      const done = idx <= activeStep;
                      return (
                        <div key={st.key} className="text-center">
                          <div
                            className={`mx-auto w-9 h-9 rounded-full flex items-center justify-center mb-2 ${
                              done ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-500'
                            }`}
                          >
                            {idx === 0 && <Clock className="h-4 w-4" />}
                            {idx === 1 && <CheckCircle className="h-4 w-4" />}
                            {idx === 2 && <Sparkles className="h-4 w-4" />}
                            {idx === 3 && <Car className="h-4 w-4" />}
                          </div>
                          <p
                            className={`text-xs font-medium ${
                              done ? 'text-blue-600' : 'text-gray-500'
                            }`}
                          >
                            {st.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap justify-between items-center gap-2 text-sm text-gray-600 pt-2 border-t">
                  <span>
                    Schedule: <strong>{b.date}</strong> at <strong>{b.time}</strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center">
                      <UserCheck className="h-4 w-4 mr-1 text-gray-400" />
                      Washer: <strong>{b.staffName || 'To be assigned'}</strong>
                    </span>
                    {b.paymentStatus !== 'paid' && b.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={payBusy}
                        onClick={async () => {
                          setPayBusy(true);
                          try {
                            const res = await fetch('/api/payments/checkout', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                bookingCode: b.bookingCode,
                                verify: verify.trim(),
                              }),
                            });
                            const data = (await res.json()) as { checkoutUrl?: string; error?: string };
                            if (!res.ok || !data.checkoutUrl) {
                              setError(data.error || 'Unable to start payment');
                              return;
                            }
                            if (data.checkoutUrl.startsWith('http')) {
                              window.location.href = data.checkoutUrl;
                            } else {
                              navigate(data.checkoutUrl);
                            }
                          } finally {
                            setPayBusy(false);
                          }
                        }}
                        className="flex items-center bg-green-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-green-700 disabled:opacity-50"
                      >
                        <CreditCard className="h-3.5 w-3.5 mr-1" />
                        {payBusy ? 'Opening...' : 'Pay Now'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
