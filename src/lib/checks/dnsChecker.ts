import { type CheckResult, type DnsResolver, type Finding, isNotFound, normalizeHost, worst } from "./types";

export interface WebDnsInput {
  /** customer hostname that should point at the SaaS, e.g. app.acme.com */
  hostname: string;
  /** the SaaS edge hostname it should CNAME to, e.g. edge.launchcheck.app */
  expectedCname?: string;
  /** or the IPs it should resolve to (apex domains can't CNAME) */
  expectedIps?: string[];
  /** domain-ownership TXT token, e.g. launchcheck-verify=8f2c… */
  verificationTxt?: string;
}

async function safe<T>(p: Promise<T>): Promise<{ value?: T; notFound?: boolean; error?: string }> {
  try {
    return { value: await p };
  } catch (err) {
    if (isNotFound(err)) return { notFound: true };
    return { error: (err as { code?: string; message?: string }).code ?? String(err) };
  }
}

export async function checkWebDns(input: WebDnsInput, resolver: DnsResolver): Promise<CheckResult> {
  const started = performance.now();
  const host = normalizeHost(input.hostname);
  const findings: Finding[] = [];

  const [a, cname, txt] = await Promise.all([
    safe(resolver.resolve4(host)),
    safe(resolver.resolveCname(host)),
    safe(resolver.resolveTxt(host)),
  ]);

  const ips = a.value ?? [];
  const cnames = (cname.value ?? []).map(normalizeHost);
  const txtRecords = (txt.value ?? []).map((chunks) => chunks.join(""));

  if (a.error && cname.error) {
    findings.push({ code: "DNS_LOOKUP_FAILED", status: "FAIL", title: `DNS lookup failed (${a.error})`, observed: a.error });
  } else if (ips.length === 0 && cnames.length === 0) {
    findings.push({
      code: "DNS_NO_RECORDS",
      status: "FAIL",
      title: `${host} does not resolve`,
      observed: "no A or CNAME record",
      expected: input.expectedCname ? `CNAME ${input.expectedCname}` : input.expectedIps?.join(", "),
    });
  } else {
    if (input.expectedCname) {
      const want = normalizeHost(input.expectedCname);
      if (cnames.includes(want)) {
        findings.push({ code: "DNS_CNAME_OK", status: "PASS", title: `CNAME points to ${want}`, observed: cnames.join(", ") });
      } else {
        findings.push({
          code: cnames.length ? "DNS_CNAME_MISMATCH" : "DNS_CNAME_MISSING",
          status: "FAIL",
          title: cnames.length ? `CNAME points to ${cnames[0]}, not ${want}` : `No CNAME record; ${host} resolves directly to an IP`,
          observed: cnames.length ? cnames.join(", ") : `A ${ips.join(", ")}`,
          expected: `CNAME ${want}`,
        });
      }
    }
    if (input.expectedIps?.length) {
      const missing = input.expectedIps.filter((ip) => !ips.includes(ip.trim()));
      if (missing.length === 0) {
        findings.push({ code: "DNS_A_OK", status: "PASS", title: "A records match the expected IPs", observed: ips.join(", ") });
      } else {
        findings.push({
          code: "DNS_A_MISMATCH",
          status: "FAIL",
          title: `A records don't include ${missing.join(", ")}`,
          observed: ips.join(", ") || "none",
          expected: input.expectedIps.join(", "),
        });
      }
    }
    if (!input.expectedCname && !input.expectedIps?.length) {
      findings.push({ code: "DNS_RESOLVES", status: "PASS", title: `${host} resolves`, observed: [...cnames.map((c) => `CNAME ${c}`), ...ips].join(", ") });
    }
  }

  if (input.verificationTxt) {
    const want = input.verificationTxt.trim();
    findings.push(
      txtRecords.includes(want)
        ? { code: "DNS_VERIFICATION_TXT_OK", status: "PASS", title: "Domain verification TXT record found" }
        : { code: "DNS_VERIFICATION_TXT_MISSING", status: "FAIL", title: "Domain verification TXT record not found", observed: txtRecords.join(" | ") || "no TXT records", expected: want },
    );
  }

  return {
    id: "web_dns",
    label: "Web DNS",
    target: host,
    status: worst(findings.map((f) => f.status)),
    durationMs: Math.round(performance.now() - started),
    findings,
    data: { a: ips, cname: cnames, txt: txtRecords },
  };
}
