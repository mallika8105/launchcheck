import { describe, expect, it } from "vitest";
import { analyzeDkim, analyzeDmarc, analyzeSpf, checkEmailAuth } from "./emailAuthChecker";
import { fakeResolver } from "./fakeResolver";

const codes = (fs: { code: string }[]) => fs.map((f) => f.code);
const INC = "include:_spf.launchcheck.app";

describe("analyzeSpf", () => {
  it("accepts a valid record with the required include", () => {
    expect(codes(analyzeSpf(["v=spf1 include:_spf.google.com include:_spf.launchcheck.app ~all"], INC))).toEqual(["SPF_INCLUDE_OK"]);
  });
  it("accepts a valid record when no include is required", () => {
    expect(codes(analyzeSpf(["v=spf1 ip4:203.0.113.0/24 mx -all"]))).toEqual(["SPF_OK"]);
  });
  it("ignores unrelated TXT records", () => {
    expect(codes(analyzeSpf(["google-site-verification=xyz", "v=spf1 -all"]))).toEqual(["SPF_OK"]);
  });
  it("fails when there is no SPF record", () => {
    expect(analyzeSpf(["google-site-verification=xyz"], INC)[0]).toMatchObject({ code: "SPF_MISSING", expected: `v=spf1 ${INC} ~all` });
  });
  it("fails on two SPF records", () => {
    expect(codes(analyzeSpf(["v=spf1 -all", "v=spf1 include:x.com ~all"]))).toEqual(["SPF_MULTIPLE"]);
  });
  it("fails on +all and on a bare all", () => {
    expect(codes(analyzeSpf(["v=spf1 include:x.com +all"]))).toContain("SPF_PERMISSIVE_ALL");
    expect(codes(analyzeSpf(["v=spf1 all"]))).toContain("SPF_PERMISSIVE_ALL");
  });
  it("warns on ?all and on a missing all", () => {
    expect(codes(analyzeSpf(["v=spf1 mx ?all"]))).toEqual(["SPF_NEUTRAL_ALL"]);
    expect(codes(analyzeSpf(["v=spf1 mx"]))).toEqual(["SPF_NO_ALL"]);
  });
  it("does not require all when a redirect is present", () => {
    expect(codes(analyzeSpf(["v=spf1 redirect=_spf.acme.com"]))).toEqual(["SPF_OK"]);
  });
  it("flags invalid syntax", () => {
    expect(analyzeSpf(["v=spf1 include _spf.google.com ~all"])[0]).toMatchObject({ code: "SPF_INVALID_SYNTAX", status: "FAIL" });
  });
  it("flags more than 10 lookups", () => {
    const many = Array.from({ length: 11 }, (_, i) => `include:s${i}.example.com`).join(" ");
    expect(codes(analyzeSpf([`v=spf1 ${many} ~all`]))).toContain("SPF_TOO_MANY_LOOKUPS");
  });
  it("flags a missing required include", () => {
    expect(codes(analyzeSpf(["v=spf1 include:_spf.google.com ~all"], INC))).toEqual(["SPF_INCLUDE_MISSING"]);
  });
});

describe("analyzeDkim", () => {
  const name = "lc1._domainkey.acme.com";
  it("accepts a published key", () => {
    expect(analyzeDkim(["v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA"], name).code).toBe("DKIM_OK");
  });
  it("fails when there is no key", () => expect(analyzeDkim([], name).code).toBe("DKIM_MISSING"));
  it("fails on a revoked key", () => expect(analyzeDkim(["v=DKIM1; p="], name).code).toBe("DKIM_REVOKED"));
  it("fails on a wrong version", () => expect(analyzeDkim(["v=DKIM2; p=abc"], name).code).toBe("DKIM_INVALID"));
});

describe("analyzeDmarc", () => {
  it("passes for quarantine/reject", () => expect(analyzeDmarc(["v=DMARC1; p=reject; rua=mailto:d@acme.com"]).code).toBe("DMARC_OK"));
  it("warns for p=none", () => expect(analyzeDmarc(["v=DMARC1; p=none"]).code).toBe("DMARC_MONITOR_ONLY"));
  it("warns when missing", () => expect(analyzeDmarc([]).status).toBe("WARN"));
});

describe("checkEmailAuth", () => {
  it("combines SPF, DKIM and DMARC into one result", async () => {
    const resolver = fakeResolver({
      "acme.com": { txt: [["v=spf1 include:_spf.launchcheck.app ", "~all"]] },
      "lc1._domainkey.acme.com": { txt: [["v=DKIM1; k=rsa; p=MIIBIjANBgkq"]] },
      "_dmarc.acme.com": { txt: [["v=DMARC1; p=none"]] },
    });
    const r = await checkEmailAuth({ domain: "acme.com", dkimSelector: "lc1", expectedSpfInclude: INC }, resolver);
    expect(codes(r.findings)).toEqual(["SPF_INCLUDE_OK", "DKIM_OK", "DMARC_MONITOR_ONLY"]);
    expect(r.status).toBe("WARN");
  });
});
