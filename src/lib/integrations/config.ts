export interface IntegrationsConfig {
  mock: boolean;
  jira: { baseUrl: string; email: string; apiToken: string; projectKey: string; issueType: string } | null;
  slack: { webhookUrl: string } | null;
}

/** Real calls only when MOCK_INTEGRATIONS=false *and* the credentials are present. */
export function integrationsConfig(env = process.env): IntegrationsConfig {
  const jira =
    env.JIRA_BASE_URL && env.JIRA_EMAIL && env.JIRA_API_TOKEN && env.JIRA_PROJECT_KEY
      ? { baseUrl: env.JIRA_BASE_URL.replace(/\/$/, ""), email: env.JIRA_EMAIL, apiToken: env.JIRA_API_TOKEN, projectKey: env.JIRA_PROJECT_KEY, issueType: env.JIRA_ISSUE_TYPE ?? "Task" }
      : null;
  const slack = env.SLACK_WEBHOOK_URL ? { webhookUrl: env.SLACK_WEBHOOK_URL } : null;
  return { mock: env.MOCK_INTEGRATIONS !== "false", jira, slack };
}

export const appBaseUrl = () => (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
