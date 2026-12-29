import { z } from "zod";
import { deleteMonitor, updateMonitor } from "@/lib/monitors/store";

const patch = z.object({ isActive: z.boolean().optional(), latencyThresholdMs: z.number().int().min(50).max(30_000).optional() });

export async function PATCH(request: Request, ctx: RouteContext<"/api/monitors/[id]">) {
  const { id } = await ctx.params;
  const parsed = patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });
  return (await updateMonitor(Number(id), parsed.data)) ? Response.json({ ok: true }) : Response.json({ error: "Monitor not found" }, { status: 404 });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/monitors/[id]">) {
  const { id } = await ctx.params;
  return (await deleteMonitor(Number(id))) ? new Response(null, { status: 204 }) : Response.json({ error: "Monitor not found" }, { status: 404 });
}
