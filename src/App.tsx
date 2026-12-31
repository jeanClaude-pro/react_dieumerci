import { Fragment, lazy, Suspense, useEffect, useRef } from "react";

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
import { RequireModule } from "./components/RequireModule";
import { hasModule } from "./access/access";
import { useAuth } from "./hooks/useAuth";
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
const CashClosing = lazy(() => import("./pages/cashClosing/CashClosing"));
const SaleEditApprovals = lazy(() => import("./pages/admin/SaleEditApprovals"));
const ReceiptScannerPage = lazy(() => import("./components/ReceiptScannerPage"));
const ReceiptSettings = lazy(() => import("./pages/admin/ReceiptSettings"));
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

/** A receipt opened from the history itself: the page starts again at that receipt. */
function Linked({ children }: { children: React.ReactNode }) {
  return <Fragment key={useLocation().key}>{children}</Fragment>;
}

/** For some users the cash closing is the only report. */
function ReportsRoute() {
  const { user } = useAuth();
  if (!hasModule(user, "/reports") && hasModule(user, "/reports/cash-closing")) return <Navigate to="/reports/cash-closing" replace />;
  return <RequireModule module="/reports"><Analytics /></RequireModule>;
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
                      <RequireModule module="/products"><Products /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/new-sale"
                  element={
                    <RequireAuth>
                      <RequireModule module="/"><NewSale /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/entry"
                  element={
                    <RequireAuth>
                      <RequireModule module="/entry"><Entry /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/entryhistory"
                  element={
                    <RequireAuth>
                      <RequireModule module="/entryhistory"><Linked><EntryHistory /></Linked></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/rate"
                  element={
                    <RequireAuth>
                      <RequireModule module="/rate"><Rate /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/sortie"
                  element={
                    <RequireAuth>
                      <RequireModule module="/sortie"><Sortie /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/sortiehistory"
                  element={
                    <RequireAuth>
                      <RequireModule module="/sortiehistory"><Linked><SortieHistory /></Linked></RequireModule>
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
                      <RequireModule module="/sales"><Linked><SalesHistory /></Linked></RequireModule>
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
                  element={<RequireAuth><RequireModule module="/reports/cash-closing"><CashClosing /></RequireModule></RequireAuth>}
                />
                <Route
                  path="/customers"
                  element={
                    <RequireAuth>
                      <RequireModule module="/customers"><Customers /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/payment-approval"
                  element={
                    <RequireAuth>
                      <RequireModule module="/payment-approval"><ReceiptScannerPage key="approve" mode="approve" /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/payment-verification"
                  element={
                    <RequireAuth>
                      <RequireModule module="/payment-verification"><ReceiptScannerPage key="verify" mode="verify" /></RequireModule>
                    </RequireAuth>
                  }
                />
                <Route
                  path="/admin/receipts"
                  element={<RequireAuth><RequireRole roles={["admin"]}><ReceiptSettings /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/dashboard"
                  element={<RequireAuth><RequireRole roles={["admin"]}><Dashboard /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/remboursements"
                  element={<RequireAuth><RequireModule module="/remboursements"><Remboursements /></RequireModule></RequireAuth>}
                />
                <Route
                  path="/admin/sale-edit-approvals"
                  element={<RequireAuth><RequireRole roles={["admin"]}><SaleEditApprovals /></RequireRole></RequireAuth>}
                />
                <Route
                  path="/admin"
                  element={
                    <RequireAuth>
                      <RequireRole roles={["admin"]}><AdminPanel /></RequireRole>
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
                {/* Its former page: the scan is now in the histories. */}
                <Route path="/receipt-search" element={<Navigate to="/sales" replace />} />
                <Route path="/login" element={<LoginRoute />} />
              </Routes></Suspense>
        </AppLayout>
      </Router>
    </AuthProvider>
  );
}
