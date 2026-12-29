import { listAudits } from "@/lib/audit/store";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const cursor = Number(url.searchParams.get("cursor")) || undefined;
  const limit = Number(url.searchParams.get("limit")) || undefined;
  return Response.json(await listAudits({ cursor, limit, q: url.searchParams.get("q") ?? undefined }));
}
