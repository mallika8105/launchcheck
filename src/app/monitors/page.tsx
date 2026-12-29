"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Activity, Plus, Play, Pause, Trash2, X, Lock } from "lucide-react";
import type { MonitorSummary } from "@/lib/monitors/store";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { StatusBadge, type Status } from "@/components/ui/Status";
import { Skeleton } from "@/components/ui/Skeleton";
import { LatencyChart, type ProbePoint } from "@/components/monitors/LatencyChart";
import { fmtDateTime, timeAgo } from "@/lib/client/format";

function health(m: MonitorSummary): { status: Status; label: string } {
  if (!m.isActive) return { status: "WARN", label: "Paused" };
  if (m.lastCheckedAt === null) return { status: "WARN", label: "Pending" };
  if (m.lastHealthy) return { status: "PASS", label: "Healthy" };
  if (m.lastStatus !== null && m.lastStatus < 300) return { status: "WARN", label: "Slow" };
  return { status: "FAIL", label: m.lastStatus ? `Error ${m.lastStatus}` : "Down" };
}

const ms = (v: number | null) => (v == null ? "—" : `${Math.round(v)} ms`);

function AddMonitor({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [f, setF] = useState({ clientName: "", url: "", authHeader: "", latencyThresholdMs: "800" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/monitors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...f, authHeader: f.authHeader || undefined }) });
    setBusy(false);
    if (res.ok) { onCreated(); onClose(); return; }
    const b = await res.json();
    setErrors(Object.fromEntries((b.issues ?? []).map((i: { path: string; message: string }) => [i.path, i.message])));
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/30 px-4 pt-[12vh]" onMouseDown={onClose}>
      <form role="dialog" aria-modal="true" aria-label="Add monitor" onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-line bg-white shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
        <header className="flex items-start justify-between px-5 pt-4">
          <div>
            <h2 className="text-base font-semibold">Add monitor</h2>
            <p className="mt-1 text-[13px] text-ink-2">Probed every minute. Slack is alerted when it goes down, errors, or stays slow.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"><X className="h-4 w-4" /></button>
        </header>
        <div className="space-y-4 px-5 py-4">
          <Field label="Customer" htmlFor="m-client" error={errors.clientName}><Input id="m-client" value={f.clientName} onChange={set("clientName")} placeholder="Acme Retail" autoFocus /></Field>
          <Field label="URL" htmlFor="m-url" error={errors.url}><Input id="m-url" value={f.url} onChange={set("url")} placeholder="https://api.acme.com/health" className="font-mono text-[13px]" /></Field>
          <Field label="Authorization header" htmlFor="m-auth" optional hint="Sent as-is, e.g. Bearer sk_live_… Never shown again after saving.">
            <Input id="m-auth" type="password" autoComplete="off" value={f.authHeader} onChange={set("authHeader")} className="font-mono text-[13px]" />
          </Field>
          <Field label="Latency threshold (ms)" htmlFor="m-thr" error={errors.latencyThresholdMs}><Input id="m-thr" type="number" min={50} max={30000} step={50} value={f.latencyThresholdMs} onChange={set("latencyThresholdMs")} /></Field>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Adding…" : "Add monitor"}</Button>
        </footer>
      </form>
    </div>
  );
}

export default function MonitorsPage() {
  const [monitors, setMonitors] = useState<MonitorSummary[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [points, setPoints] = useState<ProbePoint[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    const d = await (await fetch("/api/monitors")).json();
    setMonitors(d.monitors);
    setSelected((s) => s ?? d.monitors[0]?.id ?? null);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (selected === null) return;
    let live = true;
    fetch(`/api/monitors/${selected}/probes?hours=6`).then((r) => r.json()).then((d) => live && setPoints(d.probes));
    return () => { live = false; };
  }, [selected, monitors]);

  const act = async (id: number, init: RequestInit, path = "") => {
    setBusy(id);
    await fetch(`/api/monitors/${id}${path}`, init);
    setBusy(null);
    load();
  };

  const sel = monitors?.find((m) => m.id === selected);
  const healthy = monitors?.filter((m) => m.isActive && m.lastHealthy).length ?? 0;
  const active = monitors?.filter((m) => m.isActive).length ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Monitors</h1>
          <p className="text-sm text-ink-2">Customer endpoints probed every minute. P50 / P95 over the last 24 hours.</p>
        </div>
        <div className="flex items-center gap-3">
          {monitors && <span className="text-[13px] text-ink-2"><span className="font-medium text-ink">{healthy}</span> of {active} healthy</span>}
          <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add monitor</Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        {monitors === null ? (
          <div className="space-y-3 p-5">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : monitors.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Activity className="mx-auto mb-3 h-6 w-6 text-ink-3" />
            <p className="text-sm font-medium">No monitors yet</p>
            <p className="mt-1 text-[13px] text-ink-2">Add a customer endpoint to track its uptime and P95 latency.</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[12px] whitespace-nowrap text-ink-2">
                <th className="py-2.5 pr-3 pl-5 font-medium">Endpoint</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Uptime 24h</th>
                <th className="px-3 py-2.5 text-right font-medium">P50</th>
                <th className="px-3 py-2.5 text-right font-medium">P95</th>
                <th className="px-3 py-2.5 text-right font-medium">Checks</th>
                <th className="px-3 py-2.5 text-right font-medium">Last check</th>
                <th className="w-0 py-2.5 pr-5" />
              </tr>
            </thead>
            <tbody>
              {monitors.map((m) => {
                const h = health(m);
                const over = m.p95Ms !== null && m.p95Ms > m.latencyThresholdMs;
                return (
                  <tr key={m.id} onClick={() => setSelected(m.id)} className={`cursor-pointer border-b border-line last:border-0 ${selected === m.id ? "bg-accent-soft/50" : "hover:bg-canvas"}`}>
                    <td className="max-w-80 py-3 pr-3 pl-5">
                      <div className="flex items-center gap-1.5 font-medium text-ink">{m.clientName}{m.hasAuth && <Lock className="h-3 w-3 text-ink-3" aria-label="Authenticated" />}</div>
                      <div className="truncate font-mono text-[12px] text-ink-2" title={m.url}>{m.url}</div>
                    </td>
                    <td className="px-3 py-3"><StatusBadge status={h.status} size="sm" label={h.label} /></td>
                    <td className={`px-3 py-3 text-right tabular-nums ${m.uptime24h !== null && m.uptime24h < 99 ? "text-bad" : "text-ink"}`}>{m.uptime24h === null ? "—" : `${Number.isInteger(m.uptime24h) ? m.uptime24h : m.uptime24h.toFixed(2)}%`}</td>
                    <td className="px-3 py-3 text-right text-ink-2 tabular-nums">{ms(m.p50Ms)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <span className={over ? "font-medium text-bad" : "text-ink"}>{ms(m.p95Ms)}</span>
                      <div className="text-[11.5px] text-ink-3">of {m.latencyThresholdMs} ms</div>
                    </td>
                    <td className="px-3 py-3 text-right text-ink-2 tabular-nums">{m.samples24h}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-ink-2" title={m.lastCheckedAt ? fmtDateTime(m.lastCheckedAt) : ""}>{m.lastCheckedAt ? timeAgo(m.lastCheckedAt) : "—"}</td>
                    <td className="py-3 pr-5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        <button title="Check now" aria-label={`Check ${m.clientName} now`} disabled={busy === m.id} onClick={() => act(m.id, { method: "POST" }, "/probe")} className="rounded p-1.5 text-ink-2 hover:bg-canvas hover:text-ink disabled:opacity-40"><Play className="h-4 w-4" /></button>
                        <button title={m.isActive ? "Pause" : "Resume"} aria-label={m.isActive ? `Pause ${m.clientName}` : `Resume ${m.clientName}`} onClick={() => act(m.id, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ isActive: !m.isActive }) })} className="rounded p-1.5 text-ink-2 hover:bg-canvas hover:text-ink">{m.isActive ? <Pause className="h-4 w-4" /> : <Activity className="h-4 w-4" />}</button>
                        <button title="Delete" aria-label={`Delete ${m.clientName}`} onClick={() => window.confirm(`Delete the monitor for ${m.clientName} and its history?`) && act(m.id, { method: "DELETE" })} className="rounded p-1.5 text-ink-2 hover:bg-bad-soft hover:text-bad"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {sel && (
        <Card>
          <CardHeader title={`Latency · ${sel.clientName}`} subtitle="Every probe in the last 6 hours, in milliseconds"
            actions={
              <ul className="flex items-center gap-4 text-[12px] text-ink-2">
                <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#257de0]" />Latency</li>
                <li className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-ink-2" />Threshold</li>
                <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#fbb315]" />Slow</li>
                <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#dc3c3d]" />Failed</li>
              </ul>
            } />
          <div className="px-2 pb-4">{points === null ? <Skeleton className="mx-3 h-64" /> : points.length === 0 ? <p className="px-5 py-10 text-center text-sm text-ink-2">No probes yet.</p> : <LatencyChart points={points} thresholdMs={sel.latencyThresholdMs} />}</div>
        </Card>
      )}

      {adding && <AddMonitor onClose={() => setAdding(false)} onCreated={load} />}
    </div>
  );
}
