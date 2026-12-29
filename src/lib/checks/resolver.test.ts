import { describe, expect, it, vi } from "vitest";
import { withFallback } from "./resolver";
import { fakeResolver } from "./fakeResolver";

const good = fakeResolver({ "github.com": { txt: [["v=spf1 include:_spf.google.com ~all"]] } });

describe("withFallback", () => {
  it("retries on the fallback when the primary refuses", async () => {
    const r = withFallback(fakeResolver({}, { failWith: "EREFUSED" }), good);
    expect(await r.resolveTxt("github.com")).toHaveLength(1);
  });
  it("confirms a negative TXT answer on the fallback (container DNS proxies drop large answers)", async () => {
    const r = withFallback(fakeResolver({}), good);
    expect(await r.resolveTxt("github.com")).toHaveLength(1);
  });
  it("still reports not-found when the fallback agrees", async () => {
    const r = withFallback(fakeResolver({}), good);
    await expect(r.resolveTxt("missing.example")).rejects.toMatchObject({ code: "ENOTFOUND" });
  });
  it("does not double-check negative A/CNAME answers", async () => {
    const fallback = { ...good, resolveCname: vi.fn(good.resolveCname) };
    const r = withFallback(fakeResolver({}), fallback);
    await expect(r.resolveCname("missing.example")).rejects.toMatchObject({ code: "ENOTFOUND" });
    expect(fallback.resolveCname).not.toHaveBeenCalled();
  });
});
