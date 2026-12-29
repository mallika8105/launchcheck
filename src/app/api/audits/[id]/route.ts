import { getAudit } from "@/lib/audit/store";

export async function GET(_request: Request, ctx: RouteContext<"/api/audits/[id]">) {
  const { id } = await ctx.params;
  const audit = Number.isInteger(Number(id)) ? await getAudit(Number(id)) : null;
  if (!audit) return Response.json({ error: "Audit not found" }, { status: 404 });
  return Response.json({ audit });
}
