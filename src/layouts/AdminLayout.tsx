import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Calendar,
  Car,
  FileText,
  LayoutDashboard,
  LogOut,
  Receipt,
  Settings,
  ShieldAlert,
  Tag,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth, type UserRole } from '../context/AuthContext';

interface NavItem {
  path: string;
  icon: typeof LayoutDashboard;
  label: string;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { path: '/admin', icon: LayoutDashboard, label: 'Dashboard', roles: ['owner', 'manager', 'cashier'] },
  { path: '/admin/pos', icon: Receipt, label: 'POS Checkout', roles: ['owner', 'manager', 'cashier'] },
  { path: '/admin/appointments', icon: Calendar, label: 'Appointments', roles: ['owner', 'manager', 'cashier', 'washer'] },
  { path: '/admin/customers', icon: Users, label: 'Customers', roles: ['owner', 'manager', 'cashier'] },
  { path: '/admin/services', icon: Car, label: 'Services', roles: ['owner', 'manager'] },
  { path: '/admin/staff', icon: UserCheck, label: 'Staff', roles: ['owner', 'manager'] },
  { path: '/admin/inventory', icon: Boxes, label: 'Inventory', roles: ['owner', 'manager'] },
  { path: '/admin/finance', icon: Wallet, label: 'Finance & P&L', roles: ['owner', 'manager'] },
  { path: '/admin/promos', icon: Tag, label: 'Promos', roles: ['owner', 'manager'] },
  { path: '/admin/reports', icon: FileText, label: 'Reports', roles: ['owner', 'manager'] },
  { path: '/admin/predictions', icon: TrendingUp, label: 'Predictions', roles: ['owner', 'manager', 'cashier'] },
  { path: '/admin/analytics', icon: BarChart3, label: 'Analytics', roles: ['owner', 'manager', 'cashier'] },
  { path: '/admin/audit-logs', icon: ShieldAlert, label: 'Audit Logs', roles: ['owner', 'manager'] },
  { path: '/admin/settings', icon: Settings, label: 'Settings', roles: ['owner', 'manager', 'cashier', 'washer'] },
];

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, tenant, signOut } = useAuth();

  const visibleNav = NAV_ITEMS.filter((item) => (user ? item.roles.includes(user.role) : false));

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate('/admin/login');
    } catch (err) {
      console.error('Error signing out:', err);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 flex">
      <aside className="w-64 bg-white shadow-lg flex flex-col">
        <div className="p-4 border-b">
          <h1 className="text-xl font-bold text-blue-600 truncate">
            {tenant?.name || 'ProWash Admin'}
          </h1>
          <div className="flex items-center gap-2 mt-2">
            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
              {tenant?.plan || 'pro'} {tenant?.status === 'trial' ? '• trial' : ''}
            </span>
            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
              {user?.role || 'staff'}
            </span>
          </div>
          {user && <p className="text-xs text-gray-500 mt-1 truncate">{user.email}</p>}
        </div>

        <nav className="mt-2 flex-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex items-center px-6 py-2.5 text-sm text-gray-700 hover:bg-blue-50 hover:text-blue-600 ${
                  active ? 'bg-blue-50 text-blue-600 border-r-4 border-blue-600 font-medium' : ''
                }`}
              >
                <Icon className="w-4 h-4 mr-3" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t p-2">
          <button
            onClick={handleSignOut}
            className="w-full flex items-center px-4 py-2.5 text-sm text-gray-700 hover:bg-red-50 hover:text-red-600 rounded"
          >
            <LogOut className="w-4 h-4 mr-3" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 overflow-x-hidden">
        {user?.mustChangePassword && (
          <div className="mb-4 bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-lg flex items-center justify-between">
            <div className="flex items-center text-sm">
              <AlertTriangle className="h-5 w-5 mr-2 text-amber-600 flex-shrink-0" />
              <span>
                Security notice: You are using a default password. Please change it immediately to
                secure your workspace.
              </span>
            </div>
            <Link
              to="/admin/settings"
              className="text-sm font-semibold text-amber-800 underline ml-4 whitespace-nowrap"
            >
              Change Password
            </Link>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
