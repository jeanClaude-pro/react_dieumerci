import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Analytics from "../src/pages/analytics/Analytics";
import i18n from "../src/i18n";
import type { CountedCash, CountedDay } from "../src/cashClosing/api";
import { countedCashCells } from "../src/cashClosing/countedCells";
import { groupCash, parseCash } from "../src/cashClosing/logic";
import { LIVE_POLL_MS } from "../src/lib/live";
import { setVerifiedUser } from "../src/lib/sessionManager";

const none = { count: 0, usd: 0 };
const day = (extra: Partial<CountedDay> = {}): CountedDay => ({
  id: "a".repeat(24), businessDate: "2026-12-24", status: "submitted", declaredByName: "Awa", submittedAt: "2026-12-24T16:10:00Z", reviewRequired: false, outcome: "shortage",
  netCashUSD: 500, openingKnown: true, openingUSD: 100, otherMethodsUSD: -90, timingUSD: -30.1, rateUSD: 0, expectedUSD: 479.9, countedUSD: 459.9,
  counted: { usd: 459.9, fc: 0 }, versusNetUSD: -40.1, gapUSD: -20, awaitingPayment: { count: 1, usd: 30.1 }, toHandOver: none, earlierHandedOver: none, ...extra,
});
const answer = (days: CountedDay[], from: string, to: string): CountedCash => {
  const kept = days.filter((item) => item.status !== "rejected");
  const sum = (pick: (item: CountedDay) => number) => kept.reduce((total, item) => total + pick(item), 0);
  return { from, to, truncated: false, days, totals: { days: kept.length, balancedDays: kept.filter((item) => item.gapUSD === 0).length, rejectedDays: days.length - kept.length, reviewDays: 0, netCashUSD: 0,
    shortageUSD: sum((item) => Math.min(0, item.gapUSD)), surplusUSD: sum((item) => Math.max(0, item.gapUSD)), gapUSD: sum((item) => item.gapUSD) } };
};

let days: CountedDay[];
let broken: boolean;
let closings: number;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.setItem("token", "t");
  setVerifiedUser({ id: "a", username: "Patron", email: "p@x.t", role: "admin" });
  days = [day()];
  broken = false;
  closings = 1;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/verify-password")) return Response.json({ verified: true });
    if (url.pathname.endsWith("/live")) return Response.json({ sales: 1, entries: 1, expenses: 1, closings });
    if (url.pathname.endsWith("/cash-closings/counted")) return broken ? Response.json({}, { status: 500 }) : Response.json({ data: answer(days, url.searchParams.get("from")!, url.searchParams.get("to")!) });
    if (url.pathname.endsWith("/summary")) return Response.json({ source: "mongodb-aggregation", paginated: false, data: { totalSales: 1, totalRevenue: 500, totalCustomers: 1, totalProducts: 1, totalValidatedExpenses: 0, totalEntries: 0, entryCount: 0, netRevenue: 500, topProducts: [], topCustomers: [], recentTrends: { salesGrowth: null, revenueGrowth: null, customerGrowth: null } } });
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); vi.unstubAllGlobals(); });

const open = async () => {
  render(<MemoryRouter><Analytics /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText(/mot de passe/i), { target: { value: "secret" } });
  await act(async () => { fireEvent.submit(document.querySelector("form")!); });
  return screen.findByRole("region", { name: "Contrôle de la caisse" });
};

test("the administrator sees at once how much is missing, and every step from the net cash", async () => {
  const panel = await open();
  await within(panel).findByText("Il manque de l'argent en caisse");
  expect(within(panel).getByRole("status")).toHaveTextContent(/−\$20\.00.*Comptée par Awa/);
  const rows = [...panel.querySelectorAll(".cash-steps dl > div")].map((row) => row.querySelector("dd")!.textContent);
  expect(rows).toEqual(["$500.00", "+$100.00", "−$90.00", "−$30.10", "$479.90", "$459.90", "−$20.00"]);
  expect(within(panel).getByRole("link", { name: "Examiner" })).toHaveAttribute("href", `/reports/cash-closing?closing=${"a".repeat(24)}`);
  expect(panel).not.toHaveTextContent(/\bFC\b|francs?/i);
  expect(await screen.findByRole("link", { name: "Caisse : −$20.00" })).toHaveAttribute("href", "#cash-check");
});

test("nothing counted yet, then the count arrives by itself", async () => {
  days = [];
  const panel = await open();
  await within(panel).findByText("La caisse n'est pas encore comptée");
  expect(screen.queryByText(/^Caisse :/)).not.toBeInTheDocument();
  days = [day({ outcome: "surplus", gapUSD: 5 })];
  closings = 2;
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_POLL_MS * 2); });
  expect(await within(panel).findByText("Il y a de l'argent en trop")).toBeInTheDocument();
});

test("cash above the net cash is explained, whether it is extra, normal, or still missing money", async () => {
  const cases: [Partial<CountedDay>, string[], string[]][] = [
    [{ outcome: "surplus", versusNetUSD: 19.9, gapUSD: 40 },
      ["Il y a de l'argent en trop", "dépasse la trésorerie nette de $19.90", "expliquent −$20.10. Différence réelle : +$40.00", "non enregistrée", "1 vente en espèces attend"], ["Il manque"]],
    [{ outcome: "balanced", openingUSD: 100, otherMethodsUSD: 0, timingUSD: 0, expectedUSD: 600, countedUSD: 600, versusNetUSD: 100, gapUSD: 0 },
      ["La caisse est juste", "dépasse la trésorerie nette de $100.00", "C'est normal"], ["À vérifier", "attend la confirmation"]],
    [{ outcome: "shortage", versusNetUSD: 20, gapUSD: -80 },
      ["Il manque de l'argent en caisse", "dépasse la trésorerie nette de $20.00", "Différence réelle : −$80.00", "une dépense non enregistrée"], ["en trop", "attend la confirmation"]],
    [{ outcome: "surplus", openingUSD: 0, otherMethodsUSD: 0, timingUSD: 0, expectedUSD: 500, countedUSD: 540, versusNetUSD: 40, gapUSD: 40, awaitingPayment: { count: 0, usd: 0 } },
      ["Il y a de l'argent en trop", "dépasse la trésorerie nette de $40.00"], ["expliquent", "attend la confirmation"]],
  ];
  for (const [change, shown, absent] of cases) {
    days = [day(change)];
    const panel = await open();
    await within(panel).findByText(shown[0]);
    for (const text of shown) expect(panel).toHaveTextContent(text);
    for (const text of absent) expect(panel).not.toHaveTextContent(text);
    cleanup();
  }
});

test("a period keeps shortages and surpluses apart and lists its days", async () => {
  const panel = await open();
  days = [day(), day({ id: "b".repeat(24), businessDate: "2026-12-23", outcome: "surplus", gapUSD: 12.5 }), day({ id: "c".repeat(24), businessDate: "2026-12-22", status: "rejected", gapUSD: -400 })];
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("radio", { name: "Ce mois" }));
  await within(panel).findByText("2 journées comptées");
  expect(within(panel).getByRole("status")).toHaveTextContent(/−\$7\.50.*−\$20\.00.*\+\$12\.50/);
  expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
  expect(within(panel).getByText("Rejetée")).toBeInTheDocument();
  expect(panel).not.toHaveTextContent("400");
});

test("a failed comparison says so and can be asked again", async () => {
  broken = true;
  const panel = await open();
  await within(panel).findByText("La comparaison n'a pas pu être chargée.");
  broken = false;
  fireEvent.click(within(panel).getByRole("button", { name: "Réessayer" }));
  await waitFor(() => expect(panel).toHaveTextContent("Il manque de l'argent en caisse"));
});

test("the PDF gets the same figures, and none when nothing was counted", () => {
  const t = i18n.t.bind(i18n);
  expect(countedCashCells(t, answer([day()], "2026-12-24", "2026-12-24")).map((cell) => cell.value)).toEqual(["$479.90", "$459.90", "-$20.00"]);
  expect(countedCashCells(t, answer([], "2026-12-24", "2026-12-24"))).toEqual([]);
});

test("grouped amounts read back as the same number", () => {
  for (const [typed, shown, value] of [["280000", "280 000", 280000], ["1000,50", "1 000,50", 1000.5], ["0", "0", 0], ["12 34 567", "1 234 567", 1234567]] as const) {
    expect(groupCash(typed)).toBe(shown);
    expect(parseCash(groupCash(typed))).toBe(value);
  }
  for (const odd of ["", "abc", "-5", "1.2.3"]) expect(groupCash(odd)).toBe(odd);
});
