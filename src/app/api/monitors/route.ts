import { z } from "zod";
import { createMonitor, listMonitors } from "@/lib/monitors/store";
import { runProbe } from "@/lib/monitors/probe";

const create = z.object({
  clientName: z.string().trim().min(1).max(120),
  url: z.url({ protocol: /^https?$/ }),
  authHeader: z.string().trim().max(2048).optional(),
  latencyThresholdMs: z.coerce.number().int().min(50).max(30_000).default(800),
});

export async function GET() {
  return Response.json({ monitors: await listMonitors() });
}

export async function POST(request: Request) {
  const parsed = create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid input", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  const row = await createMonitor(parsed.data);
  await runProbe(row); // first data point right away
  return Response.json({ id: row.id }, { status: 201 });
}
