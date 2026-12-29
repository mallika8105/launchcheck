# LaunchCheck

**Pre-flight diagnostics for SaaS customer onboarding.** Enter a customer's domain, DKIM selector and API details. LaunchCheck checks web DNS, SPF/DKIM/DMARC, the TLS certificate and API authentication **in parallel**, and returns a pass/fail report in a few seconds. Every failure comes with fix steps the customer can follow, including the exact DNS record to add, and one click escalates to Jira and Slack.

![Audit report](docs/screenshots/audit-report.png)

**Stack:** Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS · Node.js `dns` / `tls` · PostgreSQL 16 · Jira Cloud REST API v3 · Slack incoming webhooks · node-cron · Recharts · Zod · Vitest · Docker/Podman · GitHub Actions

---

## What it checks

| Check | How | Example findings |
|---|---|---|
| **Web DNS** | `dns.resolve4/resolveCname/resolveTxt` against the expected CNAME target or IPs, plus the ownership TXT token | `DNS_CNAME_MISMATCH`, `DNS_CNAME_MISSING`, `DNS_A_MISMATCH`, `DNS_VERIFICATION_TXT_MISSING` |
| **Email authentication** | Parses SPF (RFC 7208) and checks syntax, a single record, the required `include:`, `+all`, and the 10-lookup limit. Checks the DKIM key at `{selector}._domainkey.{domain}` (`v=DKIM1`, non-empty `p=`) and the DMARC policy | `SPF_MISSING`, `SPF_MULTIPLE`, `SPF_INCLUDE_MISSING`, `SPF_PERMISSIVE_ALL`, `DKIM_REVOKED`, `DMARC_MONITOR_ONLY` |
| **SSL / TLS** | Real TLS handshake on :443 with `tls.connect`. Reads `getPeerCertificate()`, runs `checkServerIdentity()` for SAN match, and checks chain trust and the negotiated protocol | `SSL_EXPIRED`, `SSL_EXPIRING_SOON` (< 30 days), `SSL_HOSTNAME_MISMATCH`, `SSL_SELF_SIGNED`, `SSL_UNTRUSTED_CHAIN`, `TLS_VERSION_OUTDATED` |
| **API / webhook auth** | Calls the customer's endpoint with a bearer token, an API-key header, or a **signed webhook ping** (`t=<ts>,v1=<HMAC-SHA256>`, replay-protected). Measures latency and re-sends without credentials to catch endpoints that don't enforce auth | `API_401_UNAUTHORIZED`, `API_403_FORBIDDEN`, `API_5XX`, `API_TIMEOUT`, `API_SLOW`, `API_AUTH_NOT_ENFORCED`, `WEBHOOK_SIGNATURE_REJECTED` |

Every non-passing code maps to a **fix** in [`remediation.ts`](src/lib/audit/remediation.ts):
- **owner:** the customer or support
- **steps:** in plain English
- **a ready-to-paste DNS record:** type, panel-relative name, value. SPF fixes *edit* the existing record rather than adding a second one, because two SPF records break mail.

## Features

- **Parallel audit engine.** `Promise.allSettled` over all checks, each wrapped in a **3.5 s budget**. A stuck check becomes an `ERROR` result instead of hanging the audit, so total time ≈ the slowest check, not the sum. The report includes timing bars that show this.
- **L2 escalation.** Creates a Jira issue (`POST /rest/api/3/issue`, description in Atlassian Document Format with the findings and a JSON diagnostic snapshot), then posts a Slack Block Kit alert that links to it. Repeat clicks reuse the existing ticket, and every attempt is logged in `escalations`. `MOCK_INTEGRATIONS=true` (the default) records everything locally, so the app works without any accounts.
- **Scheduled health probes.** `node-cron`, started from `instrumentation.ts`, probes saved customer endpoints every minute and stores each result in `probe_logs`. The Monitors page shows uptime, P50/P95 against the threshold, and a latency chart. Slack alerts fire when an endpoint is down or erroring, or when slowness is **sustained** (3 of the last 10 probes over the threshold, so one outlier doesn't page anyone), with a 15-minute cooldown.
- **Secrets stay out of storage.** API keys and webhook secrets are only used during the check. Reports store them masked (`••••••••7d6c`), and monitor auth headers are never returned by the API.
- **Built-in demo customer API** (`/api/demo/customer-api`, `/api/demo/webhook-receiver`) with `?delay=`, `?fail=` and `?flaky=` options, so every path can be demoed offline.

## Results

### Under 5 seconds: `npm run benchmark`

The script runs 24 audits through the real API (validation, 4 parallel checks, Postgres write) against production domains and deliberately broken TLS hosts from badssl.com. Real output (29 Dec 2026, MacBook on a home network):

```
────────────────────────────────────────────────────────────────────────
 target                    result    wall time   slowest check
────────────────────────────────────────────────────────────────────────
 github.com                PASS        1968 ms   Web DNS 1949 ms
 stripe.com                PASS        1786 ms   Email authentication 1765 ms
 razorpay.com              PASS         960 ms   Email authentication 938 ms
 cloudflare.com            FAIL         201 ms   Web DNS 178 ms
 atlassian.com             PASS         195 ms   Web DNS 173 ms
 expired.badssl.com        FAIL         964 ms   SSL / TLS 946 ms
 wrong.host.badssl.com     FAIL        1972 ms   SSL / TLS 1952 ms
 self-signed.badssl.com    FAIL         988 ms   SSL / TLS 967 ms
────────────────────────────────────────────────────────────────────────
 audits run            24 (3 rounds x 8 targets, 4 checks each)
 p50 / p95 / max       960 / 2991 / 3025 ms
 under 5 seconds       24 of 24 (100.0%)
────────────────────────────────────────────────────────────────────────
```

(The table lists the last round. cloudflare.com fails because it doesn't publish the `google` DKIM selector the benchmark asks for. That's a real finding, not an error.)

### Manual baseline vs LaunchCheck

The same checks by hand. Times are rough estimates for one engineer, not measurements:

| Step | Manual | Estimate |
|---|---|---|
| Web DNS | `dig app.acme.com CNAME`, `dig A`, `dig TXT` and compare against the onboarding doc | 2–3 min |
| Email | `dig TXT acme.com`, read SPF by eye, count lookups, `dig TXT lc1._domainkey.acme.com`, `dig TXT _dmarc.acme.com` | 3–4 min |
| TLS | `openssl s_client -connect app.acme.com:443 -servername app.acme.com \| openssl x509 -noout -dates -ext subjectAltName` | 2 min |
| API | Postman request with the customer's key, then again without it | 2–3 min |
| Escalation | Write a Jira ticket with the findings and JSON, post in Slack | 3–4 min |
| **Total** | | **~12–15 min** |

With LaunchCheck it's filling in the form, getting the report in ~1–3 s, and one click to escalate: **under 30 seconds** end to end.

### Tests: `npm test`

**72 Vitest tests** across 9 files:
- DNS checks against a fake resolver
- SPF, DKIM and DMARC parsing edge cases
- TLS evaluation for expired, expiring, mismatched, self-signed, untrusted-root and TLS 1.1 certificates
- API probes against a local HTTP server (401/403/404/5xx, timeouts, refused connections, unenforced auth, signed webhooks and replay protection)
- the timeout wrapper, input validation and redaction
- a fix for every failure code
- Jira ADF and Slack payloads
- alerting rules
- DNS fallback behaviour

### P95 latency (SQL)

```sql
SELECT endpoint_id,
       ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)::numeric, 2) AS p95_ms
  FROM probe_logs
 WHERE checked_at > NOW() - INTERVAL '24 hours'
 GROUP BY endpoint_id;
```

It runs with P50 and uptime in [`monitors/store.ts`](src/lib/monitors/store.ts) and is served by the index on `(endpoint_id, checked_at DESC)`.

## Screens

| Escalate to L2 | Monitors |
|---|---|
| ![Escalation](docs/screenshots/escalate.png) | ![Monitors](docs/screenshots/monitors.png) |

![Audit history](docs/screenshots/history.png)

## Run it locally

Requirements: Node 22+, and Podman or Docker.

```bash
cp .env.example .env
podman compose up -d postgres     # or: docker compose up -d postgres
npm install
npm run dev                       # http://localhost:3000 (schema is applied on start)
npm run seed:demo                 # optional: three demo monitors
```

On the New audit page, pick **Try an example → Misconfigured customer** to see every check fail with its fixes.

Everything in containers instead:

```bash
podman compose up -d --build      # app on http://localhost:3001
LC_URL=http://localhost:3001 npm run seed:demo
```

Other scripts: `npm test`, `npm run typecheck`, `npm run benchmark`, `npm run db:migrate`.

### Real Jira and Slack

1. Create a free Jira Cloud site and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens), and a Slack [incoming webhook](https://api.slack.com/messaging/webhooks).
2. Set these in `.env`:
   ```
   MOCK_INTEGRATIONS=false
   JIRA_BASE_URL=https://your-team.atlassian.net
   JIRA_EMAIL=you@example.com
   JIRA_API_TOKEN=...
   JIRA_PROJECT_KEY=ONB
   SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
   ```
3. Restart the app. The header badge switches from "mock mode" to "live".

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/audit` | Run and store an audit (`201` with the full report, `400` with field errors) |
| GET | `/api/audits?q=&cursor=` | Audit history (keyset pagination) |
| GET | `/api/audits/:id` | One report, with fixes |
| POST / GET | `/api/audits/:id/escalate` | Escalate to Jira/Slack / list what was sent |
| GET / POST | `/api/monitors` | List monitors with uptime, P50, P95 / add one |
| PATCH / DELETE | `/api/monitors/:id` | Pause/resume, change threshold / delete |
| POST | `/api/monitors/:id/probe` | Check now |
| GET | `/api/monitors/:id/probes?hours=6` | Probe history for the chart |
| GET | `/api/integrations` | Whether Jira/Slack are live or mocked (no secrets) |

## Design notes (things learned while building it)

- **DNS resolvers misbehave with large answers.** github.com has 24 TXT records (~2 KB), more than fits in a normal DNS reply, so the resolver has to retry over TCP. The home router *refused* those retries (`EREFUSED`), and Podman's container DNS answered *"not found"*. That made SPF look missing. So the resolver goes system → 8.8.8.8 → 1.1.1.1, one try and ~1 s each, and **confirms a negative TXT answer** on the fallback before reporting "No SPF record". (Giving one resolver both public servers was ~20× slower than chaining them.)
- **Inspect bad certificates rather than refusing them.** `tls.connect({ rejectUnauthorized: false })` completes the handshake so the report can explain *why* a certificate is bad. Node reports a hostname mismatch through `authorizationError` (`ERR_TLS_CERT_ALTNAME_INVALID`), so it's de-duplicated against the explicit `checkServerIdentity()` result. `SELF_SIGNED_CERT_IN_CHAIN` (unknown root CA) is reported differently from `DEPTH_ZERO_SELF_SIGNED_CERT` (self-signed leaf).
- **P95 over a few samples is the maximum.** With 5 probes, one 2-second outlier gives a P95 of 1620 ms. Alerting on it would page people for noise, so latency alerts need sustained slowness. P95 is still reported in the alert and charted.
- **Next.js 16 Cache Components.** Client hooks that read the URL (`usePathname`, `useParams`) must sit under `<Suspense>`. A route handler that reads only env vars gets **prerendered at build time** unless it calls `connection()`; the production build caught this for `/api/integrations`.
- **One ticket per audit.** Escalation stores the Jira key on the audit, so a double-click or a retry after a Slack failure never opens a second ticket.

## Project layout

```
launchcheck/
├── src/
│   ├── app/                     # pages: / (new audit), /audits, /audits/[id], /monitors
│   │   └── api/                 # audit, audits, escalate, monitors, integrations, demo
│   ├── components/              # audit form + report, escalate dialog, latency chart, ui/
│   ├── lib/
│   │   ├── checks/              # dnsChecker, emailAuthChecker, tlsChecker, apiProbe, resolver (+ tests)
│   │   ├── audit/               # input schema, parallel engine, remediation, store (+ tests)
│   │   ├── integrations/        # Jira + Slack payloads and escalation (+ tests)
│   │   ├── monitors/            # alerting rules, probe runner, node-cron scheduler, store (+ tests)
│   │   └── db/                  # schema.sql, pool, migrations
│   └── instrumentation.ts       # applies the schema and starts the scheduler on server start
├── scripts/                     # benchmark-audit.ts, seed-demo.ts, migrate.ts
├── Dockerfile                   # standalone Next.js image
├── docker-compose.yml           # Postgres 16 (+ app)
└── .github/workflows/ci.yml     # typecheck, tests, production build
```
