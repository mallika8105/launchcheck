import { DEMO_API_KEY } from "@/lib/demo";

/**
 * A stand-in for a customer's API so the auth probe can be demoed offline.
 *   ?delay=1500   respond slowly
 *   ?fail=503     respond with that status
 *   ?flaky=0.2    fail 20% of requests with 503, and add 20-400 ms of jitter
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const delay = Math.min(Number(url.searchParams.get("delay") ?? 0), 10_000);
  const fail = Number(url.searchParams.get("fail") ?? 0);
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  if (fail >= 400 && fail < 600) return Response.json({ error: "simulated failure" }, { status: fail });
  const flaky = Number(url.searchParams.get("flaky") ?? 0);
  if (flaky > 0) {
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 380));
    if (Math.random() < flaky) return Response.json({ error: "upstream unavailable" }, { status: 503 });
  }

  if (request.headers.get("authorization") !== `Bearer ${DEMO_API_KEY}`) {
    return Response.json({ error: "invalid_api_key" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  return Response.json({ account: { id: "acct_demo_01", name: "Acme Retail", plan: "growth" }, ok: true });
}
