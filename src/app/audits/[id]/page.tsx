"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { AuditRun } from "@/components/audit/types";
import { AuditReport } from "@/components/audit/AuditReport";
import { Skeleton } from "@/components/ui/Skeleton";
import { EscalateButton } from "@/components/audit/EscalateButton";

export default function AuditDetailPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 rounded-lg" />}>
      <AuditDetail />
    </Suspense>
  );
}

function AuditDetail() {
  const { id } = useParams<{ id: string }>();
  const [audit, setAudit] = useState<AuditRun | null | undefined>(undefined);

  const load = useCallback(() => {
    fetch(`/api/audits/${id}`).then(async (r) => setAudit(r.ok ? (await r.json()).audit : null));
  }, [id]);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <Link href="/audits" className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Audit history</Link>
      {audit === undefined ? <Skeleton className="h-64 rounded-lg" /> : audit === null ? (
        <p className="rounded-lg border border-line bg-white px-6 py-10 text-center text-sm text-ink-2">Audit #{id} was not found.</p>
      ) : (
        <AuditReport audit={audit} actions={<EscalateButton audit={audit} onEscalated={setAudit} />} />
      )}
    </div>
  );
}
