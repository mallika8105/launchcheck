import cron, { type ScheduledTask } from "node-cron";
import { activeMonitorRows } from "./store";
import { runProbe } from "./probe";

const g = globalThis as unknown as { lcScheduler?: ScheduledTask; lcProbeRunning?: boolean };

/** Probes every active endpoint concurrently; skips a tick if the previous one is still running. */
export async function probeAll(): Promise<number> {
  if (g.lcProbeRunning) return 0;
  g.lcProbeRunning = true;
  try {
    const monitors = await activeMonitorRows();
    await Promise.allSettled(monitors.map((m) => runProbe(m)));
    return monitors.length;
  } finally {
    g.lcProbeRunning = false;
  }
}

/** Started once per server process from instrumentation.ts. */
export function startScheduler() {
  if (g.lcScheduler) return;
  const expr = process.env.PROBE_CRON || "*/1 * * * *";
  if (!cron.validate(expr)) {
    console.error(`[monitors] invalid PROBE_CRON "${expr}", scheduler not started`);
    return;
  }
  g.lcScheduler = cron.schedule(expr, () => {
    probeAll().catch((err) => console.error("[monitors] probe run failed", err));
  });
  console.log(`[monitors] probing active endpoints on "${expr}"`);
}
