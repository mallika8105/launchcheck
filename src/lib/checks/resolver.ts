import { Resolver } from "node:dns/promises";
import type { DnsResolver } from "./types";

// Chained one at a time: giving c-ares both servers in one list was ~20x slower in testing (1.1 s vs 50 ms).
const PUBLIC_RESOLVERS = ["8.8.8.8", "1.1.1.1"];
/** Resolver-side failures worth retrying elsewhere. NXDOMAIN / NODATA are real answers and are not retried. */
const RETRYABLE = new Set(["EREFUSED", "ESERVFAIL", "ETIMEOUT", "ECONNREFUSED", "EBADRESP", "ECONNRESET"]);

function make(servers?: string[]): Resolver {
  const r = new Resolver({ timeout: 1500, tries: 2 });
  if (servers?.length) r.setServers(servers);
  return r;
}

/**
 * Tries the primary resolver, and on resolver-side errors retries once on a fallback.
 * Needed in practice: many home/office routers refuse DNS-over-TCP, so large answers
 * (github.com has 24 TXT records, ~2 KB) fail with EREFUSED on the system resolver.
 */
export function withFallback(primary: DnsResolver, fallback: DnsResolver): DnsResolver {
  const wrap =
    <T>(fn: (r: DnsResolver, host: string) => Promise<T>) =>
    async (host: string): Promise<T> => {
      try {
        return await fn(primary, host);
      } catch (err) {
        if (!RETRYABLE.has((err as { code?: string }).code ?? "")) throw err;
        return fn(fallback, host);
      }
    };
  return {
    resolve4: wrap((r, h) => r.resolve4(h)),
    resolveCname: wrap((r, h) => r.resolveCname(h)),
    resolveTxt: wrap((r, h) => r.resolveTxt(h)),
  };
}

/** DNS_SERVERS=1.1.1.1,8.8.8.8 pins the resolvers; otherwise system first, public as fallback. */
export function createResolver(): DnsResolver {
  const pinned = process.env.DNS_SERVERS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (pinned?.length) return make(pinned);
  return PUBLIC_RESOLVERS.reduce<DnsResolver>((chain, server) => withFallback(chain, make([server])), make());
}
