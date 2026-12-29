import { describe, expect, it } from "vitest";
import { withTimeout } from "./engine";
import type { CheckResult } from "../checks/types";
import { auditInputSchema, redactInput } from "./input";

const slow = (ms: number) => new Promise<CheckResult>((r) => setTimeout(() => r({ id: "tls", label: "SSL / TLS", target: "x", status: "PASS", durationMs: ms, findings: [] }), ms));

describe("withTimeout", () => {
  it("returns the check result when it finishes in time", async () => {
    expect((await withTimeout("tls", "x", slow(10), 200)).status).toBe("PASS");
  });
  it("turns an overrunning check into an ERROR result instead of hanging the audit", async () => {
    const t0 = Date.now();
    const r = await withTimeout("tls", "x", slow(1000), 100);
    expect(r.status).toBe("ERROR");
    expect(r.findings[0]!.code).toBe("CHECK_TIMEOUT");
    expect(Date.now() - t0).toBeLessThan(400);
  });
});

describe("audit input", () => {
  it("normalises a pasted URL into a domain", () => {
    expect(auditInputSchema.parse({ domain: "https://Acme.com/login" }).domain).toBe("acme.com");
  });
  it("rejects nonsense domains and bad SPF includes", () => {
    expect(auditInputSchema.safeParse({ domain: "not a domain" }).success).toBe(false);
    expect(auditInputSchema.safeParse({ domain: "acme.com", email: { expectedSpfInclude: "_spf.x.com" } }).success).toBe(false);
  });
  it("redacts credentials before they are stored", () => {
    const input = auditInputSchema.parse({ domain: "acme.com", api: { url: "https://api.acme.com", authMode: "bearer", credential: "sk_live_abcdef1234" } });
    expect(redactInput(input).api.credential).toBe("••••••••1234");
  });
});
