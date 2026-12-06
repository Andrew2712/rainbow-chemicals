import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { SMTPServer } from "smtp-server";
import { pool, transaction } from "../lib/db.mjs";
import { act, workspace, detail } from "../lib/operations.mjs";
import { signIn, identity, cookieName } from "../lib/access.mjs";
import { list } from "../lib/list.mjs";
import { reminders } from "../scripts/reminders.mjs";
import { invite, redeem } from "../lib/invites.mjs";
import { hash } from "@node-rs/argon2";
import { migrate } from "../scripts/migrate.mjs";
import {
  cleanWorkflowImports,
  startWorkflowImport,
  workflowAdmin,
} from "../lib/workflow-admin.mjs";
import Excel from "exceljs/dist/exceljs.min.js";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const url = new URL(process.env.DATABASE_URL);
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  process.env.NODE_ENV === "production"
)
  throw Error("Use a local disposable test database.");
test("isolated PostgreSQL shipment lifecycle", async (t) => {
  const schema = "uat_" + randomUUID().replaceAll("-", "");
  const db = await pool.connect();

  // Set the search path on each connection, including connections used by concurrent services.
  pool.options.options = "-c search_path=" + schema;
  await db.query("create schema " + schema);
  await db.query("set search_path to " + schema);
  db.release();
  let sink;
  const uploads = await mkdtemp(join(tmpdir(), "workflow-import-test-"));
  process.env.UPLOAD_DIR = uploads;
  process.env.R2_BUCKET = "";
  process.env.CLAMD_HOST = "";
  process.env.APP_ENV = "test";
  try {
    await t.test(
      "database setup is repeatable and preserves six verified workflows",
      async () => {
        const first = await transaction(migrate);
        assert.deepEqual(first.counts, [31, 18, 21, 14, 38, 60]);
        assert.deepEqual(await transaction(migrate), first);
        const { rows } = await pool.query(
          "select count(*)::int as count from charges",
        );
        assert.equal(rows[0].count, 9);
      },
    );
    const users = {};
    const pw = randomUUID();
    for (const role of ["Export", "Import", "Admin", "Management"])
      users[role] = (
        await pool.query(
          "insert into users(name,email,password,role) values($1,$2,$3,$1) returning id,name,email,role",
          [role, role + "@example.test".toLowerCase(), await hash(pw)],
        )
      ).rows[0];
    await pool.query("update users set email=lower(email)");
    const ex = users.Export,
      im = users.Import,
      mg = users.Management;
    const make = (workflow, assignee) => ({
      workflow,
      party: "UAT test party",
      order: "UAT-1",
      reference: "",
      priority: "Medium",
      eta: "",
      assignee,
      answers: {
        payment: "Advance",
        dm: false,
        fob: false,
        direct: false,
        stock: true,
      },
      details: "",
    });
    let first, food;
    await t.test(
      "sign-in, cookie identity and inactive-account revocation",
      async () => {
        const token = await signIn(ex.email.toLowerCase(), pw);
        const req = {
          cookies: { get: (k) => (k === cookieName ? { value: token } : null) },
        };
        assert.equal((await identity(req)).id, ex.id);
        await pool.query("update users set active=false where id=$1", [ex.id]);
        await assert.rejects(identity(req), /Sign in/);
        await pool.query("update users set active=true where id=$1", [ex.id]);
      },
    );
    await t.test(
      "concurrent numbers, rollback and scoped read/write",
      async () => {
        const created = await Promise.all(
          Array.from({ length: 4 }, () =>
            act(ex, "create", make("EXP", ex.id)),
          ),
        );
        const rows = await Promise.all(created.map((c) => detail(ex, c.id)));
        assert.deepEqual(
          rows.map((t) => Number(t.number.slice(-4))).sort(),
          [1, 2, 3, 4],
        );
        first = rows[0];
        assert.equal(first.data.tasks.length, 31);
        await assert.rejects(act(im, "create", make("EXP", ex.id)), /denied/);
        await assert.rejects(detail(im, first.id), /unavailable/);
        food = await act(im, "create", make("FD", im.id));
        const ft = await detail(im, food.id);
        assert.equal(ft.data.tasks.length, 60);
        assert.ok(ft.data.tasks.some((x) => x.status === "Not Applicable"));
        const page = await list(
          ex,
          new URLSearchParams({ q: "UAT", status: "Pending", sort: "Newest" }),
        );
        assert.equal(page.total, 4);
        assert.ok(page.tickets.every((r) => r.department === "Export"));
        assert.equal((await workspace(ex)).tickets.length, 4);
        assert.equal((await workspace(mg)).tickets.length, 5);
        await assert.rejects(act(mg, "manual", {}, first.id, 1), /denied/);
      },
    );
    await t.test(
      "import, review, publish, deactivate and preserve earlier ticket snapshots",
      async () => {
        const admin = users.Admin;
        const workbook = new Excel.Workbook();
        workbook.addWorksheet("Workflow").getRow(1).values = [
          "First activity",
          "Column22",
          "Second activity",
        ];
        const content = Buffer.from(await workbook.xlsx.writeBuffer());
        for (const role of [ex, im, mg]) {
          await assert.rejects(
            startWorkflowImport(role, "workbook.xlsx", content),
            /denied/,
          );
          for (const action of [
            "list",
            "history",
            "view",
            "compare",
            "draft",
            "save",
            "validate",
            "publish",
            "discard",
            "active",
            "preview",
            "layout",
            "review",
            "commit",
            "discardImport",
          ])
            await assert.rejects(workflowAdmin(role, action), /denied/);
        }
        const before = await detail(im, food.id);
        const session = await startWorkflowImport(
          admin,
          "workbook.xlsx",
          content,
        );
        const preview = await workflowAdmin(admin, "preview", {
          id: session.id,
          sheet: 0,
        });
        assert.equal(preview.sheet.steps.length, 2);
        assert.ok(preview.sheet.columns.some((c) => c.reason === "AUTO_NAMED"));
        const mapped = await workflowAdmin(admin, "review", {
          id: session.id,
          mappings: [
            {
              sheet: 0,
              target: { kind: "existing", key: "FD" },
              overrides: [],
            },
          ],
        });
        const outcome = await workflowAdmin(admin, "commit", {
          id: session.id,
          review: mapped.review,
        });
        assert.equal(outcome.summary[0].version, 2);
        assert.equal(
          (await workflowAdmin(admin, "history", { key: "FD" })).length,
          1,
        );
        const draft = await workflowAdmin(admin, "draft", { key: "FD" });
        const edited = {
          ...draft.definition,
          steps: [...draft.definition.steps].reverse(),
        };
        edited.steps[0] = {
          ...edited.steps[0],
          name: "Check the second activity",
          condition: { requires: "dmBarcode", equals: true },
          offset: 7,
        };
        const update = {
          key: "FD",
          revision: draft.revision,
          definition: edited,
        };
        const results = await Promise.allSettled([
          workflowAdmin(admin, "save", update),
          workflowAdmin(admin, "save", update),
        ]);
        const saved = results.find(
          (result) => result.status === "fulfilled",
        ).value;
        assert.equal(
          results.filter((result) => result.status === "fulfilled").length,
          1,
        );
        assert.equal(
          results.find((result) => result.status === "rejected").reason.status,
          409,
        );
        const request = { key: "FD", revision: saved.revision };
        assert.equal(
          (await workflowAdmin(admin, "validate", request)).countChanged,
          true,
        );
        await assert.rejects(
          workflowAdmin(admin, "publish", request),
          /Confirm/,
        );
        const publication = await workflowAdmin(admin, "publish", {
          ...request,
          confirmed: true,
        });
        assert.equal(publication.version, 2);
        assert.deepEqual(
          (await workflowAdmin(admin, "history", { key: "FD" })).map(
            (row) => row.status,
          ),
          ["Published", "Retired"],
        );
        assert.deepEqual(
          (await detail(im, food.id)).data.tasks,
          before.data.tasks,
        );
        assert.equal((await detail(im, food.id)).version, 1);
        const after = await act(im, "create", make("FD", im.id));
        const ticket = await detail(im, after.id);
        assert.equal(ticket.version, 2);
        assert.deepEqual(
          ticket.data.tasks.map((step) => [step.name, step.status]),
          [
            ["Check the second activity", "Not Applicable"],
            ["First activity", "Not Started"],
          ],
        );
        await assert.rejects(
          pool.query(
            "update templates set definition='{}' where key='FD' and version=2",
          ),
          /Append-only/,
        );
        await assert.rejects(
          pool.query("delete from templates where key='FD' and version=2"),
          /Append-only/,
        );
        await workflowAdmin(admin, "active", { key: "FD", active: false });
        assert.equal(
          (await workspace(im)).templates.find((w) => w.key === "FD").active,
          false,
        );
        await assert.rejects(
          act(im, "create", make("FD", im.id)),
          /Unknown workflow/,
        );
        assert.equal((await detail(im, food.id)).version, 1);
        await workflowAdmin(admin, "active", { key: "FD", active: true });
        await pool.query(
          "update workflow_import_sessions set expires_at=now() where id=$1",
          [session.id],
        );
        assert.equal(await cleanWorkflowImports(), 1);
        assert.equal(
          (
            await pool.query(
              "select count(*)::int as count from workflow_import_sessions",
            )
          ).rows[0].count,
          0,
        );
      },
    );
    await t.test(
      "optimistic concurrency, reasons, manual item and audit",
      async () => {
        const k = first.data.tasks[0],
          p = {
            id: k.id,
            status: "Blocked",
            reason: "",
            assignee: ex.id,
            due: k.due,
            remarks: "",
          };
        await assert.rejects(act(ex, "task", p, first.id, 1), /reason/);
        await act(
          ex,
          "task",
          { ...p, reason: "Awaiting confirmation" },
          first.id,
          1,
        );
        await assert.rejects(act(ex, "task", p, first.id, 1), /changed/);
        await act(
          ex,
          "manual",
          { name: "Manual check", assignee: ex.id, due: "" },
          first.id,
          2,
        );
        const d = await detail(ex, first.id);
        assert.equal(d.status, "Blocked");
        assert.equal(d.data.tasks.length, 32);
        assert.ok(d.history.length >= 3);
        await act(
          ex,
          "removeTask",
          { id: d.data.tasks.at(-1).id },
          first.id,
          d.revision,
        );
      },
    );
    await t.test(
      "idempotent reminders and one-time password setup",
      async () => {
        const n = await reminders(pool, "2099-12-31");
        assert.ok(n > 0);
        assert.equal(await reminders(pool, "2099-12-31"), 0);
        const url = (
          await invite(users.Admin, { id: im.id }, "https://uat.rainbow.test")
        ).url;
        assert.equal(new URL(url).origin, "https://uat.rainbow.test");
        const token = url.split("#setup=")[1];
        await redeem({ token, password: randomUUID() });
        await assert.rejects(
          redeem({ token, password: randomUUID() }),
          /expired or already used/,
        );
      },
    );
    await t.test(
      "approval gate, independent reviewer, failed SMTP, PDF delivery and immutable revisions",
      async () => {
        const fields = {
          recipient: "UAT",
          terms: "",
          currency: "USD",
          items: [],
          charges: "0",
          discount: "0",
        };
        const { id } = await act(
          ex,
          "doc.create",
          { kind: "Proforma Invoice", fields },
          first.id,
        );
        const p = { id, version: 1, status: "Draft" },
          mail = {
            to: "client@example.test",
            cc: [],
            subject: "UAT",
            body: "Test",
            confirmed: true,
          };
        const selfDoc = await act(
          users.Admin,
          "doc.create",
          { kind: "Proforma Invoice", fields },
          first.id,
        );
        await act(
          users.Admin,
          "doc.submit",
          { id: selfDoc.id, version: 1, status: "Draft" },
          first.id,
        );
        await assert.rejects(
          act(
            users.Admin,
            "doc.approve",
            { id: selfDoc.id, version: 1, status: "Pending Approval" },
            first.id,
          ),
          /independent reviewer/,
        );
        await assert.rejects(
          act(ex, "doc.send", { ...p, mail }, first.id),
          /Approval/,
        );
        await act(ex, "doc.submit", p, first.id);
        await assert.rejects(
          act(
            ex,
            "doc.approve",
            { ...p, status: "Pending Approval" },
            first.id,
          ),
          /denied/,
        );
        await act(
          mg,
          "doc.approve",
          { ...p, status: "Pending Approval" },
          first.id,
        );
        process.env.EMAIL_MODE = "sandbox";
        process.env.MAILPIT_HOST = "127.0.0.1";
        process.env.MAILPIT_PORT = "1";
        await assert.rejects(
          act(ex, "doc.send", { ...p, status: "Approved", mail }, first.id),
          /Mailpit/,
        );
        let received = "";
        sink = new SMTPServer({
          disabledCommands: ["AUTH", "STARTTLS"],
          onData(stream, session, cb) {
            stream.on("data", (b) => (received += b));
            stream.on("end", cb);
          },
        });
        await new Promise((resolve) => sink.listen(0, "127.0.0.1", resolve));
        process.env.MAILPIT_PORT = String(sink.server.address().port);
        await act(ex, "doc.send", { ...p, status: "Approved", mail }, first.id);
        assert.match(received, /application\/pdf/);
        await act(
          ex,
          "doc.revise",
          { ...p, status: "Sent", fields: { ...fields, terms: "Revised" } },
          first.id,
        );
        assert.equal(
          (await detail(ex, first.id)).documents.find((d) => d.id === id)
            .version,
          2,
        );
        await assert.rejects(
          pool.query("update versions set content=$1 where document=$2", [
            {},
            id,
          ]),
          /Append-only/,
        );
      },
    );
  } finally {
    if (sink) await new Promise((resolve) => sink.close(resolve));
    await pool.query("drop schema " + schema + " cascade");
    await pool.end();
    await rmdir(uploads).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
});
