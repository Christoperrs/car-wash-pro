import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { exportToCsv } from '../../lib/csv';

interface ReportsData {
  summary: {
    grossRevenue: number;
    discounts: number;
    taxCollected: number;
    operationalExpenses: number;
    staffCommissions: number;
    netProfit: number;
    totalServices: number;
    avgOrderValue: number;
    newCustomers: number;
  };
  revenueSeries: Array<{ date: string; revenue: number }>;
  popularServices: Array<{ name: string; orders: number; revenue: number }>;
  expenseBreakdown: Array<{ category: string; count: number; total: number }>;
}

export function ReportsPage() {
  const [range, setRange] = useState('week');
  const [data, setData] = useState<ReportsData | null>(null);

  useEffect(() => {
    fetch(`/api/reports?range=${range}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ReportsData | null) => {
        if (d) setData(d);
      })
      .catch(() => {});
  }, [range]);

  const handleExport = () => {
    const s = data?.summary;
    const rows: unknown[][] = [
      ['Section', 'Label', 'Orders/Count', 'Amount'],
      ['P&L', 'Gross Paid Revenue', '', s?.grossRevenue?.toFixed(2) ?? '0.00'],
      ['P&L', 'Discounts Given', '', s?.discounts?.toFixed(2) ?? '0.00'],
      ['P&L', 'Tax Collected', '', s?.taxCollected?.toFixed(2) ?? '0.00'],
      ['P&L', 'Operational Expenses', '', s?.operationalExpenses?.toFixed(2) ?? '0.00'],
      ['P&L', 'Staff Commissions', '', s?.staffCommissions?.toFixed(2) ?? '0.00'],
      ['P&L', 'Net Profit', '', s?.netProfit?.toFixed(2) ?? '0.00'],
      ...(data?.popularServices ?? []).map((svc) => ['Service', svc.name, svc.orders, svc.revenue.toFixed(2)]),
      ...(data?.expenseBreakdown ?? []).map((ex) => ['Expense', ex.category, ex.count, ex.total.toFixed(2)]),
    ];
    exportToCsv(`car-wash-pnl-report-${range}.csv`, rows);
  };

  const s = data?.summary ?? {
    grossRevenue: 0,
    discounts: 0,
    taxCollected: 0,
    operationalExpenses: 0,
    staffCommissions: 0,
    netProfit: 0,
    totalServices: 0,
    avgOrderValue: 0,
    newCustomers: 0,
  };

  const pnlCards = [
    { title: 'Paid Gross Revenue', value: `$${s.grossRevenue.toFixed(2)}`, cls: 'text-green-600' },
    { title: 'Operational Expenses', value: `$${s.operationalExpenses.toFixed(2)}`, cls: 'text-red-600' },
    { title: 'Staff Commissions', value: `$${s.staffCommissions.toFixed(2)}`, cls: 'text-amber-600' },
    {
      title: 'Net Profit',
      value: `$${s.netProfit.toFixed(2)}`,
      cls: s.netProfit >= 0 ? 'text-blue-600' : 'text-red-700',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Reports &amp; P&amp;L Statement</h1>
        <div className="flex space-x-3">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="border rounded-lg px-4 py-2 text-sm"
          >
            <option value="week">Last 7 Days</option>
            <option value="month">Last 30 Days</option>
            <option value="year">Last Year</option>
          </select>
          <button
            onClick={handleExport}
            className="flex items-center bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
          >
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
        {pnlCards.map((c, idx) => (
          <div key={idx} className="bg-white rounded-lg shadow p-5">
            <h3 className="text-sm text-gray-500">{c.title}</h3>
            <p className={`mt-2 text-2xl font-bold ${c.cls}`}>{c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500">Total Services</p>
          <p className="text-xl font-semibold">{s.totalServices}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500">Avg Order Value</p>
          <p className="text-xl font-semibold">${s.avgOrderValue.toFixed(2)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500">Discounts Given</p>
          <p className="text-xl font-semibold">${s.discounts.toFixed(2)}</p>
        </div>
        <div className="bg-white rounded-lg shadow p-4">
          <p className="text-xs text-gray-500">New Customers</p>
          <p className="text-xl font-semibold">{s.newCustomers}</p>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-6">Revenue Over Time</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.revenueSeries ?? []}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="revenue" fill="#3B82F6" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold">Popular Services</h2>
          </div>
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Service</th>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Orders</th>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {(data?.popularServices ?? []).map((svc, idx) => (
                <tr key={idx}>
                  <td className="px-4 py-3 font-medium">{svc.name}</td>
                  <td className="px-4 py-3">{svc.orders}</td>
                  <td className="px-4 py-3">${svc.revenue.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="text-lg font-semibold">Expense Breakdown</h2>
          </div>
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Category</th>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Entries</th>
                <th className="px-4 py-3 text-left text-xs uppercase text-gray-500">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {(data?.expenseBreakdown ?? []).length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-gray-500">
                    No expenses in this period.
                  </td>
                </tr>
              ) : (
                data?.expenseBreakdown.map((ex, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3 uppercase font-medium">{ex.category}</td>
                    <td className="px-4 py-3">{ex.count}</td>
                    <td className="px-4 py-3 text-red-600 font-medium">${ex.total.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
