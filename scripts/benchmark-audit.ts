/**
 * Measures end-to-end audit time through the real API (validation + 4 parallel checks + DB write).
 *
 *   npm run benchmark                 # 3 rounds over the domain list, app on :3000
 *   ROUNDS=5 LC_URL=http://localhost:3000 npm run benchmark
 */
const BASE = process.env.LC_URL ?? "http://localhost:3000";
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const LIMIT_MS = 5000;

// Healthy production domains plus deliberately broken TLS setups (badssl.com)
const TARGETS: { domain: string; hostname?: string }[] = [
  { domain: "github.com" },
  { domain: "stripe.com" },
  { domain: "razorpay.com" },
  { domain: "cloudflare.com" },
  { domain: "atlassian.com" },
  { domain: "badssl.com", hostname: "expired.badssl.com" },
  { domain: "badssl.com", hostname: "wrong.host.badssl.com" },
  { domain: "badssl.com", hostname: "self-signed.badssl.com" },
];

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;

async function main() {
  const rows: { target: string; status: string; ms: number; slowest: string }[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    for (const t of TARGETS) {
      const body = {
        clientName: `benchmark r${round}`,
        domain: t.domain,
        web: { hostname: t.hostname },
        email: { dkimSelector: "google" },
        api: { url: `${BASE}/api/demo/customer-api`, authMode: "bearer", credential: process.env.DEMO_API_KEY ?? "demo_live_9f8e7d6c" },
      };
      const t0 = performance.now();
      const res = await fetch(`${BASE}/api/audit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const wall = Math.round(performance.now() - t0);
      const { audit } = (await res.json()) as { audit: { overallStatus: string; checks: { label: string; durationMs: number }[] } };
      const slowest = [...audit.checks].sort((a, b) => b.durationMs - a.durationMs)[0]!;
      rows.push({ target: t.hostname ?? t.domain, status: audit.overallStatus, ms: wall, slowest: `${slowest.label} ${slowest.durationMs} ms` });
      process.stdout.write(".");
    }
  }
  console.log("\n");

  const line = "─".repeat(72);
  console.log(line);
  console.log(` ${"target".padEnd(26)}${"result".padEnd(8)}${"wall time".padStart(11)}   slowest check`);
  console.log(line);
  for (const r of rows.slice(-TARGETS.length)) console.log(` ${r.target.padEnd(26)}${r.status.padEnd(8)}${`${r.ms} ms`.padStart(11)}   ${r.slowest}`);
  console.log(line);

  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const under = rows.filter((r) => r.ms < LIMIT_MS).length;
  console.log(` audits run            ${rows.length} (${ROUNDS} rounds x ${TARGETS.length} targets, 4 checks each)`);
  console.log(` p50 / p95 / max       ${pct(ms, 50)} / ${pct(ms, 95)} / ${ms.at(-1)} ms`);
  console.log(` under ${LIMIT_MS / 1000} seconds       ${under} of ${rows.length} (${((under / rows.length) * 100).toFixed(1)}%)`);
  console.log(line);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

export {}; // module scope: keeps this script's top-level names private
