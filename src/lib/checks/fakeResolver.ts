import type { DnsResolver } from "./types";

type Zone = Record<string, { a?: string[]; cname?: string[]; txt?: string[][] }>;

/** In-memory resolver for tests: unknown names behave like NXDOMAIN. */
export function fakeResolver(zone: Zone, opts: { failWith?: string } = {}): DnsResolver {
  const lookup = <T>(host: string, key: "a" | "cname" | "txt"): Promise<T> => {
    if (opts.failWith) return Promise.reject(Object.assign(new Error(opts.failWith), { code: opts.failWith }));
    const value = zone[host.toLowerCase()]?.[key];
    if (!value) return Promise.reject(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));
    return Promise.resolve(value as T);
  };
  return {
    resolve4: (h) => lookup(h, "a"),
    resolveCname: (h) => lookup(h, "cname"),
    resolveTxt: (h) => lookup(h, "txt"),
  };
}
