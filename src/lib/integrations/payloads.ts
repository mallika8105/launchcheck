import type { AuditRun } from "../audit/store";

/** Non-passing findings across all checks, for ticket and alert bodies. */
export function problems(audit: AuditRun) {
  return audit.checks.flatMap((c) =>
    c.findings.filter((f) => f.status !== "PASS").map((f) => ({ check: c.label, status: f.status, code: f.code, title: f.title, observed: f.observed })),
  );
}

/** Compact, secret-free JSON snapshot attached to tickets and alerts. */
export function snapshot(audit: AuditRun) {
  return {
    auditId: audit.id,
    domain: audit.domain,
    customer: audit.clientName,
    overallStatus: audit.overallStatus,
    durationMs: audit.durationMs,
    ranAt: audit.createdAt,
    checks: audit.checks.map((c) => ({ id: c.id, status: c.status, target: c.target, durationMs: c.durationMs, findings: c.findings.map((f) => ({ code: f.code, status: f.status, observed: f.observed, expected: f.expected })) })),
  };
}

const text = (t: string) => ({ type: "text", text: t });
const para = (...content: object[]) => ({ type: "paragraph", content });

/** Jira Cloud REST v3 issue body. Descriptions use Atlassian Document Format (ADF), not plain text. */
export function jiraIssueBody(audit: AuditRun, opts: { projectKey: string; issueType: string; reportUrl: string; note?: string }) {
  const p = problems(audit);
  const failing = audit.checks.filter((c) => c.status === "FAIL" || c.status === "ERROR").length;
  return {
    fields: {
      project: { key: opts.projectKey },
      issuetype: { name: opts.issueType },
      summary: `[Onboarding] ${audit.clientName ?? audit.domain}: ${failing} pre-flight check${failing === 1 ? "" : "s"} failing`,
      labels: ["launchcheck", "onboarding", `status-${audit.overallStatus.toLowerCase()}`],
      description: {
        type: "doc",
        version: 1,
        content: [
          para(text(`LaunchCheck audit #${audit.id} for ${audit.domain} finished ${audit.overallStatus} in ${audit.durationMs} ms.`)),
          ...(opts.note ? [para({ type: "text", text: "Note from support: ", marks: [{ type: "strong" }] }, text(opts.note))] : []),
          { type: "heading", attrs: { level: 3 }, content: [text("Findings")] },
          {
            type: "bulletList",
            content: p.map((x) => ({ type: "listItem", content: [para({ type: "text", text: `${x.status} · ${x.check}: `, marks: [{ type: "strong" }] }, text(`${x.title}${x.observed ? ` (found: ${x.observed})` : ""}`))] })),
          },
          para(text("Full report: "), { type: "text", text: opts.reportUrl, marks: [{ type: "link", attrs: { href: opts.reportUrl } }] }),
          { type: "heading", attrs: { level: 3 }, content: [text("Diagnostic snapshot")] },
          { type: "codeBlock", attrs: { language: "json" }, content: [text(JSON.stringify(snapshot(audit), null, 2))] },
        ],
      },
    },
  };
}

/** Slack incoming-webhook message (Block Kit) with a plain-text fallback. */
export function slackAuditMessage(audit: AuditRun, opts: { reportUrl: string; jiraKey?: string | null; jiraUrl?: string | null; note?: string }) {
  const p = problems(audit);
  const icon = audit.overallStatus === "FAIL" ? ":red_circle:" : audit.overallStatus === "WARN" ? ":large_yellow_circle:" : ":large_green_circle:";
  const headline = `${icon} L2 escalation: ${audit.clientName ?? audit.domain} pre-flight ${audit.overallStatus}`;
  const lines = p.slice(0, 8).map((x) => `• *${x.check}*: ${x.title} \`${x.code}\``).join("\n");
  return {
    text: `${headline} (${p.length} issue${p.length === 1 ? "" : "s"})`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `*${headline}*\n${audit.domain} · audit #${audit.id} · ${audit.durationMs} ms` } },
      ...(opts.note ? [{ type: "context", elements: [{ type: "mrkdwn", text: `Note: ${opts.note}` }] }] : []),
      { type: "section", text: { type: "mrkdwn", text: lines || "No failing findings." } },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: [`<${opts.reportUrl}|Open report>`, opts.jiraKey ? (opts.jiraUrl ? `<${opts.jiraUrl}|${opts.jiraKey}>` : opts.jiraKey) : null].filter(Boolean).join(" · ") }],
      },
    ],
  };
}

export function slackProbeAlert(e: { clientName: string; url: string }, r: { httpStatus: number | null; latencyMs: number; error?: string | null; reason: string; p95?: number | null }) {
  const text = `:rotating_light: ${e.clientName} endpoint ${r.reason}: ${e.url} (${r.httpStatus ?? r.error ?? "no response"}, ${r.latencyMs} ms${r.p95 ? `, P95 ${r.p95} ms` : ""})`;
  return { text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] };
}
