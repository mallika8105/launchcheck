import { probeSeries } from "@/lib/monitors/store";

export async function GET(request: Request, ctx: RouteContext<"/api/monitors/[id]/probes">) {
  const { id } = await ctx.params;
  const hours = Math.min(Math.max(Number(new URL(request.url).searchParams.get("hours")) || 6, 1), 168);
  return Response.json({ probes: await probeSeries(Number(id), hours) });
}
