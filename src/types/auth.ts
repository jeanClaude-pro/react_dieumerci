export type Role =
  | "admin"
  | "manager"
  | "inventory_manager"
  | "cashier_supervisor"
  | "staff";

/** One module (named by its page) and what may be done in it. */
export interface ModuleAccess {
  module: string;
  actions: string[];
}

export interface User {
  id: string;
  username: string;
  email: string;
  /** International form (+243…), when an administrator has added it. */
  phone?: string | null;
  role: Role;
  isActive?: boolean;
  /** Modules this user may open and actions in each, as the server decided. */
  access?: ModuleAccess[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthState {
  token: string | null;
  user: User | null;
  loading: boolean;
}

/** One of the two, never both. */
export type LoginPayload = { password: string } & ({ email: string } | { phone: string });

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
}

export interface LoginResponse {
  user: User;
  token: string;
}
