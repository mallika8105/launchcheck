import { describe, expect, it, vi } from "vitest";
import { withFallback } from "./resolver";
import { fakeResolver } from "./fakeResolver";

const good = fakeResolver({ "github.com": { txt: [["v=spf1 include:_spf.google.com ~all"]] } });

describe("withFallback", () => {
  it("retries on the fallback when the primary refuses", async () => {
    const r = withFallback(fakeResolver({}, { failWith: "EREFUSED" }), good);
    expect(await r.resolveTxt("github.com")).toHaveLength(1);
  });
  it("does not retry a genuine not-found answer", async () => {
    const fallback = { ...good, resolveTxt: vi.fn(good.resolveTxt) };
    const r = withFallback(fakeResolver({}), fallback);
    await expect(r.resolveTxt("missing.example")).rejects.toMatchObject({ code: "ENOTFOUND" });
    expect(fallback.resolveTxt).not.toHaveBeenCalled();
  });
});
