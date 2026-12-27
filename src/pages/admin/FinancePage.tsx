import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Wallet } from 'lucide-react';

interface ExpenseItem {
  id: number;
  category: string;
  description: string;
  amount: number;
  expenseDate: string;
  branchName: string;
  actorEmail: string;
}

interface PnlSummary {
  grossRevenue: number;
  operationalExpenses: number;
  staffCommissions: number;
  netProfit: number;
}

export function FinancePage() {
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [pnl, setPnl] = useState<PnlSummary>({
    grossRevenue: 0,
    operationalExpenses: 0,
    staffCommissions: 0,
    netProfit: 0,
  });
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    category: 'supplies',
    description: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
  });

  const loadData = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page), limit: '15' });
    if (category !== 'all') qs.set('category', category);
    const [expRes, repRes] = await Promise.all([
      fetch(`/api/expenses?${qs.toString()}`, { credentials: 'include' }),
      fetch('/api/reports?range=month', { credentials: 'include' }),
    ]);
    if (expRes.ok) {
      const d = (await expRes.json()) as {
        expenses: ExpenseItem[];
        pagination: { totalPages: number };
      };
      setExpenses(d.expenses);
      setTotalPages(d.pagination.totalPages);
    }
    if (repRes.ok) {
      const r = (await repRes.json()) as { summary: PnlSummary };
      setPnl(r.summary);
    }
  }, [category, page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        category: form.category,
        description: form.description,
        amount: Number(form.amount),
        expenseDate: form.expenseDate,
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      setForm({ category: 'supplies', description: '', amount: '', expenseDate: new Date().toISOString().slice(0, 10) });
      await loadData();
    }
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/expenses/${id}`, { method: 'DELETE', credentials: 'include' });
    if (res.ok) await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <Wallet className="h-6 w-6 mr-2 text-blue-600" />
          Finance &amp; Profit / Loss (30 Days)
        </h1>
        <button
          onClick={() => setShowAdd(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 flex items-center"
        >
          <Plus className="h-4 w-4 mr-1" /> Add Expense
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg shadow p-5">
          <p className="text-sm text-gray-500">Paid Gross Revenue</p>
          <p className="text-2xl font-bold text-green-600 mt-1">${pnl.grossRevenue.toFixed(2)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-5">
          <p className="text-sm text-gray-500">Operational Expenses</p>
          <p className="text-2xl font-bold text-red-600 mt-1">${pnl.operationalExpenses.toFixed(2)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-5">
          <p className="text-sm text-gray-500">Staff Commissions</p>
          <p className="text-2xl font-bold text-amber-600 mt-1">${pnl.staffCommissions.toFixed(2)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-5">
          <p className="text-sm text-gray-500">Net Profit</p>
          <p className={`text-2xl font-bold mt-1 ${pnl.netProfit >= 0 ? 'text-blue-600' : 'text-red-700'}`}>
            ${pnl.netProfit.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="bg-white p-4 rounded-lg shadow flex gap-3 items-center">
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="border rounded-lg px-3 py-2 text-sm"
        >
          <option value="all">All Categories</option>
          <option value="supplies">Supplies</option>
          <option value="utilities">Utilities</option>
          <option value="rent">Rent</option>
          <option value="payroll">Payroll</option>
          <option value="maintenance">Maintenance</option>
          <option value="marketing">Marketing</option>
          <option value="other">Other</option>
        </select>
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Date</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Category</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Description</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Branch</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Amount</th>
              <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {expenses.map((ex) => (
              <tr key={ex.id}>
                <td className="px-4 py-3">{ex.expenseDate}</td>
                <td className="px-4 py-3 uppercase text-xs font-semibold">{ex.category}</td>
                <td className="px-4 py-3">{ex.description}</td>
                <td className="px-4 py-3 text-gray-500">{ex.branchName}</td>
                <td className="px-4 py-3 font-semibold text-red-600">${ex.amount.toFixed(2)}</td>
                <td className="px-4 py-3">
                  <button onClick={() => void handleDelete(ex.id)} className="text-gray-400 hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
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

      {showAdd && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <form onSubmit={handleAdd} className="bg-white rounded-lg p-6 w-full max-w-md space-y-3">
            <h2 className="text-xl font-bold">Add Operational Expense</h2>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full border rounded p-2"
            >
              <option value="supplies">Supplies</option>
              <option value="utilities">Utilities</option>
              <option value="rent">Rent</option>
              <option value="payroll">Payroll</option>
              <option value="maintenance">Maintenance</option>
              <option value="marketing">Marketing</option>
              <option value="other">Other</option>
            </select>
            <input
              type="text"
              required
              placeholder="Description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full border rounded p-2"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="Amount"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="border rounded p-2"
              />
              <input
                type="date"
                required
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                className="border rounded p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 bg-gray-200 rounded">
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
