import React, { useCallback, useEffect, useState } from 'react';
import { Phone, Trash2, UserCheck } from 'lucide-react';

interface StaffMember {
  id: number;
  name: string;
  phone: string;
  role: string;
  active: boolean;
  branchId: number | null;
  branchName: string;
  commissionRate: number;
  baseSalary: number;
  mtdJobs: number;
  mtdCommission: number;
}

interface BranchOption {
  id: number;
  name: string;
}

export function StaffPage() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    role: 'Washer',
    branchId: '',
    commissionRate: '10',
    baseSalary: '0',
  });

  const loadData = useCallback(async () => {
    const [stRes, brRes] = await Promise.all([
      fetch('/api/staff', { credentials: 'include' }),
      fetch('/api/branches?all=true', { credentials: 'include' }),
    ]);
    if (stRes.ok) {
      const data = (await stRes.json()) as { staff: StaffMember[] };
      setStaff(data.staff);
    }
    if (brRes.ok) {
      const b = (await brRes.json()) as { branches: BranchOption[] };
      setBranches(b.branches);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      phone: '',
      role: 'Washer',
      branchId: branches[0] ? String(branches[0].id) : '',
      commissionRate: '10',
      baseSalary: '0',
    });
    setShowModal(true);
  };

  const openEdit = (m: StaffMember) => {
    setEditing(m);
    setForm({
      name: m.name,
      phone: m.phone,
      role: m.role,
      branchId: m.branchId ? String(m.branchId) : '',
      commissionRate: String(m.commissionRate ?? 10),
      baseSalary: String(m.baseSalary ?? 0),
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editing ? `/api/staff/${editing.id}` : '/api/staff';
    const method = editing ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name: form.name,
        phone: form.phone,
        role: form.role,
        branchId: form.branchId ? Number(form.branchId) : null,
        commissionRate: Number(form.commissionRate),
        baseSalary: Number(form.baseSalary),
      }),
    });
    if (res.ok) {
      setShowModal(false);
      await loadData();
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
        <h1 className="text-2xl font-bold text-gray-800">Staff, Washers &amp; Commissions</h1>
        <button
          onClick={openAdd}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          Add Staff
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {staff.map((m) => (
          <div key={m.id} className="bg-white rounded-lg shadow p-6 space-y-3">
            <div className="flex justify-between items-start">
              <div className="flex items-center">
                <UserCheck className="h-6 w-6 text-blue-600 mr-2" />
                <div>
                  <h3 className="text-lg font-semibold text-gray-900">{m.name}</h3>
                  <p className="text-xs text-gray-500">
                    {m.role} • {m.branchName}
                  </p>
                </div>
              </div>
              <div className="flex space-x-2">
                <button onClick={() => openEdit(m)} className="text-xs text-blue-600 hover:underline">
                  Edit
                </button>
                <button
                  onClick={() => void handleDelete(m.id)}
                  className="text-gray-400 hover:text-red-600"
                  title="Remove Staff"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center text-sm text-gray-600">
              <Phone className="h-4 w-4 mr-2 text-gray-400" />
              <span>{m.phone || '-'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 bg-gray-50 rounded p-3 text-xs">
              <div>
                <p className="text-gray-500">Commission Rate</p>
                <p className="font-semibold text-gray-900">{m.commissionRate}%</p>
              </div>
              <div>
                <p className="text-gray-500">Base Salary</p>
                <p className="font-semibold text-gray-900">${m.baseSalary.toFixed(2)}</p>
              </div>
              <div>
                <p className="text-gray-500">MTD Completed</p>
                <p className="font-semibold text-blue-600">{m.mtdJobs} cars</p>
              </div>
              <div>
                <p className="text-gray-500">MTD Earned</p>
                <p className="font-semibold text-green-600">${m.mtdCommission.toFixed(2)}</p>
              </div>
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
          <form onSubmit={handleSubmit} className="bg-white rounded-lg p-6 w-full max-w-md space-y-3">
            <h2 className="text-xl font-bold">{editing ? 'Edit Staff Member' : 'Add Staff Member'}</h2>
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
            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="border rounded p-2"
              >
                <option value="Washer">Washer</option>
                <option value="Lead Detailer">Lead Detailer</option>
                <option value="Cashier">Cashier</option>
              </select>
              <select
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="border rounded p-2"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-gray-500">Commission Rate (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={form.commissionRate}
                  onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
                  className="w-full border rounded p-2"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">Base Salary ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.baseSalary}
                  onChange={(e) => setForm({ ...form, baseSalary: e.target.value })}
                  className="w-full border rounded p-2"
                />
              </div>
            </div>
            <div className="flex justify-end space-x-2 pt-2">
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
