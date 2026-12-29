"use client";
import Link from "next/link";
import { Clock, User, Headset, Link2 } from "lucide-react";
import type { AuditRun, CheckWithFixes, Fix } from "./types";
import { Card } from "../ui/Card";
import { StatusBadge, StatusIcon, STATUS, type Status } from "../ui/Status";
import { CopyButton } from "../ui/CopyButton";
import { DnsRecordTable } from "./DnsRecordTable";
import { fmtDateTime, fmtMs } from "@/lib/client/format";

const VERDICT: Record<AuditRun["overallStatus"], { title: string; body: string }> = {
  PASS: { title: "Ready to launch", body: "Every check passed. The customer's setup is good to go." },
  WARN: { title: "Ready, with warnings", body: "Nothing blocks launch, but some items are worth fixing." },
  FAIL: { title: "Blocked", body: "Some checks failed. Share the fixes below with the customer." },
};

function TimingBars({ checks, total }: { checks: CheckWithFixes[]; total: number }) {
  const sum = checks.reduce((n, c) => n + c.durationMs, 0);
  const max = Math.max(total, ...checks.map((c) => c.durationMs), 1);
  return (
    <div className="space-y-1.5">
      {checks.map((c) => (
        <div key={c.id} className="grid grid-cols-[150px_1fr_64px] items-center gap-3 text-[12px]">
          <span className="truncate text-ink-2">{c.label}</span>
          <div className="h-2 rounded-full bg-canvas">
            <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, (c.durationMs / max) * 100)}%`, background: STATUS[c.status as Status].chart }} />
          </div>
          <span className="text-right text-ink tabular-nums">{fmtMs(c.durationMs)}</span>
        </div>
      ))}
      <p className="pt-1 text-[12px] text-ink-2">
        All {checks.length} checks ran in parallel: total <span className="font-medium text-ink">{fmtMs(total)}</span> vs {fmtMs(sum)} if run one after another.
      </p>
    </div>
  );
}

function CheckCard({ check }: { check: CheckWithFixes }) {
  return (
    <Card className="flex flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusIcon status={check.status as Status} />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink">{check.label}</h3>
            <p className="truncate font-mono text-[11.5px] text-ink-2" title={check.target}>{check.target}</p>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-3 tabular-nums"><Clock className="h-3 w-3" />{fmtMs(check.durationMs)}</span>
      </header>
      <ul className="flex-1 divide-y divide-line">
        {check.findings.map((f, i) => (
          <li key={i} className="flex gap-2.5 px-4 py-2.5">
            <StatusIcon status={f.status} className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 text-[13px]">
              <p className="text-ink">{f.title}</p>
              {(f.observed || f.expected) && f.status !== "PASS" && (
                <dl className="mt-1 space-y-0.5 text-[12px]">
                  {f.observed && <div className="flex gap-2"><dt className="w-16 shrink-0 text-ink-3">Found</dt><dd className="font-mono break-all text-ink-2">{f.observed}</dd></div>}
                  {f.expected && <div className="flex gap-2"><dt className="w-16 shrink-0 text-ink-3">Expected</dt><dd className="font-mono break-all text-ink-2">{f.expected}</dd></div>}
                </dl>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function FixCard({ fix, index }: { fix: Fix; index: number }) {
  const customer = fix.owner === "customer";
  return (
    <li className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white">{index}</span>
          <div>
            <p className="text-sm font-medium text-ink">{fix.summary}</p>
            <p className="mt-0.5 font-mono text-[11px] text-ink-3">{fix.code}</p>
          </div>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium ${customer ? "bg-accent-soft text-accent" : "bg-canvas text-ink-2 ring-1 ring-line ring-inset"}`}>
          {customer ? <User className="h-3 w-3" /> : <Headset className="h-3 w-3" />}{customer ? "Customer action" : "Support action"}
        </span>
      </div>
      <ol className="mt-2.5 ml-8 list-decimal space-y-1 pl-4 text-[13px] text-ink-2 marker:text-ink-3">
        {fix.steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      {fix.record && <div className="ml-8"><DnsRecordTable record={fix.record} /></div>}
    </li>
  );
}

export function AuditReport({ audit, actions }: { audit: AuditRun; actions?: React.ReactNode }) {
  const v = VERDICT[audit.overallStatus];
  const fixes = audit.checks.flatMap((c) => c.fixes);
  // Customer-facing items first, blocking (FAIL) before warnings.
  const order = (f: Fix) => (f.owner === "customer" ? 0 : 1);
  fixes.sort((a, b) => order(a) - order(b));
  const failing = audit.checks.filter((c) => c.status === "FAIL" || c.status === "ERROR").length;
  const link = typeof window !== "undefined" ? `${window.location.origin}/audits/${audit.id}` : "";

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
          <div className="flex items-start gap-3">
            <StatusIcon status={audit.overallStatus} className="mt-0.5 h-7 w-7" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">{v.title}</h2>
                <StatusBadge status={audit.overallStatus} size="sm" />
              </div>
              <p className="text-[13px] text-ink-2">
                {audit.clientName ? `${audit.clientName} · ` : ""}<span className="font-mono">{audit.domain}</span> · {failing ? `${failing} of ${audit.checks.length} checks failing` : v.body}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">{actions}</div>
        </div>
        <div className="grid gap-6 border-t border-line px-5 py-4 md:grid-cols-[1fr_220px]">
          <TimingBars checks={audit.checks} total={audit.durationMs} />
          <dl className="space-y-1.5 text-[12.5px]">
            <div className="flex justify-between gap-2"><dt className="text-ink-2">Completed in</dt><dd className="font-semibold text-ink tabular-nums">{fmtMs(audit.durationMs)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-ink-2">Audit</dt><dd className="flex items-center gap-1"><Link href={`/audits/${audit.id}`} className="text-accent hover:underline">#{audit.id}</Link>{link && <CopyButton value={link} label="Copy link to this report" />}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-ink-2">Run at</dt><dd className="text-ink">{fmtDateTime(audit.createdAt)}</dd></div>
            {audit.jiraIssueKey && <div className="flex justify-between gap-2"><dt className="text-ink-2">Jira</dt><dd className="flex items-center gap-1 font-mono text-ink"><Link2 className="h-3 w-3" />{audit.jiraIssueKey}</dd></div>}
          </dl>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {audit.checks.map((c) => <CheckCard key={c.id} check={c} />)}
      </div>

      {fixes.length > 0 && (
        <Card>
          <header className="border-b border-line px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">How to fix</h2>
            <p className="text-[13px] text-ink-2">{fixes.length} item{fixes.length > 1 ? "s" : ""}, customer actions first. DNS values are ready to paste.</p>
          </header>
          <ol className="divide-y divide-line">
            {fixes.map((f, i) => <FixCard key={`${f.code}-${i}`} fix={f} index={i + 1} />)}
          </ol>
        </Card>
      )}
    </div>
  );
}
