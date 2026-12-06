import { pool } from "../../../lib/db.mjs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await pool.query("select 1 from templates limit 1");
    return Response.json({ status: "ready" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
