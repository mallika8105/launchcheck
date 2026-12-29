import { describe, expect, it } from "vitest";
import { insertInclude, relativeHost, remediate } from "./remediation";
import { auditInputSchema } from "./input";
import type { Finding } from "../checks/types";

const input = auditInputSchema.parse({
  domain: "acme.com",
  web: { hostname: "app.acme.com", expectedCname: "edge.launchcheck.app" },
  email: { dkimSelector: "lc1", expectedSpfInclude: "include:_spf.launchcheck.app" },
});
const fail = (code: string, extra: Partial<Finding> = {}): Finding => ({ code, status: "FAIL", title: code, ...extra });

describe("remediate", () => {
  it("ignores passing findings", () => expect(remediate({ code: "DNS_CNAME_OK", status: "PASS", title: "" }, input)).toBeNull());

  it("gives the exact CNAME record with a panel-relative host", () => {
    expect(remediate(fail("DNS_CNAME_MISMATCH", { observed: "acme.herokuapp.com" }), input)?.record).toEqual({ type: "CNAME", host: "app", value: "edge.launchcheck.app" });
  });

  it("edits the existing SPF record instead of adding a second one", () => {
    const fix = remediate(fail("SPF_INCLUDE_MISSING", { observed: "v=spf1 include:_spf.google.com ~all" }), input)!;
    expect(fix.record?.value).toBe("v=spf1 include:_spf.google.com include:_spf.launchcheck.app ~all");
    expect(fix.steps.join(" ")).toContain("Don't create a second one");
  });

  it("names the DKIM record after the selector", () => {
    expect(remediate(fail("DKIM_MISSING"), input)?.record?.host).toBe("lc1._domainkey");
  });

  it("routes server-side problems to support and config problems to the customer", () => {
    expect(remediate(fail("API_5XX", { observed: "503" }), input)?.owner).toBe("support");
    expect(remediate(fail("API_401_UNAUTHORIZED"), input)?.owner).toBe("customer");
  });

  it("has a fix for every failure code the checkers can emit", () => {
    const codes = ["DNS_CNAME_MISSING", "DNS_A_MISMATCH", "DNS_NO_RECORDS", "DNS_VERIFICATION_TXT_MISSING", "DNS_LOOKUP_FAILED", "SPF_MISSING", "SPF_MULTIPLE", "SPF_PERMISSIVE_ALL", "SPF_NEUTRAL_ALL", "SPF_NO_ALL", "SPF_INVALID_SYNTAX", "SPF_TOO_MANY_LOOKUPS", "DKIM_INVALID", "DKIM_REVOKED", "DMARC_MISSING", "DMARC_MONITOR_ONLY", "SSL_EXPIRED", "SSL_EXPIRING_SOON", "SSL_HOSTNAME_MISMATCH", "SSL_SELF_SIGNED", "SSL_UNTRUSTED_CHAIN", "SSL_NOT_YET_VALID", "TLS_VERSION_OUTDATED", "TLS_CONNECT_FAILED", "API_403_FORBIDDEN", "API_404_NOT_FOUND", "API_TIMEOUT", "API_SLOW", "API_RATE_LIMITED", "API_DNS_FAILED", "API_UNREACHABLE", "API_TLS_ERROR", "API_UNEXPECTED_STATUS", "API_AUTH_NOT_ENFORCED", "WEBHOOK_SIGNATURE_REJECTED", "CHECK_TIMEOUT"];
    for (const c of codes) {
      const fix = remediate(fail(c), input);
      expect(fix?.code, c).toBe(c);
      expect(fix?.steps.length, c).toBeGreaterThan(0);
    }
  });
});

describe("helpers", () => {
  it("relativeHost", () => {
    expect(relativeHost("acme.com", "acme.com")).toBe("@");
    expect(relativeHost("app.eu.acme.com", "acme.com")).toBe("app.eu");
  });
  it("insertInclude keeps redirect/all last", () => {
    expect(insertInclude("v=spf1 mx -all", "include:x.com")).toBe("v=spf1 mx include:x.com -all");
    expect(insertInclude("v=spf1 mx", "include:x.com")).toBe("v=spf1 mx include:x.com ~all");
  });
});
