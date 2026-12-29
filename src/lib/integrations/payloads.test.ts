import { describe, expect, it } from "vitest";
import { jiraIssueBody, slackAuditMessage, snapshot } from "./payloads";
import { integrationsConfig } from "./config";
import type { AuditRun } from "../audit/store";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

const audit = {
  id: 42, domain: "acme.com", clientName: "Acme Retail", overallStatus: "FAIL", durationMs: 1840, createdAt: "2026-12-29T10:00:00.000Z",
  jiraIssueKey: null, slackNotifiedAt: null,
  input: { domain: "acme.com", api: { credential: "••••••••1234" } },
  checks: [
    { id: "web_dns", label: "Web DNS", status: "FAIL", target: "app.acme.com", durationMs: 120, findings: [{ code: "DNS_CNAME_MISMATCH", status: "FAIL", title: "CNAME points to x.herokuapp.com", observed: "x.herokuapp.com" }], fixes: [] },
    { id: "tls", label: "SSL / TLS", status: "PASS", target: "app.acme.com:443", durationMs: 300, findings: [{ code: "SSL_VALIDITY_OK", status: "PASS", title: "ok" }], fixes: [] },
  ],
} as unknown as AuditRun;

describe("jiraIssueBody", () => {
  const body = jiraIssueBody(audit, { projectKey: "ONB", issueType: "Task", reportUrl: "http://lc/audits/42", note: "Customer launching Friday" });
  it("targets the project and summarises the failure count", () => {
    expect(body.fields.project.key).toBe("ONB");
    expect(body.fields.summary).toBe("[Onboarding] Acme Retail: 1 pre-flight check failing");
  });
  it("uses Atlassian Document Format with findings and a JSON snapshot", () => {
    const d = body.fields.description;
    expect(d.type).toBe("doc");
    const json = JSON.stringify(d);
    expect(json).toContain("CNAME points to x.herokuapp.com");
    expect(json).toContain("codeBlock");
    expect(json).toContain("Customer launching Friday");
  });
  it("never includes stored credentials", () => {
    expect(JSON.stringify(body)).not.toContain("1234");
    expect(JSON.stringify(snapshot(audit))).not.toContain("credential");
  });
});

describe("slackAuditMessage", () => {
  it("links the report and the Jira issue", () => {
    const m = slackAuditMessage(audit, { reportUrl: "http://lc/audits/42", jiraKey: "ONB-7", jiraUrl: "https://x.atlassian.net/browse/ONB-7" });
    expect(m.text).toContain("Acme Retail pre-flight FAIL");
    expect(JSON.stringify(m.blocks)).toContain("<https://x.atlassian.net/browse/ONB-7|ONB-7>");
  });
});

describe("integrationsConfig", () => {
  it("stays in mock mode unless explicitly disabled", () => {
    expect(integrationsConfig(env({ SLACK_WEBHOOK_URL: "https://hooks.slack.com/x" })).mock).toBe(true);
    expect(integrationsConfig(env({ MOCK_INTEGRATIONS: "false", SLACK_WEBHOOK_URL: "https://hooks.slack.com/x" })).mock).toBe(false);
  });
  it("only enables Jira with every credential present", () => {
    expect(integrationsConfig(env({ JIRA_BASE_URL: "https://x.atlassian.net", JIRA_EMAIL: "a@b.c" })).jira).toBeNull();
  });
});
