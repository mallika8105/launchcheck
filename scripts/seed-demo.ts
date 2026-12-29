/**
 * Adds three demo monitors that probe the app's own demo customer API:
 * a healthy one, a flaky one (20% 503s) and a slow one (900 ms vs a 600 ms threshold).
 *
 *   npm run seed:demo                         # app on http://localhost:3000
 *   LC_URL=http://localhost:3001 npm run seed:demo
 */
const BASE = process.env.LC_URL ?? "http://localhost:3000";
// The URL the *server* uses to reach itself; inside the container that's always :3000.
const SELF = process.env.SELF_URL ?? "http://localhost:3000";
const KEY = process.env.DEMO_API_KEY ?? "demo_live_9f8e7d6c";

const demos = [
  { clientName: "Acme Retail", url: `${SELF}/api/demo/customer-api`, latencyThresholdMs: 800 },
  { clientName: "Northwind Pay", url: `${SELF}/api/demo/customer-api?flaky=0.2`, latencyThresholdMs: 800 },
  { clientName: "Globex Logistics", url: `${SELF}/api/demo/customer-api?delay=900`, latencyThresholdMs: 600 },
];

async function main() {
  const existing = (await (await fetch(`${BASE}/api/monitors`)).json()) as { monitors: { clientName: string }[] };
  for (const d of demos) {
    if (existing.monitors.some((m) => m.clientName === d.clientName)) {
      console.log(`[seed] ${d.clientName} already exists`);
      continue;
    }
    const res = await fetch(`${BASE}/api/monitors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...d, authHeader: `Bearer ${KEY}` }) });
    console.log(`[seed] ${d.clientName}: ${res.status === 201 ? "created" : `failed (${res.status})`}`);
  }
}

main().catch((err) => {
  console.error("[seed] is the app running?", err.message);
  process.exit(1);
});

export {}; // module scope: keeps this script's top-level names private
