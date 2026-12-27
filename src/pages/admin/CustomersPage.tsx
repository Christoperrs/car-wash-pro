import React, { useCallback, useEffect, useState } from 'react';
import { Award, Calendar, DollarSign, Mail, Phone, Search, User } from 'lucide-react';

interface Customer {
  id: number;
  name: string;
  email: string;
  phone: string;
  joinDate: string;
  totalSpent: number;
  lastVisit: string;
  visits: number;
  loyaltyPoints: number;
  membershipTier: 'Regular' | 'Silver' | 'Gold' | 'VIP';
}

export function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ name: '', email: '', phone: '' });

  const loadCustomers = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (search.trim()) params.set('q', search.trim());
    const res = await fetch(`/api/customers?${params.toString()}`, { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as {
        customers: Customer[];
        pagination?: { total: number; totalPages: number };
      };
      setCustomers(data.customers);
      if (data.pagination) {
        setTotal(data.pagination.total);
        setTotalPages(data.pagination.totalPages);
      }
    }
  }, [search, page]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', email: '', phone: '' });
    setShowModal(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({ name: c.name, email: c.email, phone: c.phone });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editing ? `/api/customers/${editing.id}` : '/api/customers';
    const method = editing ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowModal(false);
      await loadCustomers();
    }
  };

  const tierClass = (tier: Customer['membershipTier']) => {
    switch (tier) {
      case 'VIP':
        return 'bg-purple-100 text-purple-800';
      case 'Gold':
        return 'bg-amber-100 text-amber-800';
      case 'Silver':
        return 'bg-slate-200 text-slate-800';
      default:
        return 'bg-gray-100 text-gray-700';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Customers &amp; Loyalty CRM</h1>
          <p className="text-xs text-gray-500">{total} customers</p>
        </div>
        <button
          onClick={openAdd}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          Add Customer
        </button>
      </div>

      <div className="bg-white p-4 rounded-lg shadow">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
          <input
            type="text"
            placeholder="Search customers..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-10 w-full border rounded-lg p-2 text-sm"
          />
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Contact</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tier &amp; Points</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Join Date</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Total Spent</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Visits</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {customers.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center">
                    <User className="h-4 w-4 text-gray-400 mr-2" />
                    <div className="font-medium text-gray-900">{c.name}</div>
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-xs">
                  <div className="flex items-center mb-1">
                    <Mail className="h-3.5 w-3.5 text-gray-400 mr-1.5" />
                    {c.email}
                  </div>
                  <div className="flex items-center">
                    <Phone className="h-3.5 w-3.5 text-gray-400 mr-1.5" />
                    {c.phone}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-full ${tierClass(c.membershipTier)}`}>
                      <Award className="h-3 w-3 mr-1" />
                      {c.membershipTier || 'Regular'}
                    </span>
                    <span className="text-xs text-gray-600">{c.loyaltyPoints ?? 0} pts</span>
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-xs">
                  <div className="flex items-center">
                    <Calendar className="h-3.5 w-3.5 text-gray-400 mr-1.5" />
                    {c.joinDate}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex items-center font-medium">
                    <DollarSign className="h-3.5 w-3.5 text-gray-400 mr-0.5" />
                    {c.totalSpent.toFixed(2)}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{c.visits}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <button onClick={() => openEdit(c)} className="text-blue-600 hover:text-blue-900 font-medium">
                    Edit
                  </button>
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

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleSubmit} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
            <h2 className="text-xl font-bold">{editing ? 'Edit Customer' : 'Add Customer'}</h2>
            <input
              type="text"
              placeholder="Full Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="email"
              placeholder="Email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="tel"
              placeholder="Phone"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full border rounded p-2"
            />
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
