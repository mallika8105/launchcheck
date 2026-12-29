import { ensureSchema, pool } from "../db";

export interface MonitorRow {
  id: number;
  client_name: string;
  url: string;
  auth_header: string | null;
  latency_threshold_ms: number;
  is_active: boolean;
  last_alert_at: Date | null;
  created_at: Date;
}

/** Monitor as returned by the API: the auth header value never leaves the server. */
export interface MonitorSummary {
  id: number;
  clientName: string;
  url: string;
  hasAuth: boolean;
  latencyThresholdMs: number;
  isActive: boolean;
  lastAlertAt: string | null;
  samples24h: number;
  uptime24h: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  lastStatus: number | null;
  lastHealthy: boolean | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
}

export async function listMonitors(): Promise<MonitorSummary[]> {
  await ensureSchema();
  // P95/P50 over the last 24 hours, per endpoint (the query from the README).
  const { rows } = await pool.query(
    `WITH stats AS (
       SELECT endpoint_id,
              COUNT(*)::int AS samples,
              ROUND(100.0 * AVG(CASE WHEN is_healthy THEN 1 ELSE 0 END), 2)::float AS uptime,
              ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY latency_ms)::numeric, 2)::float AS p50_ms,
              ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)::numeric, 2)::float AS p95_ms
         FROM probe_logs
        WHERE checked_at > NOW() - INTERVAL '24 hours'
        GROUP BY endpoint_id
     )
     SELECT m.*, s.samples, s.uptime, s.p50_ms, s.p95_ms,
            last.http_status AS last_status, last.is_healthy AS last_healthy, last.latency_ms AS last_latency,
            last.error AS last_error, last.checked_at AS last_checked_at
       FROM monitored_endpoints m
       LEFT JOIN stats s ON s.endpoint_id = m.id
       LEFT JOIN LATERAL (
         SELECT http_status, is_healthy, latency_ms, error, checked_at FROM probe_logs
          WHERE endpoint_id = m.id ORDER BY checked_at DESC LIMIT 1
       ) last ON TRUE
      ORDER BY m.id`,
  );
  return rows.map((r) => ({
    id: r.id,
    clientName: r.client_name,
    url: r.url,
    hasAuth: !!r.auth_header,
    latencyThresholdMs: r.latency_threshold_ms,
    isActive: r.is_active,
    lastAlertAt: r.last_alert_at?.toISOString() ?? null,
    samples24h: r.samples ?? 0,
    uptime24h: r.uptime ?? null,
    p50Ms: r.p50_ms ?? null,
    p95Ms: r.p95_ms ?? null,
    lastStatus: r.last_status ?? null,
    lastHealthy: r.last_healthy ?? null,
    lastLatencyMs: r.last_latency ?? null,
    lastError: r.last_error ?? null,
    lastCheckedAt: r.last_checked_at?.toISOString() ?? null,
  }));
}

export async function getMonitorRow(id: number): Promise<MonitorRow | null> {
  await ensureSchema();
  const { rows } = await pool.query<MonitorRow>("SELECT * FROM monitored_endpoints WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export async function activeMonitorRows(): Promise<MonitorRow[]> {
  await ensureSchema();
  return (await pool.query<MonitorRow>("SELECT * FROM monitored_endpoints WHERE is_active ORDER BY id")).rows;
}

export async function createMonitor(m: { clientName: string; url: string; authHeader?: string; latencyThresholdMs: number }) {
  await ensureSchema();
  const { rows } = await pool.query<MonitorRow>(
    "INSERT INTO monitored_endpoints (client_name, url, auth_header, latency_threshold_ms) VALUES ($1, $2, $3, $4) RETURNING *",
    [m.clientName, m.url, m.authHeader || null, m.latencyThresholdMs],
  );
  return rows[0]!;
}

export async function updateMonitor(id: number, patch: { isActive?: boolean; latencyThresholdMs?: number }) {
  await ensureSchema();
  const { rowCount } = await pool.query(
    "UPDATE monitored_endpoints SET is_active = COALESCE($2, is_active), latency_threshold_ms = COALESCE($3, latency_threshold_ms) WHERE id = $1",
    [id, patch.isActive ?? null, patch.latencyThresholdMs ?? null],
  );
  return rowCount === 1;
}

export async function deleteMonitor(id: number) {
  await ensureSchema();
  return (await pool.query("DELETE FROM monitored_endpoints WHERE id = $1", [id])).rowCount === 1;
}

export async function probeSeries(id: number, hours: number) {
  await ensureSchema();
  const { rows } = await pool.query(
    `SELECT checked_at, latency_ms, http_status, is_healthy, error FROM probe_logs
      WHERE endpoint_id = $1 AND checked_at > NOW() - ($2 || ' hours')::interval
      ORDER BY checked_at`,
    [id, String(hours)],
  );
  return rows.map((r) => ({ at: r.checked_at.toISOString(), latencyMs: r.latency_ms, status: r.http_status, healthy: r.is_healthy, error: r.error }));
}
