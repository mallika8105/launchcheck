import { pool } from "../db";
import { sendSlack } from "../integrations/escalate";
import { slackProbeAlert } from "../integrations/payloads";
import { alertReason, inCooldown, percentile, ROLLING_WINDOW, type ProbeOutcome } from "./alerting";
import type { MonitorRow } from "./store";

const PROBE_TIMEOUT_MS = 5000;

async function httpProbe(m: MonitorRow): Promise<ProbeOutcome> {
  const headers: Record<string, string> = { "user-agent": "LaunchCheck/0.1 (+health-probe)" };
  if (m.auth_header) headers.authorization = m.auth_header;
  const t0 = performance.now();
  try {
    const res = await fetch(m.url, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: "manual" });
    await res.arrayBuffer();
    return { httpStatus: res.status, latencyMs: Math.round(performance.now() - t0) };
  } catch (err) {
    const e = err as { name?: string; cause?: { code?: string } };
    return { httpStatus: null, latencyMs: Math.round(performance.now() - t0), error: e.name === "TimeoutError" ? `timeout after ${PROBE_TIMEOUT_MS} ms` : (e.cause?.code ?? String(err)) };
  }
}

/** Probes one endpoint, stores the result, and alerts Slack when the rules say so. */
export async function runProbe(m: MonitorRow) {
  const out = await httpProbe(m);
  const healthy = out.httpStatus !== null && out.httpStatus >= 200 && out.httpStatus < 300 && out.latencyMs <= m.latency_threshold_ms;
  await pool.query(
    "INSERT INTO probe_logs (endpoint_id, http_status, latency_ms, is_healthy, error) VALUES ($1, $2, $3, $4, $5)",
    [m.id, out.httpStatus, out.latencyMs, healthy, out.error ?? null],
  );

  const { rows } = await pool.query<{ latency_ms: number }>(
    "SELECT latency_ms FROM probe_logs WHERE endpoint_id = $1 AND http_status BETWEEN 200 AND 299 ORDER BY checked_at DESC LIMIT $2",
    [m.id, ROLLING_WINDOW],
  );
  const recent = rows.map((r) => r.latency_ms);
  const reason = alertReason(out, recent, m.latency_threshold_ms);
  let alerted = false;
  if (reason && !inCooldown(m.last_alert_at)) {
    const p95 = percentile(recent, 95);
    const r = await sendSlack(slackProbeAlert({ clientName: m.client_name, url: m.url }, { ...out, reason, p95 }), { endpointId: m.id });
    if (r.ok) {
      await pool.query("UPDATE monitored_endpoints SET last_alert_at = NOW() WHERE id = $1", [m.id]);
      alerted = true;
    }
  }
  return { ...out, healthy, alerted, reason };
}
