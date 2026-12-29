import { getMonitorRow } from "@/lib/monitors/store";
import { runProbe } from "@/lib/monitors/probe";

/** "Check now" from the UI. */
export async function POST(_request: Request, ctx: RouteContext<"/api/monitors/[id]/probe">) {
  const { id } = await ctx.params;
  const row = await getMonitorRow(Number(id));
  if (!row) return Response.json({ error: "Monitor not found" }, { status: 404 });
  return Response.json({ result: await runProbe(row) });
}
