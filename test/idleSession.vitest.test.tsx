import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import AuthProvider from "../src/context/AuthProvider";
import { useAuth } from "../src/hooks/useAuth";
import { IDLE_LIMIT_MS, IDLE_WARNING_MS, signalUse, startUse } from "../src/lib/idleSession";

const user = { id: "u1", username: "Awa", email: "a@x.t", role: "cashier_supervisor" as const };
const token = `test.${btoa(JSON.stringify({ exp: 4e9 }))}.test`;
const MINUTE = 60_000;
let logouts: unknown[];
let location: Location;

const Probe = () => { const auth = useAuth(); return <span>{auth.loading ? "loading" : auth.user?.username ?? "logged out"}</span>; };
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const open = async () => { render(<AuthProvider><Probe /></AuthProvider>); await pass(10); };
const ended = () => logouts.length > 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T16:00:00Z"));
  logouts = [];
  location = { href: "/sales", pathname: "/sales", search: "?page=2" } as Location;
  vi.stubGlobal("location", location);
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    if (input.endsWith("/auth/logout")) logouts.push({ body: JSON.parse(String(init.body ?? "null")), auth: new Headers(init.headers).get("Authorization"), keepalive: init.keepalive });
    return Response.json({ user });
  }));
  startUse();
  localStorage.setItem("token", token);
});
afterEach(async () => { cleanup(); await vi.advanceTimersByTimeAsync(4000); vi.useRealTimers(); localStorage.clear(); vi.unstubAllGlobals(); });

test("the warning comes at 4 min 30, the end at 5 min", () => {
  expect([IDLE_LIMIT_MS - IDLE_WARNING_MS, IDLE_LIMIT_MS]).toEqual([4.5 * MINUTE, 5 * MINUTE]);
});

test("five minutes without use: a warning, then the server ends the session", async () => {
  await open();
  await pass(IDLE_LIMIT_MS - IDLE_WARNING_MS - 2000);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await pass(12_000);
  expect(screen.getByRole("dialog", { name: "Toujours là ?" })).toHaveTextContent("20 secondes");
  expect(ended()).toBe(false);
  await pass(21_000);
  expect(logouts).toEqual([{ body: { reason: "inactivity" }, auth: `Bearer ${token}`, keepalive: true }]);
  expect(localStorage.getItem("token")).toBeNull();
  expect(location.href).toBe("/login?reason=inactivity&returnTo=%2Fsales%3Fpage%3D2");
});

test("any real use starts the five minutes again, a camera scan included", async () => {
  await open();
  for (const use of [() => fireEvent.pointerDown(document.body), () => fireEvent.wheel(document.body), () => fireEvent.pointerMove(document.body)]) {
    await pass(IDLE_LIMIT_MS - IDLE_WARNING_MS - 5000);
    act(() => { use(); });
    await pass(10_000);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => { use(); });
  }
  for (const use of [() => fireEvent.keyDown(document.body, { key: "E" }), () => fireEvent.click(document.body), signalUse]) {
    await pass(IDLE_LIMIT_MS - 5000);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => { use(); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }
  expect(ended()).toBe(false);
  await pass(IDLE_LIMIT_MS - 5000);
  fireEvent.click(screen.getByRole("button", { name: "Rester connecté" }));
  await pass(MINUTE);
  expect(ended()).toBe(false);
  await pass(IDLE_LIMIT_MS);
  expect(logouts).toHaveLength(1);
});

test("the warning stays until the tap is complete, so that it never reaches the page underneath", async () => {
  await open();
  await pass(IDLE_LIMIT_MS - 30_000);
  const button = screen.getByRole("button", { name: "Rester connecté" });
  fireEvent.pointerMove(button);
  fireEvent.pointerDown(button);
  await pass(1500);
  expect(button).toBeInTheDocument();
  fireEvent.click(button);
  expect(button).not.toBeInTheDocument();
  await pass(IDLE_LIMIT_MS - IDLE_WARNING_MS - 2000);
  expect(ended()).toBe(false);
});

test("a page updating itself is not use", async () => {
  await open();
  for (let time = 0; time < 10; time += 1) { await pass(31_000); fireEvent.scroll(document); await fetch("https://x.test/live"); }
  expect(ended()).toBe(true);
});

test("a phone that slept: the touch that wakes it does not revive the session", async () => {
  await open();
  vi.setSystemTime(Date.now() + IDLE_LIMIT_MS + 1000); // no timer ran meanwhile
  fireEvent.pointerDown(document.body);
  expect(logouts).toHaveLength(1);
  expect(localStorage.getItem("token")).toBeNull();
});

test("closed and opened again: at once the session continues, after five minutes nothing is shown", async () => {
  await open();
  cleanup();
  await pass(2 * MINUTE);
  await open();
  expect(screen.getByText("Awa")).toBeInTheDocument();
  cleanup();
  await pass(IDLE_LIMIT_MS);
  vi.mocked(fetch).mockClear();
  await open();
  expect(screen.queryByText("Awa")).not.toBeInTheDocument();
  expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url).replace(/^.*\/api/, ""))).toEqual(["/auth/logout"]);
  expect(location.href).toContain("reason=inactivity");
});

test("work in another tab keeps this one open", async () => {
  await open();
  await pass(4 * MINUTE + 30_000);
  localStorage.setItem("session.lastUse", String(Date.now()));
  await pass(1000);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await pass(2 * MINUTE);
  expect(ended()).toBe(false);
});

test("a clock set back never ends or freezes the session", async () => {
  await open();
  vi.setSystemTime(Date.now() - 60 * MINUTE);
  await pass(IDLE_LIMIT_MS - 5000);
  expect(ended()).toBe(false);
  await pass(10_000);
  expect(ended()).toBe(true);
});
