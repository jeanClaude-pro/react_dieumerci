import { lazy, Suspense, useEffect, useRef } from "react";

import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import Sidebar from "./components/Sidebar";
import Home from "./pages/Home";
import LoginPage from "./pages/login/page";
import MobileNavigation from "./components/MobileNavigation";
import { RequireAuth } from "./components/RequireAuth";
import { AuthProvider } from "./context/AuthProvider";
import { RequireRole } from "./components/RequireRole";
import { useAuth } from "./hooks/useAuth";
import { OWN_ACCOUNT_PATH } from "./config/navigation";
import { LoadingState } from "./components/ui/States";
import { useTranslation } from "react-i18next";
import ConnectivityBanner from "./components/ConnectivityBanner";
import NotificationRuntime from "./notifications/NotificationRuntime";

const Products = lazy(() => import("./pages/products/products"));
const SalesHistory = lazy(() => import("./pages/history/SalesHistory"));
const Analytics = lazy(() => import("./pages/analytics/Analytics"));
const Customers = lazy(() => import("./pages/customers/Customers"));
const NewSale = lazy(() => import("./pages/NewSale"));
const Sortie = lazy(() => import("./pages/Sortie"));
const SortieHistory = lazy(() => import("./pages/SortieHistory"));
const Rate = lazy(() => import("./pages/Rate"));
const Entry = lazy(() => import("./pages/Entry"));
const EntryHistory = lazy(() => import("./pages/EntryHistory"));
const AdminPanel = lazy(() => import("./pages/admin/AdminPanel"));
const MyAccount = lazy(() => import("./account/MyAccount"));
const CashClosing = lazy(() => import("./pages/cashClosing/CashClosing"));
const SaleEditApprovals = lazy(() => import("./pages/admin/SaleEditApprovals"));
const ReceiptScannerPage = lazy(() => import("./components/ReceiptScannerPage"));
const Remboursements = lazy(() => import("./pages/Remboursements"));
const Dashboard = lazy(() => import("./pages/dashboard/Dashboard"));
const AuditLog = lazy(() => import("./pages/audit/AuditLog"));
const NotificationsPage = lazy(() => import("./pages/notifications/NotificationsPage"));

function RouteLoading() {
  return <LoadingState page />;
}

function AppLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { t } = useTranslation();
  const isLogin = location.pathname === "/login";
  const mainRef = useRef<HTMLElement>(null);

  // <main> is the scroll container: start each screen at its top.
  useEffect(() => { mainRef.current?.scrollTo(0, 0); }, [location.pathname]);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">{t("nav.skipToContent")}</a>
      {!isLogin && <NotificationRuntime />}
      {!isLogin && <Sidebar />}
      <main ref={mainRef} id="main-content" tabIndex={-1} className={`app-main ${isLogin ? "app-login" : ""}`}>
        <div className="app-content">{children}</div>
      </main>
      {!isLogin && <MobileNavigation />}
    </div>
  );
}

/** Same address, two modules: the administrator's panel, or one's own account. */
function AdministrationRoute() {
  const { user } = useAuth();
  if (user?.role !== "admin" && user?.permissions?.includes(OWN_ACCOUNT_PATH)) return <MyAccount />;
  return <RequireRole roles={["admin"]}><AdminPanel /></RequireRole>;
}

/** The cashier supervisor's only report is the cash closing. */
function ReportsRoute() {
  const { user } = useAuth();
  if (user?.role === "cashier_supervisor") return <Navigate to="/reports/cash-closing" replace />;
  return <RequireRole roles={["admin"]}><Analytics /></RequireRole>;
}

function LoginRoute() {
  const { token, loading } = useAuth();
  if (loading) return null;
  return token ? <Navigate to="/" replace /> : <LoginPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastContainer position="top-right" autoClose={3000} newestOnTop />
      <ConnectivityBanner />

      <Router>
        <AppLayout>
          <Suspense fallback={<RouteLoading />}><Routes>
                <Route
                  path="/products"
                  element={
                    <RequireAuth>
                      <Products />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/new-sale"
                  element={
                    <RequireAuth>
                      <NewSale />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/entry"
                  element={
                    <RequireAuth>
                      <Entry />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/entryhistory"
                  element={
                    <RequireAuth>
                      <EntryHistory />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/rate"
                  element={
                    <RequireAuth>
                      <RequireRole roles={["admin", "manager"]}>
                        <Rate />
                      </RequireRole>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/sortie"
                  element={
                    <RequireAuth>
                      <Sortie />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/sortiehistory"
                  element={
                    <RequireAuth>
                      <SortieHistory />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/"
                  element={
                    <RequireAuth>
                      <Home />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/sales"
                  element={
                    <RequireAuth>
                      <SalesHistory />
                    </RequireAuth>
                  }
                />
                
                <Route
                  path="/reports"
                  element={
                    <RequireAuth>
                      <ReportsRoute />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/reports/cash-closing"
                  element={<RequireAuth><RequireRole roles={["admin", "cashier_supervisor"]}><CashClosing /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/customers"
                  element={
                    <RequireAuth>
                      <RequireRole roles={["admin"]}>
                        <Customers />
                      </RequireRole>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/payment-approval"
                  element={
                    <RequireAuth>
                      <RequireRole roles={["cashier_supervisor", "admin"]}>
                        <ReceiptScannerPage mode="approve" />
                      </RequireRole>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/payment-verification"
                  element={
                    <RequireAuth>
                      <RequireRole roles={["inventory_manager", "admin"]}>
                        <ReceiptScannerPage mode="verify" />
                      </RequireRole>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/dashboard"
                  element={<RequireAuth><RequireRole roles={["admin"]}><Dashboard /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/remboursements"
                  element={<RequireAuth><RequireRole roles={["admin"]}><Remboursements /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/admin/sale-edit-approvals"
                  element={<RequireAuth><RequireRole roles={["admin"]}><SaleEditApprovals /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/admin"
                  element={
                    <RequireAuth>
                      <AdministrationRoute />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/audit"
                  element={<RequireAuth><RequireRole roles={["admin"]}><AuditLog /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/notifications"
                  element={<RequireAuth><RequireRole roles={["admin"]}><NotificationsPage /></RequireRole></RequireAuth>}
                />
                <Route path="/login" element={<LoginRoute />} />
              </Routes></Suspense>
        </AppLayout>
      </Router>
    </AuthProvider>
  );
}
