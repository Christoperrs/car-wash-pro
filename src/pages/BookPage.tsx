import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Car, CheckCircle, Clock } from 'lucide-react';

interface ServiceOption {
  id: number | string;
  slug?: string;
  name: string;
  duration: string;
  price: number;
}

interface SlotOption {
  time: string;
  remaining: number;
  available: boolean;
}

const FALLBACK_SERVICES: ServiceOption[] = [
  { id: 'basic', slug: 'basic', name: 'Basic Wash', duration: '30 mins', price: 29.99 },
  { id: 'premium', slug: 'premium', name: 'Premium Wash', duration: '45 mins', price: 49.99 },
  { id: 'ultimate', slug: 'ultimate', name: 'Ultimate Detail', duration: '3 hours', price: 149.99 },
];

export function BookPage() {
  const [searchParams] = useSearchParams();
  const [step, setStep] = useState(1);
  const [services, setServices] = useState<ServiceOption[]>(FALLBACK_SERVICES);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [bookedId, setBookedId] = useState<number | null>(null);

  const [form, setForm] = useState({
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
        if (data?.services && data.services.length > 0) {
          setServices(data.services);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!form.date) {
      setSlots([]);
      return;
    }
    fetch(`/api/availability?date=${encodeURIComponent(form.date)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { slots?: SlotOption[] } | null) => {
        if (data?.slots) setSlots(data.slots);
      })
      .catch(() => setSlots([]));
  }, [form.date]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = (await res.json()) as { appointment?: { id: number }; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to book appointment');
      }
      setBookedId(data.appointment?.id ?? 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  if (bookedId !== null) {
    return (
      <div className="py-16">
        <div className="max-w-xl mx-auto px-4 bg-white rounded-lg shadow-lg p-8 text-center">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-4" />
          <h2 className="text-3xl font-bold text-gray-900 mb-2">Appointment Confirmed!</h2>
          <p className="text-gray-600 mb-4">
            Booking <strong>#{bookedId}</strong> has been scheduled for{' '}
            <strong>{form.date}</strong> at <strong>{form.time}</strong>.
          </p>
          {form.plateNumber && (
            <p className="text-sm text-gray-500 mb-6">
              Vehicle Plate: <strong>{form.plateNumber.toUpperCase()}</strong>
            </p>
          )}
          <div className="flex justify-center space-x-4">
            <Link
              to="/track"
              className="bg-gray-100 text-gray-800 px-6 py-2 rounded-lg hover:bg-gray-200 transition-colors"
            >
              Track Booking
            </Link>
            <button
              onClick={() => {
                setBookedId(null);
                setStep(1);
                setForm({
                  service: '',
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
              }}
              className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition-colors"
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
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">Book Your Appointment</h1>
          <p className="text-xl text-gray-600">
            Schedule your car wash service in just a few steps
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
            <div className="mb-4 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-6">
              <h2 className="text-2xl font-semibold mb-6">Select Your Service</h2>
              <div className="grid gap-6">
                {services.map((svc) => {
                  const val = svc.slug || String(svc.id);
                  return (
                    <label
                      key={svc.id}
                      className={`border rounded-lg p-4 cursor-pointer hover:border-blue-500 ${
                        form.service === val ? 'border-blue-500 bg-blue-50' : ''
                      }`}
                    >
                      <input
                        type="radio"
                        name="service"
                        value={val}
                        checked={form.service === val}
                        onChange={handleChange}
                        className="hidden"
                      />
                      <div className="flex justify-between items-center">
                        <div>
                          <h3 className="font-semibold">{svc.name}</h3>
                          <p className="text-gray-500">Duration: {svc.duration}</p>
                        </div>
                        <span className="text-blue-600 font-semibold">${svc.price}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={!form.service}
                onClick={() => setStep(2)}
                className="w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <h2 className="text-2xl font-semibold mb-6">Choose Date &amp; Time</h2>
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
                      Available Time Slots
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.available}
                          onClick={() => setForm((prev) => ({ ...prev, time: slot.time }))}
                          className={`py-2 px-3 rounded-lg border text-sm font-medium transition-colors ${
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
                  className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg hover:bg-gray-300 transition-colors"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!form.date || !form.time}
                  onClick={() => setStep(3)}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <h2 className="text-2xl font-semibold mb-6">Your Information &amp; Vehicle</h2>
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
                    rows={3}
                  />
                </div>
              </div>
              <div className="flex space-x-4">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg hover:bg-gray-300 transition-colors"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Booking...' : 'Book Appointment'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
