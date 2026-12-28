"use client";
import PrintSettings from "../../components/printing/PrintSettings";
import ResponsiveTable from "../../components/ui/ResponsiveTable";
import { EmptyState, LoadingState } from "../../components/ui/States";
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { useState, useEffect, useRef } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../hooks/useAuth";
import { serverUrl } from "../../utils/constants";
import { useTranslation } from "react-i18next";
import { formatDate } from "../../i18n/format";
import { roleLabel } from "../../i18n/nav";
import { serverMessage } from "../../i18n/serverMessages";
import {
  ArrowRightLeft,
  History,
  Users,
  UserPlus,
  Shield,
  Eye,
  EyeOff,
  Trash2,
  Edit3,
  Check,
  X,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Lock,
  ChevronDown,
  Store,
  BookOpen,
  Save,
  Pencil,
  KeyRound,
  IdCard,
  Phone,
} from "lucide-react";
import { tr } from "../../i18n/translate";
import { AccountPanel } from "../../account/MyAccount";
import ResetPasswordDialog from "../../account/ResetPasswordDialog";
import ChangeRoleDialog from "./ChangeRoleDialog";
import { Link } from "react-router-dom";
import ShopList from "../../stockTransfers/ShopList";
import AccessEditor from "../../access/AccessEditor";
import AccessSummary from "../../access/AccessSummary";
import type { ModuleAccess } from "../../types/auth";
import DetailsDialog from "../../userDetails/DetailsDialog";
import DetailsFields from "../../userDetails/DetailsFields";
import { emptyDetails, readDetails, type DetailsErrors, type UserDetails } from "../../userDetails/details";
import { formatBirthDate } from "../../userDetails/format";
import PhoneDialog from "../../phone/PhoneDialog";
import PhoneField from "../../phone/PhoneField";
import { DEFAULT_COUNTRY, formatPhone, toE164 } from "../../phone/countries";

const API_BASE = serverUrl;

type AppRole =
  | "admin"
  | "manager"
  | "inventory_manager"
  | "cashier_supervisor"
  | "staff";

interface AppUser {
  _id: string;
  username: string;
  email: string;
  phone?: string | null;
  details?: UserDetails | null;
  role: AppRole;
  isActive: boolean;
  /** Modules chosen for this user; null: those of the role. */
  access: ModuleAccess[] | null;
  createdAt: string;
}

interface ShopSettings {
  shopName: string;
  shopAddress: string;
  shopNumber: string;
  shopRegistration: string;
  receiptFooter: string;
}

const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Administrateur",
  manager: "Gestionnaire",
  inventory_manager: "Responsable Stock",
  cashier_supervisor: "Superviseur Caisse",
  staff: "Personnel",
};

const ROLE_COLORS: Record<AppRole, string> = {
  admin: "bg-red-100 text-red-800 border-red-200",
  manager: "bg-purple-100 text-purple-800 border-purple-200",
  inventory_manager: "bg-blue-100 text-blue-800 border-blue-200",
  cashier_supervisor: "bg-emerald-100 text-emerald-800 border-emerald-200",
  staff: "bg-gray-100 text-gray-700 border-gray-200",
};

const AVATAR_COLORS = [
  "from-blue-500 to-indigo-600",
  "from-purple-500 to-pink-600",
  "from-green-500 to-teal-600",
  "from-orange-500 to-red-600",
  "from-teal-500 to-cyan-600",
];

function avatarColor(username: string) {
  return AVATAR_COLORS[username.charCodeAt(0) % AVATAR_COLORS.length];
}

type Tab = "users" | "create" | "permissions" | "shops" | "receipt" | "roles" | "account";

export default function AdminPanel() {
  const { t } = useTranslation();
  const ROLE_NAME = (role: AppRole) => roleLabel(t, role);
  const [tab, setTab] = useState<Tab>("users");
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  // Create user form
  const [createForm, setCreateForm] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    role: "staff" as AppRole,
  });
  const [createPhone, setCreatePhone] = useState({ iso: DEFAULT_COUNTRY, national: "" });
  const [createPhoneError, setCreatePhoneError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createDetails, setCreateDetails] = useState(() => emptyDetails());
  const [createDetailsErrors, setCreateDetailsErrors] = useState<DetailsErrors>({});
  const [createDetailsOpen, setCreateDetailsOpen] = useState(false);
  const [detailsUser, setDetailsUser] = useState<AppUser | null>(null);
  const [phoneUser, setPhoneUser] = useState<AppUser | null>(null);
  const [passwordUser, setPasswordUser] = useState<AppUser | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Inline role editing
  const [roleUser, setRoleUser] = useState<AppUser | null>(null);

  // Inline username editing
  const [editingUsernameId, setEditingUsernameId] = useState<string | null>(null);
  const [editingUsernameValue, setEditingUsernameValue] = useState("");

  // Permissions tab
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  // Receipt settings
  const [shopSettings, setShopSettings] = useState<ShopSettings>({
    shopName: "",
    shopAddress: "",
    shopNumber: "",
    shopRegistration: "",
    receiptFooter: "",
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(false);

  const { token, user: currentUser } = useAuth();

  const authHeaders = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${token || localStorage.getItem("token") || ""}`,
  });

  // ─── Data fetching ───────────────────────────────────────────────────────────

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/users`, { headers: authHeaders() });
      if (!res.ok) throw new Error(tr("admin.err.loadUsers", "Impossible de charger les utilisateurs"));
      const data = await res.json();
      setUsers(data);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };
  // Latest fetchUsers for the effect below (its trigger list stays unchanged).
  const fetchUsersRef = useRef(fetchUsers);
  fetchUsersRef.current = fetchUsers;

  const fetchShopSettings = async () => {
    setLoadingSettings(true);
    try {
      const res = await fetch(`${API_BASE}/settings/receipt`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(tr("admin.err.loadSettings", "Impossible de charger les réglages"));
      const data = await res.json();
      setShopSettings({
        shopName: data.shopName || "",
        shopAddress: data.shopAddress || "",
        shopNumber: data.shopNumber || "",
        shopRegistration: data.shopRegistration || "",
        receiptFooter: data.receiptFooter || "",
      });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoadingSettings(false);
    }
  };
  // Latest fetchShopSettings for the effect below (its trigger list stays unchanged).
  const fetchShopSettingsRef = useRef(fetchShopSettings);
  fetchShopSettingsRef.current = fetchShopSettings;

  useEffect(() => {
    fetchUsersRef.current();
    fetchShopSettingsRef.current();
  }, []);

  // ─── Username editing ────────────────────────────────────────────────────────

  const startEditUsername = (user: AppUser) => {
    setEditingUsernameId(user._id);
    setEditingUsernameValue(user.username);
  };

  const cancelEditUsername = () => {
    setEditingUsernameId(null);
    setEditingUsernameValue("");
  };

  const saveUsername = async (userId: string) => {
    if (!editingUsernameValue.trim()) {
      toast.error(t("admin.err.usernameEmpty"));
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/users/${userId}/username`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ username: editingUsernameValue.trim() }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(serverMessage(d.message, t("admin.err.update")));
      }
      const updated = await res.json();
      setUsers((prev) =>
        prev.map((u) =>
          u._id === userId ? { ...u, username: updated.username } : u
        )
      );
      cancelEditUsername();
      toast.success(t("admin.ok.username"));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // ─── Status / role / delete ──────────────────────────────────────────────────

  const handleToggleStatus = async (user: AppUser) => {
    try {
      const res = await fetch(`${API_BASE}/users/${user._id}/status`, {
        method: "PUT",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(serverMessage(d.message, t("admin.err.status")));
      }
      const data = await res.json();
      setUsers((prev) =>
        prev.map((u) =>
          u._id === user._id ? { ...u, isActive: data.user.isActive } : u
        )
      );
      toast.success(serverMessage(data.message, data.user.isActive ? t("admin.ok.activated") : t("admin.ok.deactivated")));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  /** Resolves to the refusal, or null once the server has saved the new role. */
  const handleUpdateRole = async (userId: string, role: AppRole): Promise<string | null> => {
    try {
      const res = await fetch(`${API_BASE}/users/${userId}/role`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ role }),
      });
      const updated = await res.json().catch(() => ({}));
      if (!res.ok) return serverMessage(updated.message, t("admin.err.role"));
      setUsers((prev) =>
        prev.map((u) => (u._id === userId
          ? { ...u, role: updated.role, access: updated.access ?? null }
          : u))
      );
      toast.success(t("admin.ok.role"));
      return null;
    } catch {
      return t("common.networkError");
    }
  };

  const handleDeleteUser = async (user: AppUser) => {
    if (
      !window.confirm(
        t("admin.confirmDelete", { name: user.username })
      )
    )
      return;
    try {
      const res = await fetch(`${API_BASE}/users/${user._id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(serverMessage(d.message, t("admin.err.delete")));
      }
      setUsers((prev) => prev.filter((u) => u._id !== user._id));
      toast.success(t("admin.ok.deleted"));
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // ─── Create user ─────────────────────────────────────────────────────────────

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createForm.password !== createForm.confirmPassword) {
      toast.error(t("admin.err.passwordMismatch"));
      return;
    }
    if (createForm.password.length < 8 || createForm.password.length > 128) {
      toast.error(t("admin.err.passwordLength"));
      return;
    }
    const phone = createPhone.national.trim() ? toE164(createPhone) : undefined;
    if (phone === null) {
      setCreatePhoneError(t("phone.invalid"));
      return;
    }
    const personal = readDetails(createDetails);
    setCreateDetailsErrors(personal.errors ?? {});
    if (!personal.details) {
      setCreateDetailsOpen(true);
      toast.error(t("userDetails.check"));
      return;
    }
    setCreating(true);
    try {
      const res = await fetch(`${API_BASE}/users`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          username: createForm.username.trim(),
          email: createForm.email.trim().toLowerCase(),
          ...(phone ? { phone } : {}),
          ...(Object.keys(personal.details).length ? { details: personal.details } : {}),
          password: createForm.password,
          role: createForm.role,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(serverMessage(d.message, t("admin.err.create")));
      }
      const createdUser = (await res.json()) as AppUser;
      setUsers((previousUsers) => [createdUser, ...previousUsers]);
      toast.success(t("admin.ok.created", { name: createdUser.username }));
      setCreateForm({ username: "", email: "", password: "", confirmPassword: "", role: "staff" });
      setCreatePhone((current) => ({ ...current, national: "" }));
      setCreateDetails(emptyDetails());
      setCreateDetailsOpen(false);
      setTab("users");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCreating(false);
    }
  };

  // ─── Access to modules ────────────────────────────────────────────────────────

  /** Resolves to the refusal, or null once the server has saved the access. */
  const handleSaveAccess = async (userId: string, access: ModuleAccess[] | null): Promise<string | null> => {
    try {
      const res = await fetch(`${API_BASE}/users/${userId}/access`, { method: "PUT", headers: authHeaders(), body: JSON.stringify({ access }) });
      const updated = await res.json().catch(() => ({}));
      if (!res.ok) return serverMessage(updated.message, t("admin.err.access"));
      setUsers((prev) => prev.map((u) => (u._id === userId ? { ...u, role: updated.role, access: updated.access ?? null } : u)));
      toast.success(t("admin.ok.access"));
      return null;
    } catch {
      return t("common.networkError");
    }
  };

  // ─── Receipt settings ─────────────────────────────────────────────────────────

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch(`${API_BASE}/settings/receipt`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify(shopSettings),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(serverMessage(d.message, t("admin.err.save")));
      }
      toast.success(t("admin.ok.settings"));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  // ─── Derived values ───────────────────────────────────────────────────────────

  const filteredUsers = users.filter(
    (u) =>
      u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (/^[\d\s+]{3,}$/.test(searchTerm) && (u.phone ?? "").includes(searchTerm.replace(/\D/g, "").replace(/^0+/, "")))
  );
  const activeCount = users.filter((u) => u.isActive).length;
  const selectedUser = users.find((u) => u._id === selectedUserId);

  const TABS = [
    { key: "users" as Tab, label: t("admin.tabs.users"), icon: Users },
    { key: "create" as Tab, label: t("admin.tabs.create"), icon: UserPlus },
    { key: "permissions" as Tab, label: t("admin.tabs.permissions"), icon: Lock },
    { key: "shops" as Tab, label: t("admin.tabs.shops"), icon: ArrowRightLeft },
    { key: "receipt" as Tab, label: t("admin.tabs.receipt"), icon: Store },
    { key: "roles" as Tab, label: t("admin.tabs.roles"), icon: BookOpen },
    { key: "account" as Tab, label: t("account.title"), icon: KeyRound },
  ] as const;

  return (
    <div className="page">
      <div>
        <header className="page-header">
          <div>
            <div className="eyebrow"><Shield aria-hidden="true" />{t("approvals.eyebrow")}</div>
            <h1 className="page-title">{t("admin.title")}</h1>
            <p className="page-subtitle">{t("admin.subtitle")}</p>
          </div>
        </header>

        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="metric-card">
            <span className="metric-label">{t("admin.kpi.accounts")}</span>
            <span className="metric-value">{users.length}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">{t("admin.kpi.active")}</span>
            <span className="metric-value text-green-700">{activeCount}</span>
          </div>
          <div className="metric-card">
            <span className="metric-label">{t("admin.kpi.disabled")}</span>
            <span className="metric-value text-red-700">{users.length - activeCount}</span>
          </div>
        </div>

        {/* ─── Tabs ─── */}
        <div className="segmented flex! w-full overflow-x-auto mb-5" role="tablist" aria-label={t("admin.sections")}>
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className="shrink-0 grow"
            >
              <Icon aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {roleUser && <ChangeRoleDialog user={roleUser} roles={Object.keys(ROLE_LABELS) as AppRole[]}
          hasCustomAccess={Boolean(roleUser.access)}
          onClose={() => setRoleUser(null)} onConfirm={(role) => handleUpdateRole(roleUser._id, role)} />}
        {passwordUser && <ResetPasswordDialog user={passwordUser} onClose={() => setPasswordUser(null)} />}
        {detailsUser && <DetailsDialog user={detailsUser} onClose={() => setDetailsUser(null)} onSaved={(details) => {
          setUsers((current) => current.map((item) => (item._id === detailsUser._id ? { ...item, details } : item)));
          setDetailsUser(null);
        }} />}
        {phoneUser && <PhoneDialog user={phoneUser} onClose={() => setPhoneUser(null)} onSaved={(phone) => {
          setUsers((current) => current.map((item) => (item._id === phoneUser._id ? { ...item, phone } : item)));
          setPhoneUser(null);
        }} />}

        {tab === "account" && <div role="tabpanel" aria-label={t("account.title")}><AccountPanel /></div>}

        {/* ══════════════ USERS TAB ══════════════ */}
        {tab === "users" && (
          <div className="card overflow-hidden" role="tabpanel" aria-label={t("admin.tabs.users")}>
            <div className="card-header">
              <div className="input-group flex-1 min-w-0 sm:min-w-[16rem]">
                <Search aria-hidden="true" />
                <input aria-label={t("admin.searchLabel")}
                  type="search"
                  placeholder={t("admin.searchPlaceholder")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="input"
                />
              </div>
              <button
                type="button"
                onClick={fetchUsers}
                disabled={loading}
                className="btn btn-secondary"
              >
                <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
                {t("common.refresh")}
              </button>
            </div>

            <div className="overflow-x-auto">
              <ResponsiveTable className="w-full">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("admin.col.user")}</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("admin.col.role")}</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("common.status")}</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("admin.tabs.permissions")}</th>
                    <th className="text-left px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("admin.col.created")}</th>
                    <th className="text-center px-5 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {loading ? (
                    <tr>
                      <td colSpan={6}>
                        <LoadingState label={t("admin.loadingUsers")} />
                      </td>
                    </tr>
                  ) : filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState title={t("admin.noUsers")} icon={<Users aria-hidden="true" />} />
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => (
                      <tr
                        key={user._id}
                        className={`hover:bg-gray-50 transition-colors ${!user.isActive ? "opacity-50" : ""}`}
                      >
                        {/* User info + inline username edit */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-9 h-9 rounded-full bg-gradient-to-br ${avatarColor(user.username)} flex items-center justify-center text-white font-semibold text-sm flex-shrink-0`}
                            >
                              {user.username.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              {editingUsernameId === user._id ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={editingUsernameValue}
                                    onChange={(e) =>
                                      setEditingUsernameValue(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") saveUsername(user._id);
                                      if (e.key === "Escape") cancelEditUsername();
                                    }}
                                    autoFocus
                                    aria-label={t("admin.newUsernameFor", { name: user.username })}
                                    className="text-sm border border-blue-300 rounded-lg px-2 py-1 focus:ring-1 focus:ring-blue-500 w-36"
                                  />
                                  <button type="button" aria-label={t("admin.saveUsername")} title={t("common.save")}
                                    onClick={() => saveUsername(user._id)}
                                    className="text-emerald-600 hover:text-emerald-800"
                                  >
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                  <button type="button" aria-label={t("admin.cancelEdit")} title={t("common.cancel")}
                                    onClick={cancelEditUsername}
                                    className="text-gray-400 hover:text-gray-600"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <p className="font-medium text-gray-900 text-sm truncate">
                                    {user.username}
                                  </p>
                                  <button type="button" aria-label={t("admin.editUsername")}
                                    onClick={() => startEditUsername(user)}
                                    className="text-gray-400 hover:text-blue-600 transition-colors flex-shrink-0 rounded p-0.5"
                                    title={t("admin.editUsername")}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                              <p className="text-xs text-gray-500 truncate">{user.email}</p>
                              <button type="button" className={`user-phone ${user.phone ? "" : "is-missing"}`} onClick={() => setPhoneUser(user)}
                                aria-label={t(user.phone ? "phone.editFor" : "phone.addFor", { name: user.username })}>
                                <Phone aria-hidden="true" />{user.phone ? <span className="num">{formatPhone(user.phone)}</span> : t("phone.add")}
                              </button>
                              <button type="button" className={`user-phone ${user.details?.birthDate ? "" : "is-missing"}`} onClick={() => setDetailsUser(user)}
                                aria-label={t(user.details ? "userDetails.editFor" : "userDetails.addFor", { name: user.username })}>
                                <IdCard aria-hidden="true" />{user.details?.birthDate ? t("userDetails.born", { date: formatBirthDate(user.details.birthDate) }) : t(user.details ? "userDetails.addBirthDate" : "userDetails.add")}
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* Role (inline editable) */}
                        <td className="px-5 py-3.5">
                          {user._id === currentUser?.id ? (
                            // Nobody changes their own role: the server refuses it too.
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border ${ROLE_COLORS[user.role]}`}>{ROLE_NAME(user.role)}</span>
                          ) : (
                            <button type="button" aria-label={t("admin.roleEditLabel", { role: ROLE_NAME(user.role) })} title={t("admin.editRole")}
                              onClick={() => setRoleUser(user)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${ROLE_COLORS[user.role]} hover:opacity-80 transition-opacity`}
                            >
                              {ROLE_NAME(user.role)}
                              <Edit3 className="w-3 h-3 opacity-60" aria-hidden="true" />
                            </button>
                          )}
                        </td>

                        {/* Status */}
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(user)}
                            aria-label={user.isActive ? t("admin.deactivateLabel", { name: user.username }) : t("admin.activateLabel", { name: user.username })}
                            title={user.isActive ? t("admin.deactivate") : t("admin.activate")}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                              user.isActive
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                : "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
                            }`}
                          >
                            {user.isActive ? (
                              <><ToggleRight className="w-3.5 h-3.5" aria-hidden="true" />{t("common.active")}</>
                            ) : (
                              <><ToggleLeft className="w-3.5 h-3.5" aria-hidden="true" />{t("admin.disabled")}</>
                            )}
                          </button>
                        </td>

                        {/* Permissions badge */}
                        <td className="px-5 py-3.5">
                          <div className="flex flex-col gap-1">
                            <span
                              className={`text-xs px-2.5 py-1 rounded-full border w-fit ${
                                user.access
                                  ? "bg-blue-50 text-blue-700 border-blue-200"
                                  : "bg-gray-50 text-gray-500 border-gray-200"
                              }`}
                            >
                              {user.role === "admin" ? t("admin.access.everything")
                                : user.access ? t("admin.access.modulesCount", { count: user.access.length })
                                : t("admin.byRole")}
                            </span>
                          </div>
                        </td>

                        {/* Created at */}
                        <td className="px-5 py-3.5 text-xs text-gray-500">
                          {formatDate(user.createdAt)}
                        </td>

                        {/* Actions */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-center gap-1">
                            <button type="button" aria-label={t("admin.reset.for", { name: user.username })}
                              onClick={() => (user._id === currentUser?.id ? setTab("account") : setPasswordUser(user))}
                              className="reset-button p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors"
                              title={t("admin.reset.title")}
                            >
                              <KeyRound className="w-4 h-4" aria-hidden="true" /><span>{t("account.passwordShort")}</span>
                            </button>
                            <button type="button" aria-label={t("admin.managePermissions")}
                              onClick={() => {
                                setSelectedUserId(user._id);
                                setTab("permissions");
                              }}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title={t("admin.managePermissions")}
                            >
                              <Shield className="w-4 h-4" aria-hidden="true" /><span className="ui-action-label">{t("admin.tabs.permissions")}</span>
                            </button>
                            <Link to={`/audit?user=${user._id}`} aria-label={t("admin.activityOf", { name: user.username })} title={t("admin.activity")}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
                              <History className="w-4 h-4" aria-hidden="true" /><span className="ui-action-label">{t("admin.activity")}</span>
                            </Link>
                            <button type="button" aria-label={t("admin.deleteUser")}
                              onClick={() => handleDeleteUser(user)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title={t("admin.deleteUser")}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" /><span className="ui-action-label">{t("common.delete")}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </ResponsiveTable>
            </div>
          </div>
        )}

        {/* ══════════════ CREATE USER TAB ══════════════ */}
        {tab === "create" && (
          <div className="max-w-lg mx-auto">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-blue-100 rounded-xl flex items-center justify-center">
                    <UserPlus className="w-5 h-5 text-blue-600" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">{t("admin.create.title")}</h2>
                    <p className="text-sm text-gray-500">{t("admin.create.subtitle")}</p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleCreateUser} className="p-6 space-y-4">
                <div>
                  <label htmlFor="adminpanel-field-33777" className="block text-sm font-medium text-gray-700 mb-1.5">
                    {t("admin.create.username")} <span className="text-red-500">*</span>
                  </label>
                  <input id="adminpanel-field-33777"
                    type="text"
                    value={createForm.username}
                    onChange={(e) => setCreateForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder={t("admin.create.usernamePlaceholder")}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="adminpanel-field-34474" className="block text-sm font-medium text-gray-700 mb-1.5">
                    {t("admin.create.email")} <span className="text-red-500">*</span>
                  </label>
                  <input id="adminpanel-field-34474"
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder={t("admin.create.emailPlaceholder")}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    required
                  />
                </div>

                <PhoneField id="create-phone" label={`${t("phone.label")} ${t("common.optional")}`} value={createPhone} error={createPhoneError} hint={t("phone.adminHint")}
                  onChange={(next) => { setCreatePhone(next); setCreatePhoneError(""); }} />

                <details className="user-details-more" open={createDetailsOpen} onToggle={(event) => setCreateDetailsOpen(event.currentTarget.open)}>
                  <summary>{t("userDetails.title")} {t("common.optional")}</summary>
                  <DetailsFields id="create-details" value={createDetails} errors={createDetailsErrors} disabled={creating} onChange={(next) => { setCreateDetails(next); setCreateDetailsErrors({}); }} />
                </details>

                <div>
                  <label htmlFor="adminpanel-field-35210" className="block text-sm font-medium text-gray-700 mb-1.5">
                    {t("admin.col.role")} <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select id="adminpanel-field-35210"
                      value={createForm.role}
                      onChange={(e) => setCreateForm((f) => ({ ...f, role: e.target.value as AppRole }))}
                      className="w-full px-4 py-3 pr-10 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm bg-white appearance-none"
                      required
                    >
                      {(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => (
                        <option key={r} value={r}>{ROLE_NAME(r)}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <label htmlFor="adminpanel-field-36298" className="block text-sm font-medium text-gray-700 mb-1.5">
                    {t("admin.create.password")} <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input id="adminpanel-field-36298"
                      type={showPassword ? "text" : "password"}
                      value={createForm.password}
                      onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder={t("admin.create.passwordPlaceholder")}
                      className="w-full px-4 py-3 pr-11 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                      required
                      minLength={8}
                      maxLength={128}
                    />
                    <button aria-label={showPassword ? t("admin.create.hidePassword") : t("admin.create.showPassword")} type="button" onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="adminpanel-field-37494" className="block text-sm font-medium text-gray-700 mb-1.5">
                    {t("admin.create.confirm")} <span className="text-red-500">*</span>
                  </label>
                  <input id="adminpanel-field-37494"
                    type={showPassword ? "text" : "password"}
                    value={createForm.confirmPassword}
                    onChange={(e) => setCreateForm((f) => ({ ...f, confirmPassword: e.target.value }))}
                    placeholder={t("admin.create.confirmPlaceholder")}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    required
                    minLength={8}
                    maxLength={128}
                  />
                </div>

                {/* Role preview */}
                <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                  <p className="text-sm font-medium text-blue-800 mb-2">
                    {t("admin.create.rolePreview", { role: ROLE_NAME(createForm.role) })}
                  </p>
                  <AccessSummary role={createForm.role} />
                </div>

                <button type="submit" disabled={creating}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2">
                  {creating ? (
                    <><RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />{t("admin.create.creating")}</>
                  ) : (
                    <><UserPlus className="w-4 h-4" aria-hidden="true" />{t("admin.create.submit")}</>
                  )}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ══════════════ PERMISSIONS TAB ══════════════ */}
        {tab === "permissions" && (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-purple-100 rounded-xl flex items-center justify-center">
                  <Lock className="w-5 h-5 text-purple-600" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">{t("admin.access.title")}</h2>
                  <p className="text-sm text-gray-500">{t("admin.access.subtitle")}</p>
                </div>
              </div>
            </div>

            <div className="p-6">
              {/* User selector */}
              <div className="mb-6">
                <label htmlFor="adminpanel-field-40763" className="block text-sm font-medium text-gray-700 mb-2">
                  {t("admin.access.selectUser")}
                </label>
                <div className="relative max-w-sm">
                  <select id="adminpanel-field-40763"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="w-full px-4 py-3 pr-10 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm bg-white appearance-none"
                  >
                    <option value="">{t("admin.access.choose")}</option>
                    {users.map((u) => (
                      <option key={u._id} value={u._id}>
                        {u.username} ({ROLE_NAME(u.role)})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                </div>
              </div>

              {!selectedUserId && (
                <div className="text-center py-16 text-gray-400">
                  <Shield className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">{t("admin.access.empty")}</p>
                </div>
              )}

              {selectedUserId && selectedUser && (
                <div>
                  {/* Selected user card */}
                  <div className="flex items-center gap-3 mb-5 p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${avatarColor(selectedUser.username)} flex items-center justify-center text-white font-semibold text-sm flex-shrink-0`}>
                      {selectedUser.username.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-gray-900 text-sm">{selectedUser.username}</p>
                      <p className="text-xs text-gray-500">{selectedUser.email}</p>
                    </div>
                    <span className={`text-xs px-2.5 py-1 rounded-full border font-medium ${ROLE_COLORS[selectedUser.role]}`}>
                      {ROLE_NAME(selectedUser.role)}
                    </span>
                  </div>

                  <AccessEditor key={`${selectedUser._id}-${selectedUser.role}-${JSON.stringify(selectedUser.access)}`} user={selectedUser}
                    onSave={(access) => handleSaveAccess(selectedUser._id, access)} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══════════════ SHOPS THAT RECEIVE STOCK ══════════════ */}
        {tab === "shops" && (
          <section className="card max-w-2xl mx-auto" aria-labelledby="shops-title">
            <header className="card-header">
              <div><h2 id="shops-title" className="section-title">{t("transfers.shops.title")}</h2><p className="section-help">{t("transfers.shops.intro")}</p></div>
            </header>
            <div className="card-body"><ShopList /></div>
          </section>
        )}

        {/* ══════════════ RECEIPT SETTINGS TAB ══════════════ */}
        {tab === "receipt" && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-orange-100 rounded-xl flex items-center justify-center">
                    <Store className="w-5 h-5 text-orange-600" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">{t("admin.receipt.title")}</h2>
                    <p className="text-sm text-gray-500">{t("admin.receipt.subtitle")}</p>
                  </div>
                </div>
              </div>

              {loadingSettings ? (
                <div className="flex items-center justify-center py-16 text-gray-400">
                  <RefreshCw className="w-6 h-6 animate-spin mr-2 opacity-40" aria-hidden="true" />
                  {t("newSale.loading")}
                </div>
              ) : (
                <form onSubmit={handleSaveSettings} className="p-6 space-y-5">
                  <div>
                    <label htmlFor="adminpanel-field-52350" className="block text-sm font-medium text-gray-700 mb-1.5">
                      {t("admin.receipt.shopName")}
                    </label>
                    <input id="adminpanel-field-52350"
                      type="text"
                      value={shopSettings.shopName}
                      onChange={(e) =>
                        setShopSettings((s) => ({ ...s, shopName: e.target.value }))
                      }
                      placeholder="ETS. DIEU MERCI"
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="adminpanel-field-53080" className="block text-sm font-medium text-gray-700 mb-1.5">
                      {t("admin.receipt.address")}
                    </label>
                    <input id="adminpanel-field-53080"
                      type="text"
                      value={shopSettings.shopAddress}
                      onChange={(e) =>
                        setShopSettings((s) => ({ ...s, shopAddress: e.target.value }))
                      }
                      placeholder="Av Manono Coin Munama N°39, C. Kenya, Lubumbashi"
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="adminpanel-field-53832" className="block text-sm font-medium text-gray-700 mb-1.5">
                      {t("admin.receipt.phones")}
                    </label>
                    <input id="adminpanel-field-53832"
                      type="text"
                      value={shopSettings.shopNumber}
                      onChange={(e) =>
                        setShopSettings((s) => ({ ...s, shopNumber: e.target.value }))
                      }
                      placeholder="+243 977 771 421 / +243 853 549 102"
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="adminpanel-field-54577" className="block text-sm font-medium text-gray-700 mb-1.5">
                      {t("admin.receipt.registration")}
                    </label>
                    <input id="adminpanel-field-54577"
                      type="text"
                      value={shopSettings.shopRegistration}
                      onChange={(e) =>
                        setShopSettings((s) => ({ ...s, shopRegistration: e.target.value }))
                      }
                      placeholder="RCCM: 14-A-017885"
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="adminpanel-field-55306" className="block text-sm font-medium text-gray-700 mb-1.5">
                      {t("admin.receipt.footer")}
                    </label>
                    <textarea id="adminpanel-field-55306"
                      value={shopSettings.receiptFooter}
                      onChange={(e) =>
                        setShopSettings((s) => ({ ...s, receiptFooter: e.target.value }))
                      }
                      placeholder={t("receipt.defaultFooter")}
                      rows={3}
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm resize-none"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      {t("admin.receipt.footerHint")}
                    </p>
                  </div>

                  {/* Live preview */}
                  <div className="bg-gray-50 border border-dashed border-gray-300 rounded-xl p-4">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                      {t("admin.receipt.preview")}
                    </p>
                    <div className="bg-white border border-gray-200 rounded-lg p-4 text-center font-mono text-xs leading-relaxed">
                      <p className="font-bold text-base">{shopSettings.shopName || "ETS. DIEU MERCI"}</p>
                      {shopSettings.shopAddress && (
                        <p className="text-gray-600">{shopSettings.shopAddress}</p>
                      )}
                      {shopSettings.shopNumber && (
                        <p className="text-gray-600">{t("receipt.tel")}: {shopSettings.shopNumber}</p>
                      )}
                      {shopSettings.shopRegistration && (
                        <p className="text-gray-500 text-[10px]">{shopSettings.shopRegistration}</p>
                      )}
                      <div className="border-t border-dashed border-gray-300 my-2" />
                      <p className="text-gray-400 italic text-[10px]">
                        {shopSettings.receiptFooter || t("admin.receipt.footer")}
                      </p>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="w-full bg-orange-600 hover:bg-orange-700 text-white py-3 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {savingSettings ? (
                      <><RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />{t("common.saving")}</>
                    ) : (
                      <><Save className="w-4 h-4" aria-hidden="true" />{t("admin.receipt.save")}</>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {tab === "receipt" && !loadingSettings && (
          <div className="max-w-2xl mx-auto mt-6"><PrintSettings shop={shopSettings} /></div>
        )}

        {/* ══════════════ ROLES & RIGHTS TAB ══════════════ */}
        {tab === "roles" && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-2">
              <div className="flex items-center gap-3 mb-1">
                <div className="w-9 h-9 bg-indigo-100 rounded-xl flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-indigo-600" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">{t("admin.roles.title")}</h2>
                  <p className="text-sm text-gray-500">{t("admin.roles.subtitle")}</p>
                </div>
              </div>
            </div>

            {(Object.keys(ROLE_LABELS) as AppRole[]).map((role) => (
              <section key={role} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <header className="px-5 py-3 border-b border-gray-100">
                  <h3 className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold border ${ROLE_COLORS[role]}`}>{ROLE_NAME(role)}</h3>
                </header>
                <div className="p-5 grid gap-3">
                  <AccessSummary role={role} />
                </div>
              </section>
            ))}

            {/* Security note */}
            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-5">
              <p className="text-sm font-semibold text-yellow-800 mb-1">{t("admin.security.title")}</p>
              <ul className="text-sm text-yellow-700 space-y-1 list-disc list-inside">
                <li>{t("admin.security.s1")}</li>
                <li>{t("admin.security.s2")}</li>
                <li>{t("admin.security.s3")}</li>
                <li>{t("admin.security.s4")}</li>
                <li>{t("admin.security.s5")}</li>
                <li>{t("admin.security.s6")}</li>
              </ul>
            </div>
          </div>
        )}

        {/* Current user info footer */}
        {currentUser && (
          <div className="mt-6 flex items-center gap-2 text-xs text-gray-500">
            <Shield className="w-3 h-3" aria-hidden="true" />
            {t("admin.signedInAs")}{" "}
            <span className="font-semibold text-gray-600">{currentUser.username}</span>
            <span className={`px-2 py-0.5 rounded-full border text-xs font-medium ${ROLE_COLORS[currentUser.role as AppRole]}`}>
              {ROLE_NAME(currentUser.role as AppRole)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
