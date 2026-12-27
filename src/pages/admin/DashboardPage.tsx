import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Calendar, DollarSign, TrendingUp, Users, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface DashboardData {
  stats: {
    dailyRevenue: number;
    totalCustomers: number;
    appointmentsToday: number;
    pendingAppointments: number;
    activeQueueCount: number;
    lowStockCount: number;
    monthlyExpenses: number;
    netProfitToday: number;
  };
  weeklyRevenue: Array<{ name: string; revenue: number }>;
  recentActivity: Array<{
    id: number;
    bookingCode: string;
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
    activeQueueCount: 0,
    lowStockCount: 0,
    monthlyExpenses: 0,
    netProfitToday: 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-800">Dashboard</h1>
        <Link
          to="/admin/pos"
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          + Walk-In POS
        </Link>
      </div>

      {stats.lowStockCount > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-center justify-between text-sm text-red-800">
          <div className="flex items-center">
            <AlertTriangle className="h-5 w-5 mr-2 text-red-600" />
            <span>
              <strong>{stats.lowStockCount}</strong> inventory consumable item(s) are at or below
              minimum stock level.
            </span>
          </div>
          <Link to="/admin/inventory" className="font-semibold underline">
            Restock Now
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Daily Revenue</p>
              <p className="text-2xl font-bold text-gray-800">${stats.dailyRevenue.toFixed(2)}</p>
            </div>
            <DollarSign className="h-8 w-8 text-green-500" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Net Profit Today</p>
              <p
                className={`text-2xl font-bold ${
                  stats.netProfitToday >= 0 ? 'text-blue-600' : 'text-red-600'
                }`}
              >
                ${stats.netProfitToday.toFixed(2)}
              </p>
            </div>
            <TrendingUp className="h-8 w-8 text-blue-500" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Monthly Expenses</p>
              <p className="text-2xl font-bold text-red-600">${stats.monthlyExpenses.toFixed(2)}</p>
            </div>
            <Wallet className="h-8 w-8 text-red-400" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-gray-500">Active Queue / Today</p>
              <p className="text-2xl font-bold text-gray-800">
                {stats.activeQueueCount} / {stats.appointmentsToday}
              </p>
            </div>
            <Calendar className="h-8 w-8 text-purple-500" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <p className="text-xs text-gray-500 uppercase">Total Customers</p>
            <p className="text-xl font-bold text-gray-800">{stats.totalCustomers}</p>
          </div>
          <Users className="h-6 w-6 text-blue-500" />
        </div>
        <div className="bg-white p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <p className="text-xs text-gray-500 uppercase">Pending Bookings</p>
            <p className="text-xl font-bold text-amber-600">{stats.pendingAppointments}</p>
          </div>
          <Calendar className="h-6 w-6 text-amber-500" />
        </div>
        <div className="bg-white p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <p className="text-xs text-gray-500 uppercase">Low Stock Alerts</p>
            <p className={`text-xl font-bold ${stats.lowStockCount > 0 ? 'text-red-600' : 'text-green-600'}`}>
              {stats.lowStockCount}
            </p>
          </div>
          <AlertTriangle className={`h-6 w-6 ${stats.lowStockCount > 0 ? 'text-red-500' : 'text-green-500'}`} />
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow">
        <h2 className="text-lg font-semibold mb-4">Weekly Revenue</h2>
        <div className="h-72">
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
        <div className="space-y-3">
          {(data?.recentActivity ?? []).length === 0 ? (
            <p className="text-sm text-gray-500">No appointments yet.</p>
          ) : (
            data?.recentActivity.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2 border-b">
                <div>
                  <p className="font-medium">
                    {item.customerName}{' '}
                    <span className="text-xs font-mono text-gray-400">{item.bookingCode}</span>
                  </p>
                  <p className="text-sm text-gray-500">
                    {item.service} • <span className="uppercase text-xs">{item.status}</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-medium">${item.price.toFixed(2)}</p>
                  <p className="text-xs text-gray-500">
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
