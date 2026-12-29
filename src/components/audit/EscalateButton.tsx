"use client";
import { useEffect, useState } from "react";
import { Siren, X, ExternalLink, ChevronRight } from "lucide-react";
import type { AuditRun } from "./types";
import { Button } from "../ui/Button";

interface Result { channel: "jira" | "slack"; ok: boolean; mock: boolean; ref?: string | null; url?: string | null; detail?: string; reused?: boolean }
interface Sent { id: number; channel: string; mock: boolean; ok: boolean; external_ref: string | null; payload_json: unknown; created_at: string }

export function EscalateButton({ audit, onEscalated }: { audit: AuditRun; onEscalated: (a: AuditRun) => void }) {
  const [open, setOpen] = useState(false);
  const [jira, setJira] = useState(true);
  const [slack, setSlack] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => { setOpen(false); setResults(null); setSent(null); setError(null); };

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const channels = [jira && "jira", slack && "slack"].filter(Boolean);
      const res = await fetch(`/api/audits/${audit.id}/escalate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channels, note: note || undefined }) });
      const body = await res.json();
      if (!body.results) throw new Error(body.error ?? "Escalation failed");
      setResults(body.results);
      if (body.audit) onEscalated(body.audit);
      const h = await (await fetch(`/api/audits/${audit.id}/escalate`)).json();
      setSent(h.escalations);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Escalation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant={audit.overallStatus === "PASS" ? "secondary" : "primary"} icon={Siren} onClick={() => setOpen(true)}>
        {audit.jiraIssueKey ? "Escalated" : "Escalate to L2"}
      </Button>
      {open && (
        <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/30 px-4 pt-[10vh]" onMouseDown={close}>
          <div role="dialog" aria-modal="true" aria-label="Escalate to L2" onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-lg border border-line bg-white shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
            <header className="flex items-start justify-between gap-4 px-5 pt-4">
              <div>
                <h2 className="text-base font-semibold">Escalate to L2</h2>
                <p className="mt-1 text-[13px] text-ink-2">Opens a Jira ticket with the findings and a JSON snapshot, then alerts the on-call Slack channel with a link to it.</p>
              </div>
              <button onClick={close} aria-label="Close" className="rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"><X className="h-4 w-4" /></button>
            </header>

            {!results ? (
              <div className="space-y-4 px-5 py-4">
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-[13px] font-medium">Send to</legend>
                  <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={jira} onChange={(e) => setJira(e.target.checked)} className="h-4 w-4 accent-[#4353d4]" />
                    Jira issue {audit.jiraIssueKey && <span className="text-[12px] text-ink-2">(already {audit.jiraIssueKey}; it will be reused)</span>}</label>
                  <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={slack} onChange={(e) => setSlack(e.target.checked)} className="h-4 w-4 accent-[#4353d4]" />Slack alert</label>
                </fieldset>
                <div className="space-y-1.5">
                  <label htmlFor="esc-note" className="text-[13px] font-medium">Note for L2 <span className="font-normal text-ink-3">optional</span></label>
                  <textarea id="esc-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Customer goes live on Friday; DNS is managed by their agency."
                    className="w-full rounded-md border border-line-strong px-3 py-2 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-accent/15" />
                </div>
                {error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
              </div>
            ) : (
              <div className="space-y-3 px-5 py-4">
                <ul className="space-y-2">
                  {results.map((r) => (
                    <li key={r.channel} className="flex items-start justify-between gap-3 rounded-md border border-line px-3 py-2.5 text-sm">
                      <div>
                        <p className="font-medium">{r.channel === "jira" ? "Jira" : "Slack"}: {r.ok ? (r.channel === "jira" ? (r.reused ? `reused ${r.ref}` : `created ${r.ref}`) : "alert posted") : "failed"}</p>
                        {r.detail && <p className="text-[12px] text-ink-2">{r.mock ? `Recorded locally (${r.detail})` : r.detail}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {r.mock && <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn">mock</span>}
                        {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[13px] text-accent hover:underline">Open <ExternalLink className="h-3 w-3" /></a>}
                      </div>
                    </li>
                  ))}
                </ul>
                {(["jira", "slack"] as const).map((ch) => sent?.find((x) => x.channel === ch && results.some((r) => r.channel === ch))).filter((x): x is Sent => !!x).map((s) => (
                  <details key={s.id} className="group rounded-md border border-line">
                    <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-[13px] text-ink-2 hover:text-ink">
                      <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />What was sent to {s.channel === "jira" ? "Jira" : "Slack"}
                    </summary>
                    <pre className="max-h-64 overflow-auto border-t border-line bg-canvas p-3 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-ink">{JSON.stringify(s.payload_json, null, 2)}</pre>
                  </details>
                ))}
              </div>
            )}

            <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
              {!results ? (
                <>
                  <Button onClick={close}>Cancel</Button>
                  <Button variant="primary" onClick={submit} disabled={busy || (!jira && !slack)}>{busy ? "Escalating…" : "Escalate"}</Button>
                </>
              ) : (
                <Button onClick={close}>Done</Button>
              )}
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
