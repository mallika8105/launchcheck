import { connection } from "next/server";
import { integrationsConfig } from "@/lib/integrations/config";

/** Which integrations are live; never returns credentials. */
export async function GET() {
  // Read env per request; without this the route is prerendered and the values frozen at build time.
  await connection();
  const cfg = integrationsConfig();
  return Response.json({ mock: cfg.mock || (!cfg.jira && !cfg.slack), jira: !!cfg.jira, slack: !!cfg.slack });
}
