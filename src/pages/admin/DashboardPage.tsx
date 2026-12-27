import { useEffect, useState } from 'react';
import { Calendar, DollarSign, TrendingUp, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface DashboardData {
  stats: {
    dailyRevenue: number;
    totalCustomers: number;
    appointmentsToday: number;
    pendingAppointments: number;
  };
  weeklyRevenue: Array<{ name: string; revenue: number }>;
  recentActivity: Array<{
    id: number;
    customerName: string;
    service: string;
    price: number;
    status: string;
    date: string;
    time: string;
  }>;
}

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    fetch('/api/dashboard', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DashboardData | null) => {
        if (d) setData(d);
      })
      .catch(() => {});
  }, []);

  const stats = data?.stats ?? {
    dailyRevenue: 0,
    totalCustomers: 0,
    appointmentsToday: 0,
    pendingAppointments: 0,
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-800">Dashboard</h1>

      <div className="grid grid-cols-4 gap-6">
        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Daily Revenue</p>
              <p className="text-2xl font-bold text-gray-800">
                ${stats.dailyRevenue.toFixed(2)}
              </p>
            </div>
            <DollarSign className="h-8 w-8 text-green-500" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Total Customers</p>
              <p className="text-2xl font-bold text-gray-800">{stats.totalCustomers}</p>
            </div>
            <Users className="h-8 w-8 text-blue-500" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Appointments Today</p>
              <p className="text-2xl font-bold text-gray-800">{stats.appointmentsToday}</p>
            </div>
            <Calendar className="h-8 w-8 text-purple-500" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Pending</p>
              <p className="text-2xl font-bold text-gray-800">{stats.pendingAppointments}</p>
            </div>
            <TrendingUp className="h-8 w-8 text-orange-500" />
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow">
        <h2 className="text-lg font-semibold mb-4">Weekly Revenue</h2>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data?.weeklyRevenue ?? []}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="revenue" fill="#3B82F6" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow">
        <h2 className="text-lg font-semibold mb-4">Recent Activity</h2>
        <div className="space-y-4">
          {(data?.recentActivity ?? []).length === 0 ? (
            <p className="text-sm text-gray-500">No appointments yet.</p>
          ) : (
            data?.recentActivity.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2 border-b">
                <div>
                  <p className="font-medium">{item.customerName}</p>
                  <p className="text-sm text-gray-500">{item.service}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium">${item.price.toFixed(2)}</p>
                  <p className="text-sm text-gray-500">
                    {item.date} {item.time}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
