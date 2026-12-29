/** Runs once when the Next.js server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureSchema } = await import("./lib/db");
  await ensureSchema();
  if (process.env.PROBES_ENABLED !== "false") {
    const { startScheduler } = await import("./lib/monitors/scheduler");
    startScheduler();
  }
}
