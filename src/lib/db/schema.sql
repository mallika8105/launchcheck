-- LaunchCheck schema (idempotent: applied on every server start)

DO $$ BEGIN
  CREATE TYPE audit_status AS ENUM ('PASS', 'WARN', 'FAIL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- One row per pre-flight audit, with every check's structured result
CREATE TABLE IF NOT EXISTS audit_runs (
  id              BIGSERIAL PRIMARY KEY,
  domain          TEXT NOT NULL,
  client_name     TEXT,
  overall_status  audit_status NOT NULL,
  duration_ms     INT NOT NULL,
  input_json      JSONB NOT NULL,          -- what was checked (secrets removed)
  checks_json     JSONB NOT NULL,          -- per-check status, findings, timings
  jira_issue_key  TEXT,
  slack_notified_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_runs_created_idx ON audit_runs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_runs_domain_idx ON audit_runs (domain);

-- Every escalation attempt (real or mock), for an audit trail
CREATE TABLE IF NOT EXISTS escalations (
  id           BIGSERIAL PRIMARY KEY,
  audit_id     BIGINT REFERENCES audit_runs(id) ON DELETE CASCADE,
  endpoint_id  BIGINT,
  channel      TEXT NOT NULL CHECK (channel IN ('jira', 'slack')),
  mock         BOOLEAN NOT NULL,
  ok           BOOLEAN NOT NULL,
  external_ref TEXT,                      -- Jira issue key / Slack response
  detail       TEXT,
  payload_json JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS escalations_audit_idx ON escalations (audit_id);

-- Customer endpoints probed on a schedule
CREATE TABLE IF NOT EXISTS monitored_endpoints (
  id                   BIGSERIAL PRIMARY KEY,
  client_name          TEXT NOT NULL,
  url                  TEXT NOT NULL,
  auth_header          TEXT,              -- e.g. "Bearer sk_test_..." (never returned by the API)
  latency_threshold_ms INT NOT NULL DEFAULT 800 CHECK (latency_threshold_ms > 0),
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  last_alert_at        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS probe_logs (
  id          BIGSERIAL PRIMARY KEY,
  endpoint_id BIGINT NOT NULL REFERENCES monitored_endpoints(id) ON DELETE CASCADE,
  http_status INT,
  latency_ms  INT NOT NULL,
  is_healthy  BOOLEAN NOT NULL,
  error       TEXT,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Serves the P95 query: WHERE endpoint_id = ? AND checked_at > NOW() - interval
CREATE INDEX IF NOT EXISTS probe_logs_endpoint_checked_idx ON probe_logs (endpoint_id, checked_at DESC);
