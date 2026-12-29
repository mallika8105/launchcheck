"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { AuditForm, toPayload, type FormState } from "@/components/audit/AuditForm";
import { AuditReport } from "@/components/audit/AuditReport";
import type { AuditRun } from "@/components/audit/types";
import { Skeleton } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";
import { EscalateButton } from "@/components/audit/EscalateButton";

export default function NewAuditPage() {
  const [busy, setBusy] = useState(false);
  const [audit, setAudit] = useState<AuditRun | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);

  async function run(s: FormState) {
    setBusy(true);
    setErrors({});
    setFailure(null);
    try {
      const res = await fetch("/api/audit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(toPayload(s)) });
      const body = await res.json();
      if (res.status === 400) {
        setErrors(Object.fromEntries((body.issues ?? []).map((i: { path: string; message: string }) => [i.path, i.message])));
        return;
      }
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setAudit(body.audit);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Audit failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[380px_1fr]">
      <div className="lg:sticky lg:top-20">
        <AuditForm busy={busy} errors={errors} onSubmit={run} />
      </div>
      <div className="min-w-0">
        {failure && <p role="alert" className="mb-4 rounded-md bg-bad-soft px-4 py-3 text-sm text-bad">{failure}</p>}
        {busy ? (
          <div className="space-y-4">
            <Skeleton className="h-40 rounded-lg" />
            <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-44 rounded-lg" />)}</div>
          </div>
        ) : audit ? (
          <AuditReport audit={audit} actions={<EscalateButton audit={audit} onEscalated={setAudit} />} />
        ) : (
          <Card className="px-8 py-14 text-center">
            <span className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent"><ShieldCheck className="h-5 w-5" /></span>
            <h1 className="text-xl font-semibold tracking-tight">Pre-flight check for a new customer</h1>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-2">
              Enter the customer's domain and, optionally, their API details. LaunchCheck checks web DNS, SPF/DKIM/DMARC, the TLS certificate and API authentication in parallel, and tells you exactly what to fix.
            </p>
            <ul className="mx-auto mt-6 grid max-w-lg grid-cols-2 gap-2 text-left text-[13px] text-ink-2">
              {["CNAME, A record and ownership TXT", "SPF syntax, includes, DKIM key, DMARC", "Certificate expiry, hostname, chain, TLS version", "Bearer / API key auth or signed webhook"].map((t) => (
                <li key={t} className="rounded-md border border-line bg-canvas px-3 py-2">{t}</li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
