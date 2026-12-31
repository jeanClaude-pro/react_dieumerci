import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import IdleGuard from "../src/components/IdleGuard";
import Analytics from "../src/pages/analytics/Analytics";
import { REPORT_EVERY_MS } from "../src/lib/activityReport";
import { startUse } from "../src/lib/idleSession";
import { setVerifiedUser } from "../src/lib/sessionManager";

type Call = { path: string; idleMs?: number; access: string | null; keepalive?: boolean };
let calls: Call[];
let locked: boolean;
let offline: boolean;
const reports = () => calls.filter(({ path }) => path === "/auth/activity");
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
  calls = [];
  locked = false;
  offline = false;
  localStorage.setItem("token", "t");
  startUse();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname.replace(/^.*\/api/, "");
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path, idleMs: body.idleMs, access: new Headers(init.headers).get("X-Reports-Access"), keepalive: init.keepalive });
    if (offline) throw new TypeError("Failed to fetch");
    if (path === "/auth/verify-password") return Response.json({ verified: true, reportsAccess: "proof" });
    if (/^\/analytics|counted$/.test(path) && locked) return Response.json({ code: "REPORTS_PASSWORD_REQUIRED" }, { status: 403 });
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); vi.unstubAllGlobals(); });

test("real use is reported at once, then at most every 20 seconds, the last one included", async () => {
  render(<IdleGuard onIdle={() => undefined} />);
  await pass(60_000);
  expect(reports()).toHaveLength(0);
  fireEvent.pointerMove(document.body);
  await pass(5000);
  for (let i = 0; i < 5; i += 1) fireEvent.pointerMove(document.body);
  expect(reports()).toHaveLength(1);
  await pass(REPORT_EVERY_MS);
  expect(reports().map(({ idleMs }) => idleMs)).toEqual([0, 15_000]);
  await pass(60_000);
  expect(reports()).toHaveLength(2);
});

test("a page being closed reports the use still waiting", async () => {
  render(<IdleGuard onIdle={() => undefined} />);
  fireEvent.keyDown(document.body, { key: "a" });
  await pass(3000);
  fireEvent.keyDown(document.body, { key: "b" });
  await pass(1000);
  fireEvent(window, new Event("pagehide"));
  expect(reports().map(({ idleMs, keepalive }) => [idleMs, keepalive])).toEqual([[0, false], [1000, true]]);
  fireEvent(window, new Event("pagehide"));
  expect(reports()).toHaveLength(2);
});

test("a report lost with the connection is sent again", async () => {
  render(<IdleGuard onIdle={() => undefined} />);
  offline = true;
  fireEvent.keyDown(document.body, { key: "a" });
  await pass(1000);
  offline = false;
  await pass(5000);
  expect(reports()).toHaveLength(2);
  await pass(60_000);
  expect(reports()).toHaveLength(2);
});

test("the figures are asked for with the proof, never stored, and a refusal asks for the password again", async () => {
  setVerifiedUser({ id: "a", username: "Patron", email: "p@x.t", role: "admin" });
  render(<MemoryRouter><Analytics /></MemoryRouter>);
  const unlock = async () => {
    fireEvent.change(screen.getByLabelText(/mot de passe/i), { target: { value: "secret" } });
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    await pass(100);
  };
  const figures = () => calls.filter(({ path }) => /^\/analytics\/|counted$/.test(path));
  await unlock();
  expect(new Set(figures().map(({ path }) => path))).toEqual(new Set(["/analytics/summary", "/analytics/cash-position", "/analytics/timeseries", "/cash-closings/counted"]));
  expect(new Set(figures().map(({ access }) => access))).toEqual(new Set(["proof"]));
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("proof");
  cleanup();

  locked = true;
  render(<MemoryRouter><Analytics /></MemoryRouter>);
  await unlock();
  expect(screen.getByLabelText(/mot de passe/i)).toHaveValue("");
});
