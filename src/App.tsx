import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, RequireAuth } from './context/AuthContext';
import { PublicLayout } from './layouts/PublicLayout';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const FacilitiesPage = lazy(() => import('./pages/FacilitiesPage').then((m) => ({ default: m.FacilitiesPage })));
const PricesPage = lazy(() => import('./pages/PricesPage').then((m) => ({ default: m.PricesPage })));
const BookPage = lazy(() => import('./pages/BookPage').then((m) => ({ default: m.BookPage })));
const TrackBookingPage = lazy(() => import('./pages/TrackBookingPage').then((m) => ({ default: m.TrackBookingPage })));
const PayBookingPage = lazy(() => import('./pages/PayBookingPage').then((m) => ({ default: m.PayBookingPage })));
const RegisterTenantPage = lazy(() => import('./pages/RegisterTenantPage').then((m) => ({ default: m.RegisterTenantPage })));

const AdminLayout = lazy(() => import('./layouts/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const LoginPage = lazy(() => import('./pages/admin/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('./pages/admin/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const PosPage = lazy(() => import('./pages/admin/PosPage').then((m) => ({ default: m.PosPage })));
const AppointmentsPage = lazy(() => import('./pages/admin/AppointmentsPage').then((m) => ({ default: m.AppointmentsPage })));
const CustomersPage = lazy(() => import('./pages/admin/CustomersPage').then((m) => ({ default: m.CustomersPage })));
const ServicesPage = lazy(() => import('./pages/admin/ServicesPage').then((m) => ({ default: m.ServicesPage })));
const StaffPage = lazy(() => import('./pages/admin/StaffPage').then((m) => ({ default: m.StaffPage })));
const InventoryPage = lazy(() => import('./pages/admin/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const FinancePage = lazy(() => import('./pages/admin/FinancePage').then((m) => ({ default: m.FinancePage })));
const PromosPage = lazy(() => import('./pages/admin/PromosPage').then((m) => ({ default: m.PromosPage })));
const ReportsPage = lazy(() => import('./pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const AnalyticsPage = lazy(() => import('./pages/admin/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const PredictionsPage = lazy(() => import('./pages/admin/PredictionsPage').then((m) => ({ default: m.PredictionsPage })));
const AuditLogsPage = lazy(() => import('./pages/admin/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function PageLoader() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/register" element={<RegisterTenantPage />} />
            <Route path="/admin/login" element={<LoginPage />} />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <AdminLayout />
                </RequireAuth>
              }
            >
              <Route
                index
                element={
                  <RequireAuth allowedRoles={['owner', 'manager', 'cashier']}>
                    <DashboardPage />
                  </RequireAuth>
                }
              />
              <Route
                path="pos"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager', 'cashier']}>
                    <PosPage />
                  </RequireAuth>
                }
              />
              <Route path="appointments" element={<AppointmentsPage />} />
              <Route
                path="customers"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager', 'cashier']}>
                    <CustomersPage />
                  </RequireAuth>
                }
              />
              <Route
                path="services"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <ServicesPage />
                  </RequireAuth>
                }
              />
              <Route
                path="staff"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <StaffPage />
                  </RequireAuth>
                }
              />
              <Route
                path="inventory"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <InventoryPage />
                  </RequireAuth>
                }
              />
              <Route
                path="finance"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <FinancePage />
                  </RequireAuth>
                }
              />
              <Route
                path="promos"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <PromosPage />
                  </RequireAuth>
                }
              />
              <Route
                path="reports"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <ReportsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="predictions"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager', 'cashier']}>
                    <PredictionsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="analytics"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager', 'cashier']}>
                    <AnalyticsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="audit-logs"
                element={
                  <RequireAuth allowedRoles={['owner', 'manager']}>
                    <AuditLogsPage />
                  </RequireAuth>
                }
              />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            <Route path="/" element={<PublicLayout />}>
              <Route index element={<HomePage />} />
              <Route path="facilities" element={<FacilitiesPage />} />
              <Route path="prices" element={<PricesPage />} />
              <Route path="book" element={<BookPage />} />
              <Route path="track" element={<TrackBookingPage />} />
              <Route path="pay/:bookingCode" element={<PayBookingPage />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
