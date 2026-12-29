import { describe, expect, it } from "vitest";
import { evaluateTls, type HandshakeFacts } from "./tlsChecker";

const NOW = Date.parse("2026-12-29T00:00:00Z");
const base: HandshakeFacts = {
  protocol: "TLSv1.3",
  authorized: true,
  validFrom: "Oct  1 00:00:00 2026 GMT",
  validTo: "Mar 31 23:59:59 2027 GMT",
  subjectAltNames: ["app.acme.com", "*.acme.com"],
  issuer: "Let's Encrypt · R11",
};
const codes = (f: HandshakeFacts) => evaluateTls("app.acme.com", f, NOW).map((x) => x.code);

describe("evaluateTls", () => {
  it("passes a healthy certificate", () => {
    const out = evaluateTls("app.acme.com", base, NOW);
    expect(out.every((f) => f.status === "PASS")).toBe(true);
    expect(out[0]!.title).toBe("Certificate valid for 92 more days");
  });
  it("warns inside 30 days of expiry", () => {
    const out = evaluateTls("app.acme.com", { ...base, validTo: "Jan 12 00:00:00 2027 GMT" }, NOW);
    expect(out[0]).toMatchObject({ code: "SSL_EXPIRING_SOON", status: "WARN", title: "Certificate expires in 14 days" });
  });
  it("fails an expired certificate without also calling it untrusted", () => {
    expect(codes({ ...base, validTo: "Dec 20 00:00:00 2026 GMT", authorized: false, authorizationError: "CERT_HAS_EXPIRED" })).toEqual([
      "SSL_EXPIRED", "SSL_HOSTNAME_OK", "TLS_VERSION_OK",
    ]);
  });
  it("fails a hostname mismatch", () => {
    const out = evaluateTls("app.acme.com", { ...base, subjectAltNames: ["other.com"], hostnameError: "Hostname/IP does not match" }, NOW);
    expect(out[1]).toMatchObject({ code: "SSL_HOSTNAME_MISMATCH", observed: "other.com" });
  });
  it("distinguishes self-signed from an incomplete chain", () => {
    expect(codes({ ...base, authorized: false, authorizationError: "DEPTH_ZERO_SELF_SIGNED_CERT" })).toContain("SSL_SELF_SIGNED");
    expect(codes({ ...base, authorized: false, authorizationError: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" })).toContain("SSL_UNTRUSTED_CHAIN");
  });
  it("treats an unknown root CA as an untrusted chain, not self-signed", () => {
    expect(codes({ ...base, authorized: false, authorizationError: "SELF_SIGNED_CERT_IN_CHAIN" })).toContain("SSL_UNTRUSTED_CHAIN");
  });
  it("reports a hostname mismatch once, not also as an untrusted chain", () => {
    const out = codes({ ...base, authorized: false, authorizationError: "ERR_TLS_CERT_ALTNAME_INVALID", hostnameError: "Hostname/IP does not match" });
    expect(out).toContain("SSL_HOSTNAME_MISMATCH");
    expect(out).not.toContain("SSL_UNTRUSTED_CHAIN");
  });
  it("fails TLS 1.0 / 1.1", () => {
    expect(codes({ ...base, protocol: "TLSv1.1" })).toContain("TLS_VERSION_OUTDATED");
  });
});
