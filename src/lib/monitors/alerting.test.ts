import { describe, expect, it } from "vitest";
import { alertReason, inCooldown, percentile } from "./alerting";

describe("percentile", () => {
  it("matches PostgreSQL PERCENTILE_CONT (linear interpolation)", () => {
    // SELECT PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY v) FROM unnest(ARRAY[10,20,30,40,100]) v;  -> 88
    expect(percentile([10, 20, 30, 40, 100], 95)).toBe(88);
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([], 95)).toBeNull();
  });
});

describe("alertReason", () => {
  it("alerts at once when the endpoint is down or erroring", () => {
    expect(alertReason({ httpStatus: null, latencyMs: 5000, error: "timeout" }, [], 800)).toBe("is down");
    expect(alertReason({ httpStatus: 503, latencyMs: 40 }, [40], 800)).toBe("returned an error");
  });
  it("ignores a single slow outlier (P95 of 5 samples would be 1620 ms here)", () => {
    expect(alertReason({ httpStatus: 200, latencyMs: 2000 }, [2000, 90, 80, 95, 100], 800)).toBeNull();
  });
  it("alerts on sustained slowness: 3+ of the last 10 probes over the threshold", () => {
    expect(alertReason({ httpStatus: 200, latencyMs: 950 }, [950, 120, 900, 990, 110, 100], 800)).toBe("is slow");
  });
  it("does not alert while the latest probe is fast again", () => {
    expect(alertReason({ httpStatus: 200, latencyMs: 120 }, [120, 950, 900, 990], 800)).toBeNull();
  });
  it("needs a few slow samples before judging latency", () => {
    expect(alertReason({ httpStatus: 200, latencyMs: 950 }, [950, 990], 800)).toBeNull();
  });
});

describe("inCooldown", () => {
  it("suppresses repeat alerts for 15 minutes", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    expect(inCooldown(new Date(now - 5 * 60_000), now)).toBe(true);
    expect(inCooldown(new Date(now - 20 * 60_000), now)).toBe(false);
    expect(inCooldown(null, now)).toBe(false);
  });
});
