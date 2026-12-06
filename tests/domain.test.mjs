import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  allowed,
  metrics,
  tasksFor,
  lineAmount,
  totals,
  roles,
} from "../lib/domain.mjs";
import { fileType } from "../lib/storage.mjs";
import { snapshot, pdf } from "../lib/publication.mjs";
import { origin } from "../lib/request-origin.mjs";
const templates = JSON.parse(
  await readFile(new URL("../lib/workflows.json", import.meta.url)),
);
test("Vercel validates the accessed domain without an APP_ORIGIN setting", () => {
  for (const domain of [
    "rainbow-chemicals.vercel.app",
    "rainbow-preview.vercel.app",
    "shipments.example.com",
  ]) {
    const request = new Request("http://localhost/api/ops", {
      headers: { host: domain, origin: "https://" + domain },
    });
    assert.equal(origin(request, { VERCEL: "1" }), "https://" + domain);
    assert.equal(
      origin(request, { VERCEL: "1", APP_ORIGIN: "http://localhost:3000" }),
      "https://" + domain,
    );
  }
});
test("Vercel denies external and missing origins and ignores forwarded host overrides", () => {
  const host = "rainbow-chemicals.vercel.app";
  for (const headers of [
    {
      host,
      origin: "https://other.example",
      "x-forwarded-host": "other.example",
    },
    { host, origin: "http://" + host, "x-forwarded-proto": "http" },
    { host },
    { origin: "https://" + host },
    { host: host + ",other.example", origin: "https://" + host },
  ]) {
    const request = new Request("http://localhost/api/ops", { headers });
    assert.throws(() => origin(request, { VERCEL: "1" }), { status: 403 });
  }
});
test("self-hosted origin override and local fallback continue to work", () => {
  const local = new Request("http://localhost:3000/api/ops", {
    headers: { origin: "http://localhost:3000" },
  });
  assert.equal(origin(local, {}), "http://localhost:3000");
  assert.throws(
    () => origin(local, { APP_ORIGIN: "https://shipments.example.com" }),
    { status: 403 },
  );
});
test("workbook snapshots preserve six counts and exclude generated headers", () => {
  assert.deepEqual(
    templates.map((t) => t.steps.length),
    [31, 18, 21, 14, 38, 60],
  );
  for (const t of templates)
    for (const s of t.steps) {
      assert.ok(s.original.trim());
      assert.doesNotMatch(s.original, /^Column\s*\d+$/i);
    }
});
test("role matrix covers every role and department", () => {
  for (const role of roles)
    for (const dep of ["Import", "Export"]) {
      assert.equal(
        allowed(role, "read", dep),
        ["Admin", "Management", dep].includes(role),
      );
      assert.equal(allowed(role, "write", dep), ["Admin", dep].includes(role));
      assert.equal(
        allowed(role, "approve", dep),
        ["Admin", "Management"].includes(role),
      );
      assert.equal(allowed(role, "admin", dep), role === "Admin");
    }
});
test("conditional generation preserves positions, reasons and calendar offsets", () => {
  const tasks = tasksFor(
    templates[5],
    { payment: "Advance", fob: false, dm: false, direct: false, stock: true },
    "owner",
    "2028-02-28",
  );
  assert.equal(tasks.length, 60);
  assert.equal(tasks[7].status, "Not Applicable");
  assert.match(tasks[7].reason, /LC/);
  assert.equal(tasks[5].status, "Not Started");
  assert.equal(tasks[0].due, "2028-03-01");
});
test("progress excludes N/A, includes manual items and obeys status precedence", () => {
  const task = (status, mandatory = true) => ({
      status,
      mandatory,
      due: "2026-01-01",
    }),
    date = "2026-02-01",
    eta = "2026-01-10";
  const m = metrics(
    [task("Completed"), task("Blocked"), task("Not Applicable")],
    eta,
    date,
  );
  assert.equal(m.progress, 50);
  assert.equal(m.overdue, 1);
  assert.equal(m.status, "Blocked");
  assert.equal(metrics([task("In Progress")], eta, date).status, "Delayed");
  assert.equal(
    metrics([task("Completed"), task("Blocked", false)], eta, date).status,
    "Completed",
  );
  assert.equal(metrics([task("Not Started")], "", date).status, "Pending");
  assert.equal(
    metrics([task("Completed"), task("In Progress")], "", date).status,
    "In Progress",
  );
});
test("freight uses half-up rounding and totals retain currency boundaries", () => {
  assert.equal(lineAmount(true, "5000", "10", ""), "500.00");
  assert.equal(lineAmount(true, "1", "0.5", ""), "0.01");
  assert.throws(() => lineAmount(false, "", "", "-1"));
  assert.throws(() => lineAmount(true, "1e3", "10", ""));
  const r = totals([
    { category: "Invoice", currency: "USD", amount: "5000.00" },
    { category: "Charge", currency: "USD", amount: "500.00" },
    { category: "Charge", currency: "AED", amount: "0.15" },
  ]);
  assert.equal(r.USD.total, "5500.00");
  assert.equal(r.AED.total, "0.15");
});
test("file signatures and Office structure validated", async () => {
  await assert.rejects(fileType("shipment.pdf", Buffer.from("plain text")));
  await assert.rejects(
    fileType("report.xlsx", Buffer.from([0x50, 0x4b, 3, 4])),
  );
  assert.equal(
    await fileType("file.pdf", Buffer.from("%PDF-1.7")),
    "application/pdf",
  );
});
test("document snapshots omit internal reasons and render PDF bytes", async () => {
  const t = {
    number: "EXP-TEST",
    data: {
      party: "Test",
      order: "A",
      reference: "",
      eta: "",
      costs: [],
      tasks: [
        {
          name: "Check",
          status: "Blocked",
          reason: "Internal only",
          remarks: "Private",
        },
      ],
    },
  };
  const fields = {
    recipient: "Test",
    terms: "",
    currency: "USD",
    items: [{ description: "Item", quantity: "2.5", price: "0.25" }],
    charges: "1",
    discount: "0.10",
  };
  const content = snapshot(t, "Shipment Progress Report", fields);
  assert.equal(content.total, "1.53");
  assert.doesNotMatch(JSON.stringify(content), /Internal only|Private/);
  assert.equal((await pdf(content)).subarray(0, 5).toString(), "%PDF-");
});
