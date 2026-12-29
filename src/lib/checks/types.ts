export type FindingStatus = "PASS" | "WARN" | "FAIL";
export type CheckStatus = FindingStatus | "ERROR";
export type CheckId = "web_dns" | "email_auth" | "tls" | "api_auth";

/** One observation inside a check. `code` drives the remediation engine. */
export interface Finding {
  code: string;
  status: FindingStatus;
  title: string;
  observed?: string;
  expected?: string;
}

export interface CheckResult {
  id: CheckId;
  label: string;
  status: CheckStatus;
  durationMs: number;
  /** what was queried, e.g. "app.acme.com" or "acme.com:443" */
  target: string;
  findings: Finding[];
  /** raw values for the report (records, certificate fields, latency...) */
  data?: Record<string, unknown>;
  error?: string;
}

const rank: Record<CheckStatus, number> = { PASS: 0, WARN: 1, FAIL: 2, ERROR: 3 };

/** The check's status is its worst finding. */
export function worst(statuses: CheckStatus[]): CheckStatus {
  return statuses.reduce<CheckStatus>((acc, s) => (rank[s] > rank[acc] ? s : acc), "PASS");
}

/** Minimal surface of node:dns/promises we use, so tests can pass a fake. */
export interface DnsResolver {
  resolve4(host: string): Promise<string[]>;
  resolveCname(host: string): Promise<string[]>;
  resolveTxt(host: string): Promise<string[][]>;
}

export function isNotFound(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === "ENOTFOUND" || code === "ENODATA" || code === "ENONAME" || code === "NXDOMAIN";
}

export const normalizeHost = (h: string) => h.trim().toLowerCase().replace(/\.$/, "");
