import React, { useCallback, useEffect, useState } from 'react';
import { Phone, Trash2, UserCheck } from 'lucide-react';

interface StaffMember {
  id: number;
  name: string;
  phone: string;
  role: string;
  active: boolean;
}

export function StaffPage() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', role: 'Washer' });

  const loadStaff = useCallback(async () => {
    const res = await fetch('/api/staff', { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as { staff: StaffMember[] };
      setStaff(data.staff);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowModal(false);
      setForm({ name: '', phone: '', role: 'Washer' });
      await loadStaff();
    }
  };

  const toggleActive = async (m: StaffMember) => {
    const res = await fetch(`/api/staff/${m.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ active: !m.active }),
    });
    if (res.ok) {
      setStaff((prev) => prev.map((s) => (s.id === m.id ? { ...s, active: !s.active } : s)));
    }
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/staff/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.ok) {
      setStaff((prev) => prev.filter((s) => s.id !== id));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Staff &amp; Washers</h1>
        <button
          onClick={() => setShowModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          Add Staff
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {staff.map((m) => (
          <div key={m.id} className="bg-white rounded-lg shadow p-6 space-y-4">
            <div className="flex justify-between items-start">
              <div className="flex items-center">
                <UserCheck className="h-6 w-6 text-blue-600 mr-2" />
                <div>
                  <h3 className="text-lg font-semibold text-gray-900">{m.name}</h3>
                  <p className="text-sm text-gray-500">{m.role}</p>
                </div>
              </div>
              <button
                onClick={() => void handleDelete(m.id)}
                className="text-gray-400 hover:text-red-600"
                title="Remove Staff"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center text-sm text-gray-600">
              <Phone className="h-4 w-4 mr-2 text-gray-400" />
              <span>{m.phone || '-'}</span>
            </div>
            <label className="flex items-center cursor-pointer pt-2 border-t">
              <input
                type="checkbox"
                checked={m.active}
                onChange={() => void toggleActive(m)}
                className="rounded border-gray-300 text-blue-600"
              />
              <span className="ml-2 text-sm text-gray-600">
                {m.active ? 'Active / On Duty' : 'Inactive'}
              </span>
            </label>
          </div>
        ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleAdd} className="bg-white rounded-lg p-6 w-full max-w-md space-y-4">
            <h2 className="text-xl font-bold">Add Staff Member</h2>
            <input
              type="text"
              placeholder="Full Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full border rounded p-2"
            />
            <input
              type="tel"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full border rounded p-2"
            />
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full border rounded p-2"
            >
              <option value="Washer">Washer</option>
              <option value="Lead Detailer">Lead Detailer</option>
              <option value="Cashier">Cashier</option>
            </select>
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
