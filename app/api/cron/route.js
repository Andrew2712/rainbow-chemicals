import { timingSafeEqual, createHash } from "node:crypto";
import { transaction } from "../../../lib/db.mjs";
import { reminders } from "../../../scripts/reminders.mjs";
import { cleanWorkflowImports } from "../../../lib/workflow-admin.mjs";
export const dynamic = "force-dynamic";
export async function GET(req) {
  const secret = process.env.CRON_SECRET;
  const hash = (s) => createHash("sha256").update(s).digest();
  if (
    !secret ||
    !timingSafeEqual(
      hash(req.headers.get("authorization") || ""),
      hash("Bearer " + secret),
    )
  )
    return new Response("Forbidden", { status: 403 });
  return Response.json({
    created: await transaction((db) => reminders(db)),
    expiredImports: await cleanWorkflowImports(),
  });
}
