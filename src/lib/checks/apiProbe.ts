import crypto from "node:crypto";
import { type CheckResult, type Finding, worst } from "./types";

export type AuthMode = "bearer" | "api_key" | "webhook" | "none";

export interface ApiProbeInput {
  url: string;
  authMode: AuthMode;
  /** bearer token or API key value */
  credential?: string;
  /** header for api_key mode (default x-api-key) */
  apiKeyHeader?: string;
  /** webhook signing secret for webhook mode */
  webhookSecret?: string;
  slowMs?: number;
  timeoutMs?: number;
}

export const SIGNATURE_HEADER = "x-launchcheck-signature";

/** Stripe-style signature: t=<unix>,v1=hex(HMAC_SHA256(secret, `${t}.${body}`)). The timestamp lets receivers reject replays. */
export function signWebhook(secret: string, body: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

export function verifyWebhookSignature(secret: string, body: string, header: string | null, toleranceSec = 300, now = Date.now()): boolean {
  const parts = Object.fromEntries((header ?? "").split(",").map((kv) => kv.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || !parts.v1 || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = Buffer.from(signWebhook(secret, body, t).split("v1=")[1]!, "hex");
  const actual = Buffer.from(parts.v1, "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function networkFinding(err: unknown, url: string, timeoutMs: number): Finding {
  const e = err as { name?: string; cause?: { code?: string; message?: string } };
  const code = e.cause?.code ?? "";
  if (e.name === "TimeoutError" || e.name === "AbortError") return { code: "API_TIMEOUT", status: "FAIL", title: `No response within ${timeoutMs} ms`, observed: url };
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return { code: "API_DNS_FAILED", status: "FAIL", title: "API hostname does not resolve", observed: code };
  if (code === "ECONNREFUSED") return { code: "API_UNREACHABLE", status: "FAIL", title: "Connection refused", observed: code };
  if (/CERT|SSL|TLS|SELF_SIGNED|ALTNAME/.test(code)) return { code: "API_TLS_ERROR", status: "FAIL", title: "TLS error calling the API", observed: code };
  return { code: "API_UNREACHABLE", status: "FAIL", title: "Could not reach the API", observed: code || e.cause?.message || String(err) };
}

function statusFinding(status: number, mode: AuthMode): Finding {
  if (status >= 200 && status < 300) {
    return mode === "webhook"
      ? { code: "WEBHOOK_ACCEPTED", status: "PASS", title: `Signed test webhook accepted (${status})` }
      : { code: "API_AUTH_OK", status: "PASS", title: mode === "none" ? `Endpoint responded ${status}` : `Authenticated request succeeded (${status})` };
  }
  if (status === 401) {
    return mode === "webhook"
      ? { code: "WEBHOOK_SIGNATURE_REJECTED", status: "FAIL", title: "Receiver rejected the webhook signature (401)", observed: "401" }
      : { code: "API_401_UNAUTHORIZED", status: "FAIL", title: "Credentials rejected (401 Unauthorized)", observed: "401" };
  }
  if (status === 403) return { code: "API_403_FORBIDDEN", status: "FAIL", title: "Authenticated, but not allowed (403 Forbidden)", observed: "403" };
  if (status === 404) return { code: "API_404_NOT_FOUND", status: "FAIL", title: "Endpoint not found (404)", observed: "404" };
  if (status === 429) return { code: "API_RATE_LIMITED", status: "WARN", title: "Rate limited (429)", observed: "429" };
  if (status >= 500) return { code: "API_5XX", status: "FAIL", title: `Server error (${status})`, observed: String(status) };
  return { code: "API_UNEXPECTED_STATUS", status: "FAIL", title: `Unexpected status ${status}`, observed: String(status), expected: "2xx" };
}

export async function probeApi(input: ApiProbeInput): Promise<CheckResult> {
  const started = performance.now();
  const timeoutMs = input.timeoutMs ?? 3000;
  const slowMs = input.slowMs ?? 1000;
  const findings: Finding[] = [];
  const headers: Record<string, string> = { "user-agent": "LaunchCheck/0.1 (+preflight)", accept: "application/json" };
  let method = "GET";
  let body: string | undefined;

  if (input.authMode === "bearer" && input.credential) headers.authorization = `Bearer ${input.credential}`;
  if (input.authMode === "api_key" && input.credential) headers[(input.apiKeyHeader || "x-api-key").toLowerCase()] = input.credential;
  if (input.authMode === "webhook") {
    method = "POST";
    body = JSON.stringify({ id: `evt_${crypto.randomBytes(8).toString("hex")}`, type: "launchcheck.ping", created: Math.floor(Date.now() / 1000) });
    headers["content-type"] = "application/json";
    if (input.webhookSecret) headers[SIGNATURE_HEADER] = signWebhook(input.webhookSecret, body);
  }

  const send = (h: Record<string, string>) => fetch(input.url, { method, headers: h, body, signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });

  // The authenticated call, and (when credentials are used) the same call without them, in parallel.
  const checkEnforcement = input.authMode === "bearer" || input.authMode === "api_key";
  const anonHeaders = { ...headers };
  delete anonHeaders.authorization;
  delete anonHeaders[(input.apiKeyHeader || "x-api-key").toLowerCase()];

  const t0 = performance.now();
  const [main, anon] = await Promise.allSettled([
    send(headers).then(async (r) => ({ status: r.status, ms: Math.round(performance.now() - t0), text: (await r.text()).slice(0, 300), type: r.headers.get("content-type") })),
    checkEnforcement ? send(anonHeaders).then((r) => r.status) : Promise.resolve(null),
  ]);

  let data: Record<string, unknown> = { method, url: input.url, authMode: input.authMode };
  if (main.status === "rejected") {
    findings.push(networkFinding(main.reason, input.url, timeoutMs));
  } else {
    const r = main.value;
    data = { ...data, httpStatus: r.status, latencyMs: r.ms, contentType: r.type, responsePreview: r.text };
    findings.push(statusFinding(r.status, input.authMode));
    if (r.status < 400) {
      findings.push(
        r.ms > slowMs
          ? { code: "API_SLOW", status: "WARN", title: `Responded in ${r.ms} ms`, observed: `${r.ms} ms`, expected: `under ${slowMs} ms` }
          : { code: "API_LATENCY_OK", status: "PASS", title: `Responded in ${r.ms} ms` },
      );
    }
    if (checkEnforcement && anon.status === "fulfilled" && anon.value !== null && r.status < 300 && anon.value < 300) {
      findings.push({ code: "API_AUTH_NOT_ENFORCED", status: "WARN", title: "Endpoint also answers requests without credentials", observed: `unauthenticated request got ${anon.value}`, expected: "401 or 403" });
    }
  }

  return {
    id: "api_auth",
    label: input.authMode === "webhook" ? "Webhook delivery" : "API authentication",
    target: `${method} ${input.url}`,
    status: worst(findings.map((f) => f.status)),
    durationMs: Math.round(performance.now() - started),
    findings,
    data,
  };
}
