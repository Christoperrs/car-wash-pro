import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface AnalyticsData {
  vehicleDistribution: Array<{ name: string; count: number }>;
  peakHours: Array<{ hour: string; bookings: number }>;
  paymentMethods: Array<{ method: string; count: number; total: number }>;
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);

  useEffect(() => {
    fetch('/api/analytics', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AnalyticsData | null) => {
        if (d) setData(d);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-800">Analytics</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-lg font-semibold mb-4">Bookings by Peak Hours</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.peakHours ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="hour" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="bookings" fill="#3B82F6" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-lg font-semibold mb-4">Vehicle Type Distribution</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.vehicleDistribution ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#10B981" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-4">Paid Revenue by Payment Method</h2>
        {(data?.paymentMethods ?? []).length === 0 ? (
          <p className="text-sm text-gray-500">No completed payments recorded yet.</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {data?.paymentMethods.map((pm) => (
              <div key={pm.method} className="border rounded-lg p-4">
                <p className="text-xs uppercase text-gray-500">{pm.method}</p>
                <p className="text-xl font-bold text-gray-900 mt-1">${pm.total.toFixed(2)}</p>
                <p className="text-xs text-gray-500">{pm.count} transactions</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
