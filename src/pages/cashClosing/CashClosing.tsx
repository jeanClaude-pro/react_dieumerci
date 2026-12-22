import { useAuth } from "../../hooks/useAuth";
import AdminClosings from "./AdminClosings";
import SupervisorClosing from "./SupervisorClosing";

/** One module, two screens: counting the cash, and reviewing the count. */
export default function CashClosing() {
  const { user } = useAuth();
  return user?.role === "admin" ? <AdminClosings /> : <SupervisorClosing />;
}
