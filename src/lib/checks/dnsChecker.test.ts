import { describe, expect, it } from "vitest";
import { checkWebDns } from "./dnsChecker";
import { fakeResolver } from "./fakeResolver";

const zone = {
  "app.acme.com": { cname: ["edge.launchcheck.app"], a: ["203.0.113.10"], txt: [["launchcheck-verify=abc123"]] },
  "old.acme.com": { cname: ["acme.herokuapp.com"], a: ["198.51.100.4"] },
  "acme.com": { a: ["203.0.113.10", "203.0.113.11"] },
};
const resolver = fakeResolver(zone);
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

describe("checkWebDns", () => {
  it("passes when the CNAME and verification TXT match", async () => {
    const r = await checkWebDns({ hostname: "App.Acme.com.", expectedCname: "edge.launchcheck.app", verificationTxt: "launchcheck-verify=abc123" }, resolver);
    expect(r.status).toBe("PASS");
    expect(codes(r)).toEqual(["DNS_CNAME_OK", "DNS_VERIFICATION_TXT_OK"]);
  });

  it("flags a CNAME that points somewhere else", async () => {
    const r = await checkWebDns({ hostname: "old.acme.com", expectedCname: "edge.launchcheck.app" }, resolver);
    expect(r.status).toBe("FAIL");
    expect(r.findings[0]).toMatchObject({ code: "DNS_CNAME_MISMATCH", observed: "acme.herokuapp.com", expected: "CNAME edge.launchcheck.app" });
  });

  it("flags a host with an A record but no CNAME", async () => {
    const r = await checkWebDns({ hostname: "acme.com", expectedCname: "edge.launchcheck.app" }, resolver);
    expect(codes(r)).toEqual(["DNS_CNAME_MISSING"]);
  });

  it("checks apex domains against expected IPs", async () => {
    const ok = await checkWebDns({ hostname: "acme.com", expectedIps: ["203.0.113.10"] }, resolver);
    expect(ok.status).toBe("PASS");
    const bad = await checkWebDns({ hostname: "acme.com", expectedIps: ["203.0.113.99"] }, resolver);
    expect(bad.findings[0]).toMatchObject({ code: "DNS_A_MISMATCH", status: "FAIL" });
  });

  it("reports a name that does not resolve at all", async () => {
    const r = await checkWebDns({ hostname: "missing.acme.com", expectedCname: "edge.launchcheck.app" }, resolver);
    expect(codes(r)).toEqual(["DNS_NO_RECORDS"]);
  });

  it("reports a missing verification TXT record", async () => {
    const r = await checkWebDns({ hostname: "app.acme.com", expectedCname: "edge.launchcheck.app", verificationTxt: "launchcheck-verify=zzz" }, resolver);
    expect(r.status).toBe("FAIL");
    expect(r.findings[1]).toMatchObject({ code: "DNS_VERIFICATION_TXT_MISSING", expected: "launchcheck-verify=zzz" });
  });

  it("surfaces resolver failures instead of claiming the name is missing", async () => {
    const r = await checkWebDns({ hostname: "app.acme.com" }, fakeResolver(zone, { failWith: "ETIMEOUT" }));
    expect(r.findings[0]).toMatchObject({ code: "DNS_LOOKUP_FAILED" });
  });
});
