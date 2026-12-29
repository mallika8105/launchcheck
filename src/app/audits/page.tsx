"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { History, Search } from "lucide-react";
import type { AuditSummary } from "@/components/audit/types";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/Status";
import { Skeleton } from "@/components/ui/Skeleton";
import { fmtDateTime, fmtMs, timeAgo } from "@/lib/client/format";

export default function AuditHistoryPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [audits, setAudits] = useState<AuditSummary[] | null>(null);
  const [next, setNext] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setAudits(null);
    fetch(`/api/audits?limit=25${query ? `&q=${encodeURIComponent(query)}` : ""}`)
      .then((r) => r.json())
      .then((d) => { if (live) { setAudits(d.audits); setNext(d.nextCursor); } });
    return () => { live = false; };
  }, [query]);

  const more = async () => {
    const d = await (await fetch(`/api/audits?limit=25&cursor=${next}${query ? `&q=${encodeURIComponent(query)}` : ""}`)).json();
    setAudits((a) => [...(a ?? []), ...d.audits]);
    setNext(d.nextCursor);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Audit history</h1>
          <p className="text-sm text-ink-2">Every pre-flight run, newest first. Open one to share its report.</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }} role="search"
          className="flex h-9 w-72 items-center gap-2 rounded-md border border-line-strong bg-white px-3 focus-within:border-accent">
          <Search className="h-4 w-4 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search domain or customer" aria-label="Search audits" className="w-full bg-transparent text-sm outline-none placeholder:text-ink-3" />
        </form>
      </div>

      <Card className="overflow-hidden">
        {audits === null ? (
          <div className="space-y-3 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : audits.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <History className="mx-auto mb-3 h-6 w-6 text-ink-3" />
            <p className="text-sm font-medium">{query ? "No audits match your search" : "No audits yet"}</p>
            <p className="mt-1 text-[13px] text-ink-2">{query ? "Try part of the domain or customer name." : <Link href="/" className="text-accent hover:underline">Run your first pre-flight check</Link>}</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[12px] whitespace-nowrap text-ink-2">
                <th className="py-2.5 pr-3 pl-5 font-medium">Customer</th>
                <th className="px-3 py-2.5 font-medium">Result</th>
                <th className="px-3 py-2.5 font-medium">Checks</th>
                <th className="px-3 py-2.5 text-right font-medium">Duration</th>
                <th className="px-3 py-2.5 font-medium">Escalation</th>
                <th className="py-2.5 pr-5 pl-3 text-right font-medium">Run</th>
              </tr>
            </thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id} onClick={() => router.push(`/audits/${a.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-canvas">
                  <td className="py-3 pr-3 pl-5">
                    <Link href={`/audits/${a.id}`} className="font-medium text-ink hover:underline" onClick={(e) => e.stopPropagation()}>{a.clientName ?? a.domain}</Link>
                    <div className="font-mono text-[12px] text-ink-2">{a.clientName ? `${a.domain} · ` : ""}#{a.id}</div>
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={a.overallStatus} size="sm" /></td>
                  <td className="px-3 py-3 text-[13px] whitespace-nowrap text-ink-2">
                    {a.failing ? <span className="font-medium text-bad">{a.failing} failing</span> : null}
                    {a.failing && a.warnings ? " · " : null}
                    {a.warnings ? <span className="text-warn">{a.warnings} warning{a.warnings > 1 ? "s" : ""}</span> : null}
                    {!a.failing && !a.warnings ? "All passed" : null}
                  </td>
                  <td className="px-3 py-3 text-right text-ink-2 tabular-nums">{fmtMs(a.durationMs)}</td>
                  <td className="px-3 py-3 font-mono text-[12.5px] text-ink-2">{a.jiraIssueKey ?? "—"}</td>
                  <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap text-ink-2" title={fmtDateTime(a.createdAt)}>{timeAgo(a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {next && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={more}>Load older audits</Button></div>}
      </Card>
    </div>
  );
}
