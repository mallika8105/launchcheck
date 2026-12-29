import { type CheckResult, type DnsResolver, type Finding, isNotFound, normalizeHost, worst } from "./types";

export interface EmailAuthInput {
  domain: string;
  /** DKIM selector the SaaS signs with, e.g. "lc1" -> lc1._domainkey.acme.com */
  dkimSelector?: string;
  /** SPF include the customer must add, e.g. "include:_spf.launchcheck.app" */
  expectedSpfInclude?: string;
}

const SPF_TERM =
  /^([+\-~?]?)(all|include:[^\s]+|a(:[^\s/]+)?(\/\d{1,3})?|mx(:[^\s/]+)?(\/\d{1,3})?|ip4:[0-9./]+|ip6:[0-9a-f:./]+|exists:[^\s]+|ptr(:[^\s]+)?)$/i;
const SPF_MODIFIER = /^(redirect|exp)=[^\s]+$/i;
const LOOKUP_TERM = /^[+\-~?]?(include:|a\b|a:|a\/|mx\b|mx:|mx\/|ptr|exists:)/i;

/** Pure SPF analysis (RFC 7208), exported for tests. Counts top-level DNS-lookup terms only. */
export function analyzeSpf(records: string[], expectedInclude?: string): Finding[] {
  const spf = records.filter((r) => /^v=spf1(\s|$)/i.test(r.trim()));
  if (spf.length === 0) {
    return [{ code: "SPF_MISSING", status: "FAIL", title: "No SPF record", expected: expectedInclude ? `v=spf1 ${expectedInclude} ~all` : "v=spf1 ... ~all" }];
  }
  if (spf.length > 1) {
    return [{ code: "SPF_MULTIPLE", status: "FAIL", title: `${spf.length} SPF records; receivers treat this as an error`, observed: spf.join(" | ") }];
  }

  const record = spf[0]!.trim();
  const terms = record.split(/\s+/).slice(1);
  const findings: Finding[] = [];

  const invalid = terms.filter((t) => !SPF_TERM.test(t) && !SPF_MODIFIER.test(t));
  if (invalid.length) {
    findings.push({ code: "SPF_INVALID_SYNTAX", status: "FAIL", title: `Invalid SPF term${invalid.length > 1 ? "s" : ""}: ${invalid.join(", ")}`, observed: record });
  }

  const all = terms.find((t) => /^[+\-~?]?all$/i.test(t));
  const hasRedirect = terms.some((t) => /^redirect=/i.test(t));
  if (all && (all === "all" || all.startsWith("+"))) {
    findings.push({ code: "SPF_PERMISSIVE_ALL", status: "FAIL", title: `"${all}" lets any server send as this domain`, observed: record, expected: "~all or -all" });
  } else if (all?.startsWith("?")) {
    findings.push({ code: "SPF_NEUTRAL_ALL", status: "WARN", title: '"?all" gives no protection', observed: record, expected: "~all or -all" });
  } else if (!all && !hasRedirect) {
    findings.push({ code: "SPF_NO_ALL", status: "WARN", title: "SPF record has no closing all mechanism", observed: record, expected: "... ~all" });
  }

  const lookups = terms.filter((t) => LOOKUP_TERM.test(t) || /^redirect=/i.test(t)).length;
  if (lookups > 10) {
    findings.push({ code: "SPF_TOO_MANY_LOOKUPS", status: "FAIL", title: `${lookups} DNS lookups (limit is 10)`, observed: record });
  }

  if (expectedInclude) {
    const want = expectedInclude.trim().toLowerCase();
    const has = terms.some((t) => t.toLowerCase().replace(/^[+]/, "") === want);
    findings.push(
      has
        ? { code: "SPF_INCLUDE_OK", status: "PASS", title: `SPF includes ${expectedInclude}` }
        : { code: "SPF_INCLUDE_MISSING", status: "FAIL", title: `SPF does not include ${expectedInclude}`, observed: record, expected: expectedInclude },
    );
  }

  if (findings.length === 0) {
    findings.push({ code: "SPF_OK", status: "PASS", title: "Valid SPF record", observed: record });
  }
  return findings;
}

/** Pure DKIM key-record analysis (RFC 6376 tags). */
export function analyzeDkim(records: string[], name: string): Finding {
  const rec = records.find((r) => /(^|;)\s*(v=DKIM1|p=|k=)/i.test(r));
  if (!rec) return { code: "DKIM_MISSING", status: "FAIL", title: `No DKIM key at ${name}`, expected: "v=DKIM1; k=rsa; p=<public key>" };
  const tags = Object.fromEntries(
    rec.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
      const i = part.indexOf("=");
      return [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()];
    }),
  ) as Record<string, string>;
  if (tags.v && tags.v.toUpperCase() !== "DKIM1") return { code: "DKIM_INVALID", status: "FAIL", title: `DKIM version is "${tags.v}", expected DKIM1`, observed: rec };
  if (!("p" in tags)) return { code: "DKIM_INVALID", status: "FAIL", title: "DKIM record has no public key (p=)", observed: rec };
  if (tags.p === "") return { code: "DKIM_REVOKED", status: "FAIL", title: "DKIM key is revoked (empty p=)", observed: rec };
  return { code: "DKIM_OK", status: "PASS", title: `DKIM key published at ${name}`, observed: `k=${tags.k ?? "rsa"}, ${Math.round((tags.p.length * 6) / 8)}-byte key` };
}

/** Pure DMARC analysis (RFC 7489). Missing DMARC is a warning, not a blocker for onboarding. */
export function analyzeDmarc(records: string[]): Finding {
  const rec = records.find((r) => /^v=DMARC1/i.test(r.trim()));
  if (!rec) return { code: "DMARC_MISSING", status: "WARN", title: "No DMARC policy", expected: "v=DMARC1; p=quarantine; rua=mailto:dmarc@<domain>" };
  const policy = /(?:^|;)\s*p=([a-z]+)/i.exec(rec)?.[1]?.toLowerCase();
  if (policy === "none") return { code: "DMARC_MONITOR_ONLY", status: "WARN", title: "DMARC policy is p=none (monitoring only)", observed: rec, expected: "p=quarantine or p=reject" };
  if (policy === "quarantine" || policy === "reject") return { code: "DMARC_OK", status: "PASS", title: `DMARC policy p=${policy}`, observed: rec };
  return { code: "DMARC_INVALID", status: "WARN", title: "DMARC record has no valid p= policy", observed: rec };
}

async function txt(resolver: DnsResolver, name: string): Promise<{ records: string[]; error?: string }> {
  try {
    return { records: (await resolver.resolveTxt(name)).map((chunks) => chunks.join("")) };
  } catch (err) {
    if (isNotFound(err)) return { records: [] };
    return { records: [], error: (err as { code?: string }).code ?? String(err) };
  }
}

export async function checkEmailAuth(input: EmailAuthInput, resolver: DnsResolver): Promise<CheckResult> {
  const started = performance.now();
  const domain = normalizeHost(input.domain);
  const dkimName = input.dkimSelector ? `${input.dkimSelector.trim()}._domainkey.${domain}` : undefined;

  const [root, dkim, dmarc] = await Promise.all([
    txt(resolver, domain),
    dkimName ? txt(resolver, dkimName) : Promise.resolve(undefined),
    txt(resolver, `_dmarc.${domain}`),
  ]);

  const findings: Finding[] = [];
  if (root.error) findings.push({ code: "DNS_LOOKUP_FAILED", status: "FAIL", title: `TXT lookup for ${domain} failed (${root.error})` });
  else findings.push(...analyzeSpf(root.records, input.expectedSpfInclude));
  if (dkim && dkimName) findings.push(dkim.error ? { code: "DNS_LOOKUP_FAILED", status: "FAIL", title: `TXT lookup for ${dkimName} failed (${dkim.error})` } : analyzeDkim(dkim.records, dkimName));
  findings.push(analyzeDmarc(dmarc.records));

  return {
    id: "email_auth",
    label: "Email authentication",
    target: domain,
    status: worst(findings.map((f) => f.status)),
    durationMs: Math.round(performance.now() - started),
    findings,
    data: {
      spf: root.records.find((r) => /^v=spf1/i.test(r)) ?? null,
      dkimName: dkimName ?? null,
      dkim: dkim?.records[0] ?? null,
      dmarc: dmarc.records.find((r) => /^v=DMARC1/i.test(r)) ?? null,
    },
  };
}
