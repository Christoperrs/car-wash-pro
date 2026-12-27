import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface ReportsData {
  summary: {
    totalRevenue: number;
    totalServices: number;
    avgOrderValue: number;
    newCustomers: number;
  };
  revenueSeries: Array<{ date: string; revenue: number }>;
  popularServices: Array<{ name: string; orders: number; revenue: number }>;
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
    const rows = [
      ['Service', 'Orders', 'Revenue'],
      ...(data?.popularServices ?? []).map((s) => [s.name, String(s.orders), s.revenue.toFixed(2)]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `car-wash-report-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const s = data?.summary ?? {
    totalRevenue: 0,
    totalServices: 0,
    avgOrderValue: 0,
    newCustomers: 0,
  };

  const cards = [
    { title: 'Total Revenue', value: `$${s.totalRevenue.toFixed(2)}` },
    { title: 'Total Services', value: String(s.totalServices) },
    { title: 'Average Order Value', value: `$${s.avgOrderValue.toFixed(2)}` },
    { title: 'New Customers', value: String(s.newCustomers) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Reports</h1>
        <div className="flex space-x-4">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="border rounded-lg px-4 py-2"
          >
            <option value="week">Last 7 Days</option>
            <option value="month">Last 30 Days</option>
            <option value="year">Last Year</option>
          </select>
          <button
            onClick={handleExport}
            className="flex items-center bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
          >
            <Download className="h-5 w-5 mr-2" />
            Export
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-6">
        {cards.map((c, idx) => (
          <div key={idx} className="bg-white rounded-lg shadow p-6">
            <h3 className="text-sm text-gray-500">{c.title}</h3>
            <div className="mt-2 flex items-baseline">
              <p className="text-2xl font-semibold text-gray-900">{c.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-6">Revenue Over Time</h2>
        <div className="h-80">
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

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-200">
          <h2 className="text-lg font-semibold">Popular Services</h2>
        </div>
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Service
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Orders
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Revenue
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {(data?.popularServices ?? []).map((svc, idx) => (
              <tr key={idx}>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-sm font-medium text-gray-900">{svc.name}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-sm text-gray-900">{svc.orders}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-sm text-gray-900">${svc.revenue.toFixed(2)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
