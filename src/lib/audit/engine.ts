import { checkWebDns } from "../checks/dnsChecker";
import { checkEmailAuth } from "../checks/emailAuthChecker";
import { checkTls } from "../checks/tlsChecker";
import { probeApi } from "../checks/apiProbe";
import { createResolver } from "../checks/resolver";
import { type CheckId, type CheckResult, type DnsResolver, worst } from "../checks/types";
import type { AuditInput } from "./input";

export const CHECK_TIMEOUT_MS = 3500;

const LABELS: Record<CheckId, string> = { web_dns: "Web DNS", email_auth: "Email authentication", tls: "SSL / TLS", api_auth: "API authentication" };

export interface AuditReport {
  overallStatus: "PASS" | "WARN" | "FAIL";
  durationMs: number;
  checks: CheckResult[];
}

/** Resolves with the check's result, or an ERROR result if it runs past its budget. */
export function withTimeout(id: CheckId, target: string, work: Promise<CheckResult>, ms = CHECK_TIMEOUT_MS): Promise<CheckResult> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<CheckResult>((resolve) => {
    timer = setTimeout(
      () => resolve({ id, label: LABELS[id], target, status: "ERROR", durationMs: ms, error: `timed out after ${ms} ms`, findings: [{ code: "CHECK_TIMEOUT", status: "FAIL", title: `Check did not finish within ${ms / 1000}s` }] }),
      ms,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Inputs for the web DNS check. The resolved hostname is applied *after* the spread: the form
 * sends an empty "Custom hostname" as `hostname: undefined`, which must not override the default.
 */
export function webDnsInput(input: AuditInput) {
  return { ...input.web, hostname: input.web.hostname ?? input.domain };
}

/**
 * Runs every applicable check concurrently. Total time ~= the slowest check (capped at 3.5 s),
 * not the sum, which is what keeps a full audit under 5 seconds.
 */
export async function runAudit(input: AuditInput, resolver: DnsResolver = createResolver()): Promise<AuditReport> {
  const started = performance.now();
  const web = webDnsInput(input);
  const webHost = web.hostname;

  const jobs: { id: CheckId; target: string; run: () => Promise<CheckResult> }[] = [
    { id: "web_dns", target: webHost, run: () => checkWebDns(web, resolver) },
    { id: "email_auth", target: input.domain, run: () => checkEmailAuth({ domain: input.domain, ...input.email }, resolver) },
    { id: "tls", target: `${webHost}:443`, run: () => checkTls({ host: webHost, timeoutMs: CHECK_TIMEOUT_MS - 500 }) },
  ];
  if (input.api.url) {
    const api = input.api;
    jobs.push({ id: "api_auth", target: api.url!, run: () => probeApi({ url: api.url!, authMode: api.authMode, credential: api.credential, apiKeyHeader: api.apiKeyHeader, webhookSecret: api.webhookSecret, timeoutMs: CHECK_TIMEOUT_MS - 500 }) });
  }

  const settled = await Promise.allSettled(jobs.map((j) => withTimeout(j.id, j.target, j.run())));
  const checks = settled.map((s, i): CheckResult => {
    if (s.status === "fulfilled") return s.value;
    const j = jobs[i]!;
    return { id: j.id, label: LABELS[j.id], target: j.target, status: "ERROR", durationMs: 0, error: String(s.reason), findings: [{ code: "CHECK_CRASHED", status: "FAIL", title: "Check failed unexpectedly", observed: String(s.reason) }] };
  });

  const overall = worst(checks.map((c) => c.status));
  return {
    overallStatus: overall === "ERROR" ? "FAIL" : overall,
    durationMs: Math.round(performance.now() - started),
    checks,
  };
}
