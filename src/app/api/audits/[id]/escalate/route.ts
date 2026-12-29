import { z } from "zod";
import { escalateAudit, escalationHistory } from "@/lib/integrations/escalate";

const body = z.object({
  channels: z.array(z.enum(["jira", "slack"])).min(1).default(["jira", "slack"]),
  note: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request, ctx: RouteContext<"/api/audits/[id]/escalate">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Invalid input", issues: parsed.error.issues }, { status: 400 });
  const out = await escalateAudit(Number(id), parsed.data);
  if (!out) return Response.json({ error: "Audit not found" }, { status: 404 });
  const failed = out.results.filter((r) => !r.ok);
  return Response.json(out, { status: failed.length === out.results.length ? 502 : 200 });
}

export async function GET(_request: Request, ctx: RouteContext<"/api/audits/[id]/escalate">) {
  const { id } = await ctx.params;
  return Response.json({ escalations: await escalationHistory(Number(id)) });
}
