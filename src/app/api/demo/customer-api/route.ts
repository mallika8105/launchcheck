import { DEMO_API_KEY } from "@/lib/demo";

/**
 * A stand-in for a customer's API so the auth probe can be demoed offline.
 *   ?delay=1500   respond slowly
 *   ?fail=503     respond with that status
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const delay = Math.min(Number(url.searchParams.get("delay") ?? 0), 10_000);
  const fail = Number(url.searchParams.get("fail") ?? 0);
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  if (fail >= 400 && fail < 600) return Response.json({ error: "simulated failure" }, { status: fail });

  if (request.headers.get("authorization") !== `Bearer ${DEMO_API_KEY}`) {
    return Response.json({ error: "invalid_api_key" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  return Response.json({ account: { id: "acct_demo_01", name: "Acme Retail", plan: "growth" }, ok: true });
}
