import { auditInputSchema } from "@/lib/audit/input";
import { runAudit } from "@/lib/audit/engine";
import { saveAudit } from "@/lib/audit/store";

/** Runs a full pre-flight audit and stores the report. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = auditInputSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid input", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  }
  const report = await runAudit(parsed.data);
  const audit = await saveAudit(parsed.data, report);
  return Response.json({ audit }, { status: 201 });
}
