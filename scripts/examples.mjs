import "dotenv/config";
import { pool } from "../lib/db.mjs";
import { act, detail } from "../lib/operations.mjs";
import { today } from "../lib/domain.mjs";
if (
  process.env.NODE_ENV === "production" ||
  process.env.APP_ENV === "production" ||
  !(process.env.APP_ENV === "uat" && new URL(process.env.DATABASE_URL).hostname === "db" && new URL(process.env.DATABASE_URL).pathname === "/rainbow_uat") && !["localhost", "127.0.0.1"].includes(
    new URL(process.env.DATABASE_URL).hostname,
  )
)
  throw Error("Sample shipments require a local development database.");
try {
  for (const [i, [workflow, party, role]] of [
    ["EXP", "Sample · Meridian Trading", "Export"],
    ["FD", "Sample · Orchard Supply", "Import"],
    ["DAP", "Sample · Gulf Materials", "Import"],
    ["NF", "Sample · Coastline Supply", "Import"],
  ].entries()) {
    const user = (
      await pool.query(
        "select id,name,email,role from users where email=$1 and active",
        [role.toLowerCase() + "@rainbow.test"],
      )
    ).rows[0];
    if (!user) throw Error("Run db:demo first.");
    const order = "SAMPLE-" + String(i + 1).padStart(3, "0");
    if (
      (
        await pool.query("select 1 from tickets where data->>'order'=$1", [
          order,
        ])
      ).rowCount
    )
      continue;
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + [6, 12, -2, 4][i]);
    const { id } = await act(user, "create", {
      workflow,
      party,
      order,
      reference: "DEMO-" + (101 + i),
      priority: i === 2 ? "High" : "Medium",
      eta: due.toISOString().slice(0, 10),
      assignee: user.id,
      answers: {
        payment: "Advance",
        dm: true,
        fob: true,
        direct: false,
        stock: true,
      },
      details: "Synthetic shipment for acceptance testing.",
    });
    const t = await detail(user, id);
    for (const [j, k] of t.data.tasks
      .slice(0, i === 0 ? 5 : i === 1 ? 3 : 1)
      .entries())
      await act(
        user,
        "task",
        {
          id: k.id,
          status: i === 3 ? "Blocked" : "Completed",
          reason: i === 3 ? "Sample carrier confirmation outstanding" : "",
          remarks: "",
          assignee: user.id,
          due: today(),
        },
        id,
        t.revision + j,
      );
  }
  console.log("Local sample shipments are ready.");
} finally {
  await pool.end();
}
