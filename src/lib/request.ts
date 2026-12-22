import i18n from "../i18n";
import { serverMessage } from "../i18n/serverMessages";
import { serverUrl } from "../utils/constants";

export class ApiError extends Error {
  status: number;
  code: string;
  /** Whole answer of the server, when it carries more than a message. */
  data?: unknown;
  constructor(status: number, code: string, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/**
 * Always the network, never a cache or an offline queue: without an answer
 * the caller learns that nothing is confirmed. 202 = waiting for approval.
 */
export async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T }> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl}${path}`, {
      method,
      cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") ?? ""}`, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, "NETWORK", i18n.t("common.networkError"));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, String(data.code ?? ""), serverMessage(data.error || data.message, i18n.t("common.requestRefused", { status: response.status })), data);
  }
  return { status: response.status, data: data as T };
}
