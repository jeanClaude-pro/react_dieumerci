/**
 * Notification API calls. The session token always travels in the
 * Authorization header (never in a URL). Every call accepts an AbortSignal so
 * obsolete requests are cancelled. Responses are never cached (the server
 * sends Cache-Control: no-store and the service worker leaves the API alone).
 */
import { serverUrl } from "../utils/constants";
import { AUTH_TOKEN_KEY } from "../lib/sessionManager";
import type { NotificationFilters, NotificationItem, NotificationPage, NotificationPreferences } from "./types";
import type { NotificationSync } from "./logic";

export class NotificationApiError extends Error {
  status: number;
  code: string | null;

  constructor(status: number, code: string | null, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function currentToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const token = init.token ?? currentToken();
  if (!token) throw new NotificationApiError(401, "NO_SESSION", "No session");
  const { token: _ignored, ...options } = init;
  void _ignored;
  const response = await fetch(`${serverUrl}/notifications${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
    },
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new NotificationApiError(
      response.status,
      typeof body.code === "string" ? body.code : null,
      typeof body.message === "string" ? body.message : `Request failed (${response.status})`,
    );
  }
  return body as T;
}

export type MutationResult = NotificationSync & { item?: NotificationItem };

export function fetchUnreadCount(signal?: AbortSignal) {
  return request<NotificationSync>("/unread-count", { signal });
}

export function fetchNotifications(
  filters: Partial<NotificationFilters> & { cursor?: string | null; limit?: number },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.cursor) params.set("cursor", filters.cursor);
  if (filters.limit) params.set("limit", String(filters.limit));
  const query = params.toString();
  return request<NotificationPage>(query ? `/?${query}` : "/", { signal });
}

export const markNotificationRead = (id: string) => request<MutationResult>(`/${id}/read`, { method: "PATCH" });
export const markNotificationUnread = (id: string) => request<MutationResult>(`/${id}/unread`, { method: "PATCH" });
export const markAllNotificationsRead = () => request<MutationResult & { updated: number }>("/read-all", { method: "PATCH" });
export const deleteNotification = (id: string) => request<MutationResult>(`/${id}`, { method: "DELETE" });
export const clearReadNotifications = () => request<MutationResult & { deleted: number }>("/read", { method: "DELETE" });

export function resolveNotificationTarget(id: string, signal?: AbortSignal) {
  return request<NotificationSync & { route: string }>(`/${id}/target`, { signal });
}

export async function fetchPreferences(signal?: AbortSignal) {
  return (await request<{ preferences: NotificationPreferences }>("/preferences", { signal })).preferences;
}

export async function savePreferences(update: Partial<NotificationPreferences>) {
  return (await request<{ preferences: NotificationPreferences }>("/preferences", {
    method: "PATCH",
    body: JSON.stringify(update),
  })).preferences;
}

export function fetchPushKey(signal?: AbortSignal) {
  return request<{ enabled: boolean; publicKey: string | null }>("/push/public-key", { signal });
}

export function registerPushDevice(subscription: PushSubscriptionJSON, lang: string, device: string) {
  return request<{ success: boolean }>("/push/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription, lang, device }),
  });
}

export function unregisterPushDevice(endpoint: string, token?: string | null) {
  return request<{ success: boolean }>("/push/subscribe", {
    method: "DELETE",
    body: JSON.stringify({ endpoint }),
    token,
    keepalive: true,
  });
}

/** Opens the live stream (fetch + text/event-stream). */
export function openNotificationStream(signal: AbortSignal): Promise<Response> {
  const token = currentToken();
  if (!token) return Promise.reject(new NotificationApiError(401, "NO_SESSION", "No session"));
  return fetch(`${serverUrl}/notifications/stream`, {
    cache: "no-store",
    headers: { Accept: "text/event-stream", Authorization: `Bearer ${token}` },
    signal,
  });
}
