import { ensureSchema, pool } from "../db";
import type { CheckResult } from "../checks/types";
import { remediate, type Fix } from "./remediation";
import { type AuditInput, redactInput } from "./input";
import type { AuditReport } from "./engine";

export type CheckWithFixes = CheckResult & { fixes: Fix[] };

export interface AuditRun {
  id: number;
  domain: string;
  clientName: string | null;
  overallStatus: AuditReport["overallStatus"];
  durationMs: number;
  input: ReturnType<typeof redactInput>;
  checks: CheckWithFixes[];
  jiraIssueKey: string | null;
  slackNotifiedAt: string | null;
  createdAt: string;
}

interface Row {
  id: number;
  domain: string;
  client_name: string | null;
  overall_status: AuditRun["overallStatus"];
  duration_ms: number;
  input_json: AuditRun["input"];
  checks_json: CheckWithFixes[];
  jira_issue_key: string | null;
  slack_notified_at: Date | null;
  created_at: Date;
}

const toRun = (r: Row): AuditRun => ({
  id: r.id,
  domain: r.domain,
  clientName: r.client_name,
  overallStatus: r.overall_status,
  durationMs: r.duration_ms,
  input: r.input_json,
  checks: r.checks_json,
  jiraIssueKey: r.jira_issue_key,
  slackNotifiedAt: r.slack_notified_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
});

export function attachFixes(report: AuditReport, input: AuditInput): CheckWithFixes[] {
  return report.checks.map((c) => ({ ...c, fixes: c.findings.map((f) => remediate(f, input)).filter((x): x is Fix => x !== null) }));
}

export async function saveAudit(input: AuditInput, report: AuditReport): Promise<AuditRun> {
  await ensureSchema();
  const { rows } = await pool.query<Row>(
    `INSERT INTO audit_runs (domain, client_name, overall_status, duration_ms, input_json, checks_json)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [input.domain, input.clientName ?? null, report.overallStatus, report.durationMs, JSON.stringify(redactInput(input)), JSON.stringify(attachFixes(report, input))],
  );
  return toRun(rows[0]!);
}

export async function getAudit(id: number): Promise<AuditRun | null> {
  await ensureSchema();
  const { rows } = await pool.query<Row>("SELECT * FROM audit_runs WHERE id = $1", [id]);
  return rows[0] ? toRun(rows[0]) : null;
}

export interface AuditSummary {
  id: number;
  domain: string;
  clientName: string | null;
  overallStatus: AuditRun["overallStatus"];
  durationMs: number;
  failing: number;
  warnings: number;
  jiraIssueKey: string | null;
  createdAt: string;
}

export async function listAudits(opts: { cursor?: number; limit?: number; q?: string }): Promise<{ audits: AuditSummary[]; nextCursor: number | null }> {
  await ensureSchema();
  const limit = Math.min(opts.limit ?? 25, 100);
  const { rows } = await pool.query(
    `SELECT id, domain, client_name, overall_status, duration_ms, jira_issue_key, created_at,
            (SELECT COUNT(*) FROM jsonb_array_elements(checks_json) c WHERE c->>'status' IN ('FAIL', 'ERROR'))::int AS failing,
            (SELECT COUNT(*) FROM jsonb_array_elements(checks_json) c WHERE c->>'status' = 'WARN')::int AS warnings
       FROM audit_runs
      WHERE ($1::bigint IS NULL OR id < $1)
        AND ($2::text IS NULL OR domain ILIKE '%' || $2 || '%' OR client_name ILIKE '%' || $2 || '%')
      ORDER BY id DESC LIMIT $3`,
    [opts.cursor ?? null, opts.q || null, limit + 1],
  );
  const page = rows.slice(0, limit).map((r) => ({
    id: r.id, domain: r.domain, clientName: r.client_name, overallStatus: r.overall_status, durationMs: r.duration_ms,
    failing: r.failing, warnings: r.warnings, jiraIssueKey: r.jira_issue_key, createdAt: r.created_at.toISOString(),
  }));
  return { audits: page, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
}
