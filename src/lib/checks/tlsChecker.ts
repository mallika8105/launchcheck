import tls, { type PeerCertificate } from "node:tls";
import { type CheckResult, type Finding, normalizeHost, worst } from "./types";

export interface TlsInput {
  host: string;
  port?: number;
  timeoutMs?: number;
}

export interface HandshakeFacts {
  protocol: string | null;
  authorized: boolean;
  authorizationError?: string;
  validFrom: string;
  validTo: string;
  subjectAltNames: string[];
  issuer: string;
  /** result of tls.checkServerIdentity: undefined when the hostname matches */
  hostnameError?: string;
}

const DAY = 86_400_000;
const EXPIRY_WARN_DAYS = 30;
// Errors Node reports through `authorized` that we surface as more specific findings
const NOT_TRUST_ERRORS = new Set(["CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID", "ERR_TLS_CERT_ALTNAME_INVALID"]);
const TRANSIENT = new Set(["ECONNRESET", "EPIPE"]);

/** Pure evaluation of a completed handshake (exported for tests). */
export function evaluateTls(host: string, f: HandshakeFacts, now = Date.now()): Finding[] {
  const findings: Finding[] = [];
  const validTo = Date.parse(f.validTo);
  const validFrom = Date.parse(f.validFrom);
  const daysLeft = Math.floor((validTo - now) / DAY);

  if (validTo < now) {
    findings.push({ code: "SSL_EXPIRED", status: "FAIL", title: `Certificate expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} ago`, observed: `valid to ${f.validTo}` });
  } else if (validFrom > now) {
    findings.push({ code: "SSL_NOT_YET_VALID", status: "FAIL", title: "Certificate is not valid yet", observed: `valid from ${f.validFrom}` });
  } else if (daysLeft < EXPIRY_WARN_DAYS) {
    findings.push({ code: "SSL_EXPIRING_SOON", status: "WARN", title: `Certificate expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`, observed: `valid to ${f.validTo}`, expected: `at least ${EXPIRY_WARN_DAYS} days` });
  } else {
    findings.push({ code: "SSL_VALIDITY_OK", status: "PASS", title: `Certificate valid for ${daysLeft} more days`, observed: `valid to ${f.validTo}` });
  }

  if (f.hostnameError) {
    findings.push({ code: "SSL_HOSTNAME_MISMATCH", status: "FAIL", title: `Certificate does not cover ${host}`, observed: f.subjectAltNames.slice(0, 6).join(", ") || "no SANs", expected: host });
  } else {
    findings.push({ code: "SSL_HOSTNAME_OK", status: "PASS", title: `Certificate covers ${host}` });
  }

  if (!f.authorized && f.authorizationError && !NOT_TRUST_ERRORS.has(f.authorizationError)) {
    // DEPTH_ZERO_SELF_SIGNED_CERT = the leaf signs itself; SELF_SIGNED_CERT_IN_CHAIN = chain ends at an unknown root
    const selfSigned = f.authorizationError === "DEPTH_ZERO_SELF_SIGNED_CERT";
    findings.push({
      code: selfSigned ? "SSL_SELF_SIGNED" : "SSL_UNTRUSTED_CHAIN",
      status: "FAIL",
      title: selfSigned ? "Certificate is self-signed" : "Certificate chain is not trusted",
      observed: f.authorizationError,
      expected: "a certificate from a public CA with the full intermediate chain",
    });
  } else if (f.authorized) {
    findings.push({ code: "SSL_CHAIN_OK", status: "PASS", title: `Trusted chain (${f.issuer})` });
  }

  if (f.protocol === "TLSv1" || f.protocol === "TLSv1.1") {
    findings.push({ code: "TLS_VERSION_OUTDATED", status: "FAIL", title: `${f.protocol} is deprecated`, observed: f.protocol, expected: "TLSv1.2 or TLSv1.3" });
  } else if (f.protocol) {
    findings.push({ code: "TLS_VERSION_OK", status: "PASS", title: `Negotiated ${f.protocol}` });
  }
  return findings;
}

function sans(cert: PeerCertificate): string[] {
  return (cert.subjectaltname ?? "").split(",").map((s) => s.trim().replace(/^DNS:/, "")).filter(Boolean);
}

function handshake(host: string, port: number, timeoutMs: number): Promise<HandshakeFacts> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: false, // we want to inspect bad certificates, not just refuse them
      minVersion: "TLSv1",
      timeout: timeoutMs,
    });
    socket.once("secureConnect", () => {
      const cert = socket.getPeerCertificate();
      const facts: HandshakeFacts = {
        protocol: socket.getProtocol(),
        authorized: socket.authorized,
        authorizationError: socket.authorizationError ? String(socket.authorizationError) : undefined,
        validFrom: cert.valid_from,
        validTo: cert.valid_to,
        subjectAltNames: sans(cert),
        issuer: [cert.issuer?.O, cert.issuer?.CN].filter(Boolean).join(" · ") || "unknown issuer",
        hostnameError: tls.checkServerIdentity(host, cert)?.message,
      };
      socket.end();
      resolve(facts);
    });
    socket.once("timeout", () => {
      socket.destroy();
      reject(Object.assign(new Error(`no TLS handshake within ${timeoutMs} ms`), { code: "ETIMEDOUT" }));
    });
    socket.once("error", reject);
  });
}

export async function checkTls(input: TlsInput): Promise<CheckResult> {
  const started = performance.now();
  const host = normalizeHost(input.host);
  const port = input.port ?? 443;
  const target = `${host}:${port}`;
  const timeoutMs = input.timeoutMs ?? 3000;
  try {
    let facts: HandshakeFacts;
    try {
      facts = await handshake(host, port, timeoutMs);
    } catch (err) {
      // One retry for a connection reset mid-handshake, if there is time left in the budget.
      const elapsed = performance.now() - started;
      if (!TRANSIENT.has((err as { code?: string }).code ?? "") || elapsed > timeoutMs / 2) throw err;
      facts = await handshake(host, port, Math.max(500, timeoutMs - elapsed));
    }
    const findings = evaluateTls(host, facts);
    return {
      id: "tls",
      label: "SSL / TLS",
      target,
      status: worst(findings.map((f) => f.status)),
      durationMs: Math.round(performance.now() - started),
      findings,
      data: { ...facts },
    };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const outdated = /protocol|version/i.test(e.message ?? "");
    const finding: Finding = outdated
      ? { code: "TLS_VERSION_OUTDATED", status: "FAIL", title: "Server only offers an outdated TLS version", observed: e.message, expected: "TLSv1.2 or TLSv1.3" }
      : { code: "TLS_CONNECT_FAILED", status: "FAIL", title: `Could not open a TLS connection to ${target}`, observed: e.code ?? e.message };
    return { id: "tls", label: "SSL / TLS", target, status: "FAIL", durationMs: Math.round(performance.now() - started), findings: [finding], error: e.message };
  }
}
