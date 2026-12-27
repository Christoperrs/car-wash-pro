import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface PredictionsData {
  forecast: Array<{
    date: string;
    dayName: string;
    predictedRevenue: number;
    predictedOrders: number;
  }>;
  totalProjectedRevenue: number;
  totalProjectedOrders: number;
}

export function PredictionsPage() {
  const [data, setData] = useState<PredictionsData | null>(null);

  useEffect(() => {
    fetch('/api/predictions', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PredictionsData | null) => {
        if (d) setData(d);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-800">Predictions &amp; Demand Forecast</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-gray-500">Projected Next 7 Days Revenue</p>
          <p className="text-3xl font-bold text-blue-600 mt-1">
            ${(data?.totalProjectedRevenue ?? 0).toFixed(2)}
          </p>
        </div>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-sm text-gray-500">Projected Next 7 Days Orders</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">
            {data?.totalProjectedOrders ?? 0} vehicles
          </p>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-4">7-Day Revenue Forecast</h2>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.forecast ?? []}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="dayName" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="predictedRevenue" fill="#6366F1" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
