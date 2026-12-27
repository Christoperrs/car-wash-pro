import { Link, Outlet, useLocation } from 'react-router-dom';
import { Car } from 'lucide-react';

export function PublicLayout() {
  const location = useLocation();
  const navItems = [
    { path: '/', label: 'Home' },
    { path: '/facilities', label: 'Our Facilities' },
    { path: '/prices', label: 'Price List' },
    { path: '/book', label: 'Book Now' },
    { path: '/track', label: 'Track Booking' },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <nav className="bg-white shadow-lg">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex justify-between h-16">
            <div className="flex items-center">
              <Car className="h-8 w-8 text-blue-600" />
              <span className="ml-2 text-xl font-bold text-blue-600">ProWash</span>
            </div>
            <div className="flex items-center space-x-6">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`px-3 py-2 rounded-md text-sm font-medium ${
                    location.pathname === item.path
                      ? 'text-blue-600'
                      : 'text-gray-700 hover:text-blue-600'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to="/register"
                className="px-3 py-1.5 rounded-md text-sm font-medium border border-blue-600 text-blue-600 hover:bg-blue-50"
              >
                For Business
              </Link>
              <Link
                to="/admin/login"
                className="px-3 py-1.5 rounded-md text-sm font-medium bg-blue-600 text-white hover:bg-blue-700"
              >
                Admin
              </Link>
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="bg-gray-800 text-white py-8">
        <div className="max-w-7xl mx-auto px-4">
          <div className="grid grid-cols-3 gap-8">
            <div>
              <h3 className="text-lg font-semibold mb-4">Contact Us</h3>
              <p>123 Wash Street</p>
              <p>City, State 12345</p>
              <p>Phone: (555) 123-4567</p>
            </div>
            <div>
              <h3 className="text-lg font-semibold mb-4">Hours</h3>
              <p>Monday - Friday: 7am - 8pm</p>
              <p>Saturday: 8am - 6pm</p>
              <p>Sunday: 9am - 5pm</p>
            </div>
            <div>
              <h3 className="text-lg font-semibold mb-4">SaaS Platform</h3>
              <div className="flex flex-col space-y-2 text-sm">
                <Link to="/register" className="hover:text-blue-400">
                  Start Free Trial
                </Link>
                <Link to="/admin/login" className="hover:text-blue-400">
                  Merchant Login
                </Link>
                <Link to="/track" className="hover:text-blue-400">
                  Track a Booking
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
