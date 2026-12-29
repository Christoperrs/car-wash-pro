import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle, CreditCard, Landmark, QrCode, ShieldCheck } from 'lucide-react';

export function PayBookingPage() {
  const { bookingCode = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const orderId = searchParams.get('orderId') || '';
  const token = searchParams.get('token') || '';

  const [verify, setVerify] = useState('');
  const [method, setMethod] = useState<'qris' | 'transfer' | 'card'>('qris');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [paid, setPaid] = useState(false);

  const handleInitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingCode, verify }),
      });
      const data = (await res.json()) as {
        provider?: string;
        orderId?: string;
        checkoutUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.checkoutUrl) {
        throw new Error(data.error || 'Failed to start checkout');
      }
      if (data.checkoutUrl.startsWith('http')) {
        window.location.href = data.checkoutUrl;
        return;
      }
      const parsed = new URL(data.checkoutUrl, window.location.origin);
      setSearchParams(parsed.searchParams);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout error');
    } finally {
      setLoading(false);
    }
  };

  const handleSandboxPay = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/payments/sandbox-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingCode,
          orderId,
          token,
          method,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Payment failed');
      }
      setPaid(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment error');
    } finally {
      setLoading(false);
    }
  };

  if (paid) {
    return (
      <div className="py-16">
        <div className="max-w-lg mx-auto px-4 bg-white rounded-xl shadow-lg p-8 text-center space-y-4">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto" />
          <h1 className="text-3xl font-bold text-gray-900">Payment Successful!</h1>
          <p className="text-gray-600 text-sm">
            Booking <strong className="font-mono">{bookingCode}</strong> is now{' '}
            <strong>PAID &amp; CONFIRMED</strong>. Loyalty points have been credited automatically.
          </p>
          <div className="pt-2">
            <Link
              to={`/track?code=${encodeURIComponent(bookingCode)}`}
              className="inline-block bg-blue-600 text-white px-6 py-2.5 rounded-lg font-medium hover:bg-blue-700"
            >
              Track Wash Progress
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="py-12">
      <div className="max-w-lg mx-auto px-4">
        <div className="bg-white rounded-xl shadow-lg p-8 space-y-6">
          <div className="text-center border-b pb-4">
            <p className="text-xs uppercase font-semibold text-blue-600">Automatic Payment Checkout</p>
            <h1 className="text-2xl font-bold text-gray-900 mt-1 font-mono">{bookingCode}</h1>
            {orderId && <p className="text-xs text-gray-500 font-mono mt-1">Order: {orderId}</p>}
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded text-sm">
              {error}
            </div>
          )}

          {!orderId || !token ? (
            <form onSubmit={handleInitCheckout} className="space-y-4">
              <p className="text-sm text-gray-600">
                Verify your booking using the email address or license plate number used during
                booking to open payment checkout.
              </p>
              <input
                type="text"
                required
                placeholder="Email or Plate Number"
                value={verify}
                onChange={(e) => setVerify(e.target.value)}
                className="w-full border rounded-lg p-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-blue-600 text-white py-2.5 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? 'Loading checkout...' : 'Continue to Payment'}
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded text-xs">
                <strong>Sandbox Payment Simulator:</strong> Live Midtrans Snap activates automatically
                once <code>MIDTRANS_SERVER_KEY</code> is configured in Netlify.
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Choose Payment Channel
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setMethod('qris')}
                    className={`p-3 rounded-lg border text-xs font-semibold flex flex-col items-center gap-1 ${
                      method === 'qris' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'text-gray-700'
                    }`}
                  >
                    <QrCode className="h-5 w-5" />
                    QRIS
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod('transfer')}
                    className={`p-3 rounded-lg border text-xs font-semibold flex flex-col items-center gap-1 ${
                      method === 'transfer' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'text-gray-700'
                    }`}
                  >
                    <Landmark className="h-5 w-5" />
                    Virtual Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod('card')}
                    className={`p-3 rounded-lg border text-xs font-semibold flex flex-col items-center gap-1 ${
                      method === 'card' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'text-gray-700'
                    }`}
                  >
                    <CreditCard className="h-5 w-5" />
                    Card
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleSandboxPay()}
                className="w-full bg-green-600 text-white py-3 rounded-lg font-semibold hover:bg-green-700 disabled:opacity-50"
              >
                {loading ? 'Confirming Payment...' : `Confirm ${method.toUpperCase()} Payment`}
              </button>

              <p className="text-xs text-gray-500 flex items-center justify-center">
                <ShieldCheck className="h-4 w-4 mr-1 text-green-600" />
                Protected by HMAC signature verification &amp; idempotent settlement.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
