import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Car, CheckCircle, Clock, User, XCircle } from 'lucide-react';

interface Appointment {
  id: number;
  customerName: string;
  service: string;
  date: string;
  time: string;
  status: 'pending' | 'completed' | 'cancelled';
  price: number;
}

interface ServiceItem {
  id: number;
  slug: string;
  name: string;
  price: number;
}

export function AppointmentsPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [newAppt, setNewAppt] = useState({
    name: '',
    email: '',
    phone: '',
    service: '',
    date: new Date().toISOString().slice(0, 10),
    time: '10:00',
    vehicleType: 'sedan',
  });

  const loadAppointments = useCallback(async () => {
    const params = new URLSearchParams();
    if (dateFilter) params.set('date', dateFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    const res = await fetch(`/api/appointments?${params.toString()}`, { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as { appointments: Appointment[] };
      setAppointments(data.appointments);
    }
  }, [dateFilter, statusFilter]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    fetch('/api/services')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { services?: ServiceItem[] } | null) => {
        if (d?.services) {
          setServices(d.services);
          if (d.services[0]) {
            setNewAppt((prev) => ({ ...prev, service: prev.service || d.services![0].slug }));
          }
        }
      })
      .catch(() => {});
  }, []);

  const updateStatus = async (id: number, status: 'completed' | 'cancelled') => {
    const res = await fetch(`/api/appointments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setAppointments((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(newAppt),
    });
    if (res.ok) {
      setShowModal(false);
      setNewAppt({
        name: '',
        email: '',
        phone: '',
        service: services[0]?.slug || 'basic',
        date: new Date().toISOString().slice(0, 10),
        time: '10:00',
        vehicleType: 'sedan',
      });
      await loadAppointments();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Appointments</h1>
        <button
          onClick={() => setShowModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          New Appointment
        </button>
      </div>

      <div className="bg-white p-4 rounded-lg shadow flex gap-4">
        <input
          type="date"
          className="border rounded-md px-3 py-2"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
        <select
          className="border rounded-md px-3 py-2"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        {dateFilter && (
          <button
            onClick={() => setDateFilter('')}
            className="text-sm text-gray-600 hover:text-gray-900 px-2"
          >
            Clear date
          </button>
        )}
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Customer
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Service
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Date &amp; Time
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Price
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Status
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {appointments.map((appt) => (
              <tr key={appt.id}>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center">
                    <User className="h-5 w-5 text-gray-400 mr-2" />
                    <div className="text-sm font-medium text-gray-900">{appt.customerName}</div>
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center">
                    <Car className="h-5 w-5 text-gray-400 mr-2" />
                    <div className="text-sm text-gray-900">{appt.service}</div>
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center">
                    <Calendar className="h-5 w-5 text-gray-400 mr-2" />
                    <div className="text-sm text-gray-900">{appt.date}</div>
                    <Clock className="h-5 w-5 text-gray-400 mx-2" />
                    <div className="text-sm text-gray-900">{appt.time}</div>
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-sm text-gray-900">${appt.price.toFixed(2)}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span
                    className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                      appt.status === 'completed'
                        ? 'bg-green-100 text-green-800'
                        : appt.status === 'cancelled'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-yellow-100 text-yellow-800'
                    }`}
                  >
                    {appt.status}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                  <div className="flex space-x-2">
                    <button
                      onClick={() => void updateStatus(appt.id, 'completed')}
                      className="text-green-600 hover:text-green-900"
                      title="Mark Completed"
                    >
                      <CheckCircle className="h-5 w-5" />
                    </button>
                    <button
                      onClick={() => void updateStatus(appt.id, 'cancelled')}
                      className="text-red-600 hover:text-red-900"
                      title="Cancel"
                    >
                      <XCircle className="h-5 w-5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleCreate} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
            <h2 className="text-xl font-bold">New Appointment</h2>
            <input
              type="text"
              placeholder="Customer Name"
              required
              value={newAppt.name}
              onChange={(e) => setNewAppt({ ...newAppt, name: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="email"
              placeholder="Email"
              required
              value={newAppt.email}
              onChange={(e) => setNewAppt({ ...newAppt, email: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="tel"
              placeholder="Phone"
              required
              value={newAppt.phone}
              onChange={(e) => setNewAppt({ ...newAppt, phone: e.target.value })}
              className="w-full border rounded p-2"
            />
            <select
              value={newAppt.service}
              onChange={(e) => setNewAppt({ ...newAppt, service: e.target.value })}
              className="w-full border rounded p-2"
            >
              {services.map((s) => (
                <option key={s.id} value={s.slug}>
                  {s.name} (${s.price})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                required
                value={newAppt.date}
                onChange={(e) => setNewAppt({ ...newAppt, date: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="time"
                required
                value={newAppt.time}
                onChange={(e) => setNewAppt({ ...newAppt, time: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 bg-gray-200 rounded"
              >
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
