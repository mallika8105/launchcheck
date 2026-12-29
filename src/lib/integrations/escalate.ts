import { ensureSchema, pool } from "../db";
import { getAudit, type AuditRun } from "../audit/store";
import { appBaseUrl, integrationsConfig } from "./config";
import { jiraIssueBody, slackAuditMessage } from "./payloads";

export interface ChannelResult {
  channel: "jira" | "slack";
  ok: boolean;
  mock: boolean;
  ref?: string | null;
  url?: string | null;
  detail?: string;
  reused?: boolean;
}

async function record(r: ChannelResult, payload: unknown, auditId: number | null, endpointId: number | null = null) {
  await pool.query(
    `INSERT INTO escalations (audit_id, endpoint_id, channel, mock, ok, external_ref, detail, payload_json) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [auditId, endpointId, r.channel, r.mock, r.ok, r.ref ?? null, r.detail ?? null, JSON.stringify(payload)],
  );
}

export async function sendSlack(payload: object, ctx: { auditId?: number | null; endpointId?: number | null } = {}): Promise<ChannelResult> {
  const cfg = integrationsConfig();
  let result: ChannelResult;
  if (cfg.mock || !cfg.slack) {
    result = { channel: "slack", ok: true, mock: true, detail: cfg.slack ? "MOCK_INTEGRATIONS=true" : "SLACK_WEBHOOK_URL not set" };
  } else {
    try {
      const res = await fetch(cfg.slack.webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) });
      const body = await res.text();
      result = { channel: "slack", ok: res.ok, mock: false, ref: body.slice(0, 40), detail: res.ok ? undefined : `Slack responded ${res.status}: ${body.slice(0, 200)}` };
    } catch (err) {
      result = { channel: "slack", ok: false, mock: false, detail: String(err) };
    }
  }
  await record(result, payload, ctx.auditId ?? null, ctx.endpointId ?? null);
  return result;
}

async function createJiraIssue(audit: AuditRun, note: string | undefined): Promise<ChannelResult> {
  const cfg = integrationsConfig();
  const reportUrl = `${appBaseUrl()}/audits/${audit.id}`;
  const body = jiraIssueBody(audit, { projectKey: cfg.jira?.projectKey ?? "ONB", issueType: cfg.jira?.issueType ?? "Task", reportUrl, note });

  let result: ChannelResult;
  if (cfg.mock || !cfg.jira) {
    result = { channel: "jira", ok: true, mock: true, ref: `${cfg.jira?.projectKey ?? "ONB"}-${1000 + audit.id}`, detail: cfg.jira ? "MOCK_INTEGRATIONS=true" : "Jira credentials not set" };
  } else {
    try {
      const res = await fetch(`${cfg.jira.baseUrl}/rest/api/3/issue`, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${cfg.jira.email}:${cfg.jira.apiToken}`).toString("base64")}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      const json = (await res.json().catch(() => ({}))) as { key?: string; errorMessages?: string[]; errors?: Record<string, string> };
      result = res.ok && json.key
        ? { channel: "jira", ok: true, mock: false, ref: json.key, url: `${cfg.jira.baseUrl}/browse/${json.key}` }
        : { channel: "jira", ok: false, mock: false, detail: `Jira responded ${res.status}: ${[...(json.errorMessages ?? []), ...Object.values(json.errors ?? {})].join("; ") || "unknown error"}` };
    } catch (err) {
      result = { channel: "jira", ok: false, mock: false, detail: String(err) };
    }
  }
  await record(result, body, audit.id);
  return result;
}

/**
 * Creates the Jira ticket (once per audit; repeated clicks reuse it) and then posts a Slack
 * alert that links to it.
 */
export async function escalateAudit(auditId: number, opts: { channels: ("jira" | "slack")[]; note?: string }) {
  await ensureSchema();
  const audit = await getAudit(auditId);
  if (!audit) return null;
  const cfg = integrationsConfig();
  const results: ChannelResult[] = [];
  let jiraKey = audit.jiraIssueKey;
  let jiraUrl: string | null = jiraKey && cfg.jira && !cfg.mock ? `${cfg.jira.baseUrl}/browse/${jiraKey}` : null;

  if (opts.channels.includes("jira")) {
    if (jiraKey) {
      results.push({ channel: "jira", ok: true, mock: cfg.mock || !cfg.jira, ref: jiraKey, url: jiraUrl, reused: true });
    } else {
      const r = await createJiraIssue(audit, opts.note);
      results.push(r);
      if (r.ok && r.ref) {
        jiraKey = r.ref;
        jiraUrl = r.url ?? null;
        await pool.query("UPDATE audit_runs SET jira_issue_key = $2 WHERE id = $1", [audit.id, jiraKey]);
      }
    }
  }
  if (opts.channels.includes("slack")) {
    const r = await sendSlack(slackAuditMessage(audit, { reportUrl: `${appBaseUrl()}/audits/${audit.id}`, jiraKey, jiraUrl, note: opts.note }), { auditId: audit.id });
    results.push(r);
    if (r.ok) await pool.query("UPDATE audit_runs SET slack_notified_at = NOW() WHERE id = $1", [audit.id]);
  }
  return { results, audit: await getAudit(audit.id) };
}

export async function escalationHistory(auditId: number) {
  await ensureSchema();
  const { rows } = await pool.query(
    "SELECT id, channel, mock, ok, external_ref, detail, payload_json, created_at FROM escalations WHERE audit_id = $1 ORDER BY id DESC",
    [auditId],
  );
  return rows;
}
