import { migrate, pool } from "../src/lib/db";

migrate()
  .then(() => console.log("[migrate] schema applied"))
  .catch((err) => {
    console.error("[migrate] failed", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
