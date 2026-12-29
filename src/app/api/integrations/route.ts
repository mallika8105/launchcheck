import { integrationsConfig } from "@/lib/integrations/config";

/** Which integrations are live; never returns credentials. */
export async function GET() {
  const cfg = integrationsConfig();
  return Response.json({ mock: cfg.mock || (!cfg.jira && !cfg.slack), jira: !!cfg.jira, slack: !!cfg.slack });
}
