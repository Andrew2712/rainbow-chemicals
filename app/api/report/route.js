import { z } from "zod";
import Excel from "exceljs";
import {
  identity,
  ticket,
  failure,
  scope,
  rateLimit,
} from "../../../lib/access.mjs";
import { pool } from "../../../lib/db.mjs";
import { metrics, today, check } from "../../../lib/domain.mjs";
import { pdf } from "../../../lib/publication.mjs";
export const dynamic = "force-dynamic";
export async function GET(req) {
  try {
    const user = await identity(req),
      q = req.nextUrl.searchParams;
    if (q.has("document")) {
      const t = await ticket(pool, user, z.uuid().parse(q.get("ticket")));
      const { rows } = await pool.query(
        "select v.content from versions v join documents d on d.id=v.document where d.ticket=$1 and d.id=$2 and v.version=$3",
        [t.id, z.uuid().parse(q.get("document")), Number(q.get("version"))],
      );
      check(rows.length, "Document version unavailable.", 404);
      return new Response(await pdf(rows[0].content), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="shipment-document.pdf"',
          "Cache-Control": "private, no-store",
        },
      });
    }
    await rateLimit("export:" + user.id, 40, 60);
    const kind = z
      .enum(["Tickets", "Tasks", "Costs", "Overdue"])
      .parse(q.get("kind") || "Tickets");
    const { rows } = await pool.query(
      "select * from tickets where ($1::text is null or department=$1) and ($2::text is null or department=$2) order by number",
      [scope(user), q.get("department") || null],
    );
    const from = q.get("from") || "",
      to = q.get("to") || "",
      employee = q.get("employee") || "",
      wf = q.get("workflow") || "";
    if (from) z.iso.date().parse(from);
    if (to) z.iso.date().parse(to);
    if (employee) z.uuid().parse(employee);
    const book = new Excel.Workbook(),
      s = book.addWorksheet(kind);
    const headers =
      kind === "Tickets"
        ? [
            "Shipment",
            "Department",
            "Party",
            "Order",
            "Reference",
            "Priority",
            "ETA",
            "Status",
            "Progress %",
          ]
        : kind === "Costs"
          ? [
              "Shipment",
              "Details",
              "Category",
              "Base",
              "Percent",
              "Amount",
              "Currency",
            ]
          : ["Shipment", "Activity", "Stage", "Assignee", "Due", "Status"];
    s.addRow(headers);
    const names = new Map(
      (await pool.query("select id,name from users")).rows.map((x) => [
        x.id,
        x.name,
      ]),
    );
    const row = (values) =>
      s.addRow(
        values.map((v) =>
          typeof v === "string" && /^[=+@-]/.test(v) ? "'" + v : v,
        ),
      );
    for (const t of rows) {
      const d = t.data,
        created = t.created.toISOString().slice(0, 10);
      if (
        (from && created < from) ||
        (to && created > to) ||
        (employee && employee !== d.assignee) ||
        (wf && wf !== t.workflow)
      )
        continue;
      if (kind === "Tickets") {
        const m = metrics(d.tasks, d.eta);
        row([
          t.number,
          t.department,
          d.party,
          d.order,
          d.reference,
          d.priority,
          d.eta,
          m.status,
          m.progress,
        ]);
      } else if (kind === "Costs") {
        for (const c of d.costs)
          row([
            t.number,
            c.name,
            c.category,
            c.base,
            c.rate,
            c.amount,
            c.currency,
          ]);
      } else
        for (const k of d.tasks)
          if (
            kind === "Tasks" ||
            (k.due &&
              k.due < today() &&
              !["Completed", "Not Applicable"].includes(k.status))
          )
            row([
              t.number,
              k.name,
              k.stage,
              names.get(k.assignee),
              k.due,
              k.status,
            ]);
    }
    s.getRow(1).font = { bold: true };
    s.columns.forEach((c) => (c.width = 24));
    s.views = [{ state: "frozen", ySplit: 1 }];
    return new Response(await book.xlsx.writeBuffer(), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="Rainbow-' + kind + '.xlsx"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
