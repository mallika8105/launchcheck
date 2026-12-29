import { Resolver } from "node:dns/promises";
import type { DnsResolver } from "./types";

// Chained one at a time: giving c-ares both servers in one list was ~20x slower in testing (1.1 s vs 50 ms).
const PUBLIC_RESOLVERS = ["8.8.8.8", "1.1.1.1"];
/** Resolver-side failures worth retrying elsewhere. */
const RETRYABLE = new Set(["EREFUSED", "ESERVFAIL", "ETIMEOUT", "ECONNREFUSED", "EBADRESP", "ECONNRESET"]);
const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA"]);

/**
 * One try per resolver with a short timeout, so a stalled resolver hands over to the next one
 * quickly: worst case router + two public resolvers = ~3.1 s, inside the 3.5 s check budget.
 * (The earlier 1.5 s x 2 tries let one stalled router consume the whole budget.)
 */
function make(servers?: string[]): Resolver {
  const r = new Resolver({ timeout: 1000, tries: 1 });
  if (servers?.length) r.setServers(servers);
  return r;
}

/**
 * Tries the primary resolver and falls back on resolver-side errors. Seen in practice:
 * - home/office routers refuse DNS-over-TCP, so large answers (github.com has 24 TXT records,
 *   ~2 KB) fail with EREFUSED;
 * - container DNS proxies answer "not found" for the same large TXT sets.
 * So a negative TXT answer is confirmed on the fallback before we report "No SPF record".
 */
export function withFallback(primary: DnsResolver, fallback: DnsResolver): DnsResolver {
  const wrap =
    <T>(fn: (r: DnsResolver, host: string) => Promise<T>, confirmNegative = false) =>
    async (host: string): Promise<T> => {
      try {
        return await fn(primary, host);
      } catch (err) {
        const code = (err as { code?: string }).code ?? "";
        if (!RETRYABLE.has(code) && !(confirmNegative && NOT_FOUND.has(code))) throw err;
        return fn(fallback, host);
      }
    };
  return {
    resolve4: wrap((r, h) => r.resolve4(h)),
    resolveCname: wrap((r, h) => r.resolveCname(h)),
    resolveTxt: wrap((r, h) => r.resolveTxt(h), true),
  };
}

/** DNS_SERVERS=1.1.1.1,8.8.8.8 pins the resolvers; otherwise system first, public as fallback. */
export function createResolver(): DnsResolver {
  const pinned = process.env.DNS_SERVERS?.split(",").map((s) => s.trim()).filter(Boolean);
  const [first, ...rest] = pinned?.length ? pinned.map((s) => make([s])) : [make(), ...PUBLIC_RESOLVERS.map((s) => make([s]))];
  return rest.reduce<DnsResolver>((chain, next) => withFallback(chain, next), first!);
}
