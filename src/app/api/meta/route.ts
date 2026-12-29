import { connection } from "next/server";

/**
 * Where the server can reach its own demo endpoints. The API probe runs server-side, so the
 * browser's address (e.g. localhost:3001 published by Docker) is not reachable from inside the
 * container; the server's own port is.
 */
export async function GET() {
  await connection();
  const demoBaseUrl = (process.env.SELF_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
  return Response.json({ demoBaseUrl });
}
