import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

test("connectivity uses backend reachability instead of browser events alone", () => {
  const main = read("src/main.tsx");
  const manager = read("src/lib/connectivity.ts");
  assert.doesNotMatch(main, /navigator\.onLine|addEventListener\(['"]offline/);
  assert.match(manager, /\/health/);
  assert.match(manager, /probePromise/);
  assert.match(manager, /2 \*\* retryAttempt/);
  assert.match(manager, /Math\.random/);
});

test("API traffic is never served by the service-worker cache", () => {
  // The worker is hand-written (injectManifest, for Web Push); its routes
  // keep the API network-only and out of the navigation fallback.
  const vite = read("vite.config.ts");
  assert.match(vite, /strategies: 'injectManifest'/);
  const worker = read("src/sw.ts");
  assert.match(worker, /url\.href\.startsWith\(apiUrl\),\s*new NetworkOnly\(\)/);
  assert.match(worker, /denylist: \[\/\^\\\/api\(\?:\\\/\|\$\)\/\]/);
  assert.doesNotMatch(worker, /StaleWhileRevalidate|NetworkFirst/);
});

test("sale submissions carry a stable idempotency key", () => {
  for (const page of ["src/pages/NewSale.tsx", "src/pages/pos/Pos.tsx"]) {
    const source = read(page);
    assert.match(source, /X-Idempotency-Key/);
    assert.match(source, /saleAttemptIdRef/);
  }
});

