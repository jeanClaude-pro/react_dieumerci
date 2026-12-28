import { useEffect, useRef } from "react";
import { serverUrl } from "../utils/constants";

/**
 * Keeps the open pages up to date. The server counts the changes of each area
 * (jean-server/routes/live.js); while a page that shows them is visible, the
 * counters are read every few seconds and the page reloads only when they
 * moved. Nothing is cached and nothing is polled in a hidden tab.
 */
export type LiveArea = "sales" | "entries" | "expenses" | "closings" | "transfers";
type Counters = Record<LiveArea, number>;

const AREAS: LiveArea[] = ["sales", "entries", "expenses", "closings", "transfers"];
export const LIVE_POLL_MS = 4000;
const LIVE_MAX_DELAY_MS = 30_000;

interface Subscriber { areas: readonly LiveArea[]; run: () => void }
const subscribers = new Set<Subscriber>();
let last: Counters | null = null;
let timer: number | null = null;
let failures = 0;
let reading = false;

const visible = () => document.visibilityState !== "hidden";

function schedule(delay: number) {
  if (timer !== null) window.clearTimeout(timer);
  timer = subscribers.size && visible() ? window.setTimeout(() => void look(), delay) : null;
}

async function look() {
  timer = null;
  if (reading || !subscribers.size || !visible()) return;
  const token = localStorage.getItem("token");
  if (!token) return;
  reading = true;
  try {
    const response = await fetch(`${serverUrl}/live`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(String(response.status));
    // A server not updated yet does not count the last areas: the rest still works.
    const next = { closings: 0, transfers: 0, ...(await response.json()) } as Counters;
    failures = 0;
    const before = last;
    if (AREAS.every((area) => typeof next[area] === "number")) {
      last = next;
      const changed = before ? AREAS.filter((area) => next[area] !== before[area]) : [];
      if (changed.length) for (const subscriber of [...subscribers]) if (subscriber.areas.some((area) => changed.includes(area))) subscriber.run();
    }
  } catch {
    failures += 1; // the connection banner already says it; simply look less often
  } finally {
    reading = false;
    schedule(Math.min(LIVE_POLL_MS * 2 ** failures, LIVE_MAX_DELAY_MS));
  }
}

const onVisible = () => { if (visible()) { failures = 0; void look(); } else schedule(0); };

export function subscribeLive(areas: readonly LiveArea[], run: () => void): () => void {
  const subscriber = { areas, run };
  if (!subscribers.size) document.addEventListener("visibilitychange", onVisible);
  subscribers.add(subscriber);
  void look();
  return () => {
    subscribers.delete(subscriber);
    if (subscribers.size) return;
    document.removeEventListener("visibilitychange", onVisible);
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };
}

/** Runs `refresh` (quietly: the page keeps what it shows) when these areas changed. */
export function useLiveRefresh(areas: readonly LiveArea[], refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  const key = areas.join();
  useEffect(() => subscribeLive(key.split(",") as LiveArea[], () => latest.current()), [key]);
}
