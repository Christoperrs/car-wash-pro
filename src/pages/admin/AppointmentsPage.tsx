import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Car, CheckCircle, Clock, CreditCard, Link2, Printer, Search, User, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface Appointment {
  id: number;
  bookingCode: string;
  invoiceNumber: string;
  branchName?: string;
  customerName: string;
  plateNumber: string;
  service: string;
  addons?: Array<{ name: string; price: number }>;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  staffId: number | null;
  staffName: string;
  date: string;
  time: string;
  status: 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  paymentStatus: 'unpaid' | 'paid' | 'refunded';
  paymentMethod: 'cash' | 'qris' | 'transfer' | 'card';
  price: number;
}

interface StaffMember {
  id: number;
  name: string;
  active: boolean;
}

export function AppointmentsPage() {
  const { user, tenant } = useAuth();
  const isWasher = user?.role === 'washer';

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [invoiceModal, setInvoiceModal] = useState<Appointment | null>(null);
  const [paymentLinkInfo, setPaymentLinkInfo] = useState<{ code: string; url: string } | null>(null);
  const [payMethods, setPayMethods] = useState<Record<number, Appointment['paymentMethod']>>({});

  const loadAppointments = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (dateFilter) params.set('date', dateFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (search.trim()) params.set('q', search.trim());
    const res = await fetch(`/api/appointments?${params.toString()}`, { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as {
        appointments: Appointment[];
        pagination?: { total: number; totalPages: number };
      };
      setAppointments(data.appointments);
      if (data.pagination) {
        setTotal(data.pagination.total);
        setTotalPages(data.pagination.totalPages);
      }
    }
  }, [dateFilter, statusFilter, search, page]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    if (isWasher) return;
    fetch('/api/staff', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { staff?: StaffMember[] } | null) => {
        if (d?.staff) setStaffList(d.staff.filter((s) => s.active));
      })
      .catch(() => {});
  }, [isWasher]);

  const patchAppointment = async (
    id: number,
    payload: {
      status?: Appointment['status'];
      staffId?: number | null;
      paymentStatus?: Appointment['paymentStatus'];
      paymentMethod?: Appointment['paymentMethod'];
    }
  ) => {
    const res = await fetch(`/api/appointments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = (await res.json()) as { appointment: Appointment };
      setAppointments((prev) => prev.map((a) => (a.id === id ? data.appointment : a)));
    }
  };

  const statusBadge = (status: Appointment['status']) => {
    switch (status) {
      case 'completed':
        return 'bg-green-100 text-green-800';
      case 'in_progress':
        return 'bg-blue-100 text-blue-800';
      case 'confirmed':
        return 'bg-indigo-100 text-indigo-800';
      case 'cancelled':
        return 'bg-red-100 text-red-800';
      default:
        return 'bg-yellow-100 text-yellow-800';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Appointments &amp; Wash Queue</h1>
        <span className="text-sm text-gray-500">{total} total records</span>
      </div>

      <div className="bg-white p-4 rounded-lg shadow flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search customer, plate, booking code..."
            value={search}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9 w-full border rounded-md px-3 py-2 text-sm"
          />
        </div>
        <input
          type="date"
          className="border rounded-md px-3 py-2 text-sm"
          value={dateFilter}
          onChange={(e) => {
            setDateFilter(e.target.value);
            setPage(1);
          }}
        />
        <select
          className="border rounded-md px-3 py-2 text-sm"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All Status</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        {dateFilter && (
          <button onClick={() => setDateFilter('')} className="text-xs text-gray-600 hover:text-gray-900">
            Clear date
          </button>
        )}
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer &amp; Code</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Service</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Schedule</th>
              {!isWasher && (
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Washer</th>
              )}
              {!isWasher && (
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Payment</th>
              )}
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {appointments.map((appt) => (
              <tr key={appt.id}>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center">
                    <User className="h-4 w-4 text-gray-400 mr-2" />
                    <div>
                      <div className="font-medium text-gray-900">{appt.customerName}</div>
                      <div className="text-xs text-gray-500 font-mono">
                        {appt.bookingCode} {appt.plateNumber ? `• ${appt.plateNumber}` : ''}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center">
                    <Car className="h-4 w-4 text-gray-400 mr-2" />
                    <div>
                      <div className="text-gray-900">{appt.service}</div>
                      <div className="text-xs text-gray-500">${appt.price.toFixed(2)}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-xs">
                  <div className="flex items-center">
                    <Calendar className="h-3.5 w-3.5 text-gray-400 mr-1" />
                    <span>{appt.date}</span>
                    <Clock className="h-3.5 w-3.5 text-gray-400 mx-1" />
                    <span>{appt.time}</span>
                  </div>
                </td>
                {!isWasher && (
                  <td className="px-4 py-3 whitespace-nowrap">
                    <select
                      value={appt.staffId ?? ''}
                      onChange={(e) =>
                        void patchAppointment(appt.id, {
                          staffId: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="text-xs border rounded px-2 py-1"
                    >
                      <option value="">Unassigned</option>
                      {staffList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                {!isWasher && (
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                          appt.paymentStatus === 'paid'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {appt.paymentStatus}
                      </span>
                      {appt.paymentStatus !== 'paid' && appt.status !== 'cancelled' && (
                        <>
                          <select
                            value={payMethods[appt.id] ?? appt.paymentMethod ?? 'cash'}
                            onChange={(e) =>
                              setPayMethods((prev) => ({
                                ...prev,
                                [appt.id]: e.target.value as Appointment['paymentMethod'],
                              }))
                            }
                            className="text-xs border rounded px-1 py-0.5"
                          >
                            <option value="cash">Cash</option>
                            <option value="qris">QRIS</option>
                            <option value="transfer">Transfer</option>
                            <option value="card">Card</option>
                          </select>
                          <button
                            onClick={() =>
                              void patchAppointment(appt.id, {
                                paymentStatus: 'paid',
                                paymentMethod: payMethods[appt.id] ?? appt.paymentMethod ?? 'cash',
                              })
                            }
                            className="text-xs text-blue-600 hover:underline flex items-center"
                          >
                            <CreditCard className="h-3.5 w-3.5 mr-0.5" /> Pay
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                )}
                <td className="px-4 py-3 whitespace-nowrap">
                  <select
                    value={appt.status}
                    onChange={(e) =>
                      void patchAppointment(appt.id, {
                        status: e.target.value as Appointment['status'],
                      })
                    }
                    className={`px-2 py-1 text-xs font-semibold rounded-full border-0 ${statusBadge(
                      appt.status
                    )}`}
                  >
                    <option value="pending">pending</option>
                    <option value="confirmed">confirmed</option>
                    <option value="in_progress">in_progress</option>
                    <option value="completed">completed</option>
                    {!isWasher && <option value="cancelled">cancelled</option>}
                  </select>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => void patchAppointment(appt.id, { status: 'completed' })}
                      className="text-green-600 hover:text-green-900"
                      title="Mark Completed"
                    >
                      <CheckCircle className="h-4 w-4" />
                    </button>
                    {!isWasher && (
                      <>
                        {appt.paymentStatus !== 'paid' && appt.status !== 'cancelled' && (
                          <button
                            onClick={async () => {
                              const res = await fetch('/api/payments/checkout', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                credentials: 'include',
                                body: JSON.stringify({ bookingCode: appt.bookingCode }),
                              });
                              const data = (await res.json()) as { checkoutUrl?: string };
                              if (res.ok && data.checkoutUrl) {
                                const fullUrl = data.checkoutUrl.startsWith('http')
                                  ? data.checkoutUrl
                                  : `${window.location.origin}${data.checkoutUrl}`;
                                setPaymentLinkInfo({ code: appt.bookingCode, url: fullUrl });
                              }
                            }}
                            className="text-indigo-600 hover:text-indigo-900"
                            title="Generate Online Payment Link"
                          >
                            <Link2 className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          onClick={() => setInvoiceModal(appt)}
                          className="text-blue-600 hover:text-blue-900"
                          title="Print Invoice / Receipt"
                        >
                          <Printer className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => void patchAppointment(appt.id, { status: 'cancelled' })}
                          className="text-red-600 hover:text-red-900"
                          title="Cancel"
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-between items-center bg-white px-4 py-3 rounded-lg shadow text-sm">
        <span>
          Page {page} of {totalPages}
        </span>
        <div className="space-x-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1 border rounded disabled:opacity-50"
          >
            Previous
          </button>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1 border rounded disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>

      {invoiceModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="text-center border-b pb-3">
              <h3 className="text-xl font-bold">{tenant?.name || 'ProWash'}</h3>
              <p className="text-xs text-gray-500">{invoiceModal.branchName || 'Main Branch'}</p>
              <p className="text-xs font-mono mt-1">{invoiceModal.invoiceNumber}</p>
            </div>
            <div className="text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Booking Code</span>
                <span className="font-mono font-semibold">{invoiceModal.bookingCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Customer</span>
                <span>{invoiceModal.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Plate</span>
                <span className="font-mono">{invoiceModal.plateNumber || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Schedule</span>
                <span>
                  {invoiceModal.date} {invoiceModal.time}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Washer</span>
                <span>{invoiceModal.staffName || 'Unassigned'}</span>
              </div>
            </div>
            <div className="border-t border-b py-3 text-sm space-y-1">
              <div className="flex justify-between font-medium">
                <span>{invoiceModal.service}</span>
                <span>${(invoiceModal.subtotal ?? invoiceModal.price).toFixed(2)}</span>
              </div>
              {(invoiceModal.addons ?? []).map((ad, i) => (
                <div key={i} className="flex justify-between text-xs text-gray-600 pl-2">
                  <span>+ {ad.name}</span>
                  <span>${Number(ad.price).toFixed(2)}</span>
                </div>
              ))}
              {(invoiceModal.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Discount</span>
                  <span>-${(invoiceModal.discountAmount ?? 0).toFixed(2)}</span>
                </div>
              )}
              {(invoiceModal.taxAmount ?? 0) > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>Tax</span>
                  <span>${(invoiceModal.taxAmount ?? 0).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-base pt-2">
                <span>TOTAL ({invoiceModal.paymentStatus.toUpperCase()})</span>
                <span>${invoiceModal.price.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex gap-2 print:hidden">
              <button
                onClick={() => window.print()}
                className="flex-1 flex items-center justify-center bg-blue-600 text-white py-2 rounded-lg"
              >
                <Printer className="h-4 w-4 mr-2" /> Print Receipt
              </button>
              <button
                onClick={() => setInvoiceModal(null)}
                className="flex-1 bg-gray-200 text-gray-800 py-2 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {paymentLinkInfo && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Online Payment Link ({paymentLinkInfo.code})</h3>
            <p className="text-xs text-gray-600">
              Share this link with the customer for automatic QRIS / Virtual Account / Card payment:
            </p>
            <input
              type="text"
              readOnly
              value={paymentLinkInfo.url}
              className="w-full border rounded p-2 text-xs font-mono bg-gray-50"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(paymentLinkInfo.url);
                }}
                className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm"
              >
                Copy Link
              </button>
              <button
                onClick={() => setPaymentLinkInfo(null)}
                className="flex-1 bg-gray-200 text-gray-800 py-2 rounded-lg text-sm"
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
