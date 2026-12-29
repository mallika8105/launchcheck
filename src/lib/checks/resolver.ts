import { Resolver } from "node:dns/promises";
import type { DnsResolver } from "./types";

/** Real resolver with tight per-query limits so one slow nameserver can't stall an audit. */
export function createResolver(): DnsResolver {
  const r = new Resolver({ timeout: 1500, tries: 2 });
  const servers = process.env.DNS_SERVERS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (servers?.length) r.setServers(servers);
  return r;
}
