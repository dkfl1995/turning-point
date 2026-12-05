import { connection } from "next/server";
import { services } from "@/server/container";
import { handle, json } from "@/server/http";

/** Liveness + which providers this deployment is wired to (no secrets). */
export async function GET() {
  await connection(); // always evaluate at request time, never prerender
  return handle("GET /api/health", async () => json({ ok: true, ...services().info }));
}
