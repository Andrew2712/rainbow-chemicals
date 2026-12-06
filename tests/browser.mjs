import "dotenv/config";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, unlink, rmdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash } from "@node-rs/argon2";
import { pool } from "../lib/db.mjs";
import { migrate } from "../scripts/migrate.mjs";
import Excel from "exceljs/dist/exceljs.min.js";
const hostname = new URL(process.env.DATABASE_URL).hostname;
if (
  !["127.0.0.1", "localhost"].includes(hostname) ||
  process.env.NODE_ENV === "production"
)
  throw Error("Use a local disposable database.");
const schema = "browser_" + randomUUID().replaceAll("-", "");
const base = "http://127.0.0.1:3137",
  url = new URL(process.env.DATABASE_URL);
url.searchParams.set("options", "-c search_path=" + schema);
let browser, server;
const client = await pool.connect();
const uploads = await mkdtemp(join(tmpdir(), "rainbow-browser-"));
try {
  await client.query("create schema " + schema);
  await client.query("set search_path to " + schema);
  await client.query("begin");
  await migrate(client);
  await client.query("commit");
  const pass = randomUUID();
  await client.query(
    "insert into users(name,email,password,role) values($1,$2,$3,$4)",
    ["Browser Tester", "browser@rainbow.test", await hash(pass), "Export"],
  );
  await client.query(
    "insert into users(name,email,password,role) values($1,$2,$3,$4)",
    ["Browser Admin", "admin@rainbow.test", await hash(pass), "Admin"],
  );
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      process.env.BROWSER_APP_DIR || ".",
      "-H",
      "127.0.0.1",
      "-p",
      "3137",
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: url.toString(),
        APP_ORIGIN: base,
        APP_ENV: "test",
        R2_BUCKET: "",
        UPLOAD_DIR: uploads,
        CLAMD_HOST: "",
        EMAIL_MODE: "sandbox",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let logs = "";
  server.stdout.on("data", (b) => (logs += b));
  server.stderr.on("data", (b) => (logs += b));
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw Error(logs);
    try {
      if ((await fetch(base + "/api/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(ready, "Test server failed to start: " + logs);
  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : {},
  );
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.getByLabel("Email address").fill("browser@rainbow.test");
  await page.getByLabel("Password", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Operations overview" }).waitFor();
  await page.getByRole("button", { name: "New shipment" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page
    .getByLabel("Customer", { exact: true })
    .fill("Browser test customer");
  await page.getByLabel("Sales order (SO)").fill("BROWSER-1");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.getByRole("button", { name: "New shipment" }).click();
  await page.getByRole("button", { name: "Resume saved draft" }).click();
  assert.equal(
    await page.getByLabel("Sales order (SO)").inputValue(),
    "BROWSER-1",
  );
  await page.getByRole("button", { name: "Continue" }).click();
  await page
    .getByRole("button", { name: "Create shipment", exact: true })
    .click();
  await page.getByRole("heading", { name: /EXP-\d{4}-0001/ }).waitFor();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  assert.equal(await page.locator("tbody tr").count(), 31);
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByLabel("Activity name").fill("Browser manual check");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page
    .getByRole("button", { name: "Browser manual check", exact: true })
    .waitFor();
  assert.equal(await page.locator("tbody tr").count(), 32);
  await page
    .getByRole("button", { name: "Client Documents", exact: true })
    .click();
  await page.getByRole("button", { name: "Create document" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("link", { name: "View PDF" }).waitFor();
  const pdf = await page.request.get(
    base +
      (await page.getByRole("link", { name: "View PDF" }).getAttribute("href")),
  );
  assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "test-shipment.pdf",
      mimeType: "application/pdf",
      buffer: await pdf.body(),
    });
  const attachment = page.getByRole("link", { name: "test-shipment.pdf" });
  await attachment.waitFor();
  const file = await page.request.get(
    base + (await attachment.getAttribute("href")),
  );
  assert.deepEqual(await file.body(), await pdf.body());
  await page.getByRole("button", { name: "Costs", exact: true }).click();
  await page
    .getByLabel("Details")
    .selectOption({ label: "Invoice amount" });
  await page.getByLabel("Amount", { exact: true }).fill("5000");
  await page.getByRole("button", { name: "Add line" }).click();
  await page
    .getByRole("cell", { name: "5000.00", exact: true })
    .first()
    .waitFor();
  await page
    .getByLabel("Details")
    .selectOption({ label: "Freight" });
  assert.equal(
    await page.getByLabel("Base amount", { exact: true }).inputValue(),
    "5000.00",
  );
  await page.getByLabel("Percentage").fill("10");
  await page.getByRole("button", { name: "Add line" }).click();
  await page.getByRole("cell", { name: "5500.00", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "All shipments", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: /EXP-\d{4}-0001/ }).waitFor();
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  const link = page.getByRole("link", { name: "Tickets ↓ XLSX" });
  const xlsx = await page.request.get(base + (await link.getAttribute("href")));
  assert.equal((await xlsx.body()).subarray(0, 2).toString(), "PK");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  assert.ok(
    await page
      .getByRole("heading", { name: "Operations overview" })
      .isVisible(),
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Browser passed: sign-in, export creation, 31 generated tasks, manual item, saved draft, PDF upload and download, freight totals, XLSX report and phone layout.",
  );
  assert.equal((await page.request.get(base + "/api/workflows")).status(), 403);
  await page.goto(base + "/admin/workflows");
  assert.equal(new URL(page.url()).pathname, "/");
  const adminPage = await browser.newPage();
  await adminPage.goto(base);
  await adminPage.getByLabel("Email address").fill("admin@rainbow.test");
  await adminPage.getByLabel("Password", { exact: true }).fill(pass);
  await adminPage.getByRole("button", { name: "Sign in" }).click();
  await adminPage
    .getByRole("button", { name: "Workflow configuration" })
    .click();
  await adminPage.getByRole("button", { name: "Import from Excel" }).click();
  const input = adminPage.locator('input[type="file"]');
  for (const [name, message] of [
    ["sheet.xlsm", "Macro-enabled"],
    ["notes.txt", "Choose an .xlsx"],
    ["corrupt.xlsx", "valid unencrypted"],
  ]) {
    await input.setInputFiles({
      name,
      mimeType: "application/octet-stream",
      buffer: Buffer.from("invalid workbook"),
    });
    await adminPage.getByRole("button", { name: "Preview workbook" }).click();
    await adminPage.getByRole("alert").filter({ hasText: message }).waitFor();
  }
  const workbook = new Excel.Workbook();
  workbook.addWorksheet("FOOD SHIPMNETS").getRow(1).values = [
    ...Array.from({ length: 60 }, (_, i) => "Activity " + (i + 1)),
    "Column61",
  ];
  const workbookBytes = process.env.WORKFLOW_FIXTURES_DIR
    ? await readFile(
        join(
          process.env.WORKFLOW_FIXTURES_DIR,
          "IMPORT WORK FLOW EXCEL 2026.xlsx",
        ),
      )
    : Buffer.from(await workbook.xlsx.writeBuffer());
  await input.setInputFiles({
    name: "Food.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: workbookBytes,
  });
  await adminPage.getByRole("button", { name: "Preview workbook" }).click();
  await adminPage
    .getByRole("button", { name: /^FOOD SHIPMNETS · 60$/ })
    .click();
  await adminPage.getByRole("button", { name: /Show ignored cells/ }).click();
  await adminPage
    .getByRole("region", { name: "Ignored worksheet cells" })
    .getByText(/^(Generated column label|Blank)$/)
    .first()
    .waitFor();
  await adminPage.getByRole("button", { name: "Map worksheets" }).click();
  await adminPage.getByLabel("Import this worksheet").selectOption("existing");
  await adminPage.getByLabel("Target workflow").selectOption("FD");
  await adminPage.getByRole("button", { name: "Review mapping" }).click();
  await adminPage
    .getByRole("heading", { name: /Food Shipment · Draft v2 · 60 activities/ })
    .waitFor();
  await adminPage
    .getByRole("button", { name: "Create draft", exact: true })
    .click();
  await adminPage
    .getByRole("button", { name: "Open Food Shipment draft" })
    .click();
  await adminPage
    .getByLabel("Display name for activity 1", { exact: true })
    .fill("Browser updated Food activity");
  await adminPage
    .getByRole("button", { name: "Rule for activity 1", exact: true })
    .click();
  await adminPage.getByLabel("Question").selectOption("dmBarcode");
  await adminPage.getByRole("button", { name: "Apply rule" }).click();
  await adminPage
    .getByRole("button", { name: "Move activity 1 down", exact: true })
    .click();
  await adminPage
    .getByRole("button", { name: "Save draft", exact: true })
    .click();
  await adminPage
    .getByRole("button", { name: "Publish version 2", exact: true })
    .click();
  await adminPage
    .getByRole("button", { name: "Publish workflow", exact: true })
    .click();
  await adminPage
    .getByRole("row")
    .filter({ hasText: "Food Shipment" })
    .getByText("v2", { exact: true })
    .waitFor();
  await adminPage
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await adminPage.getByRole("button", { name: "New shipment" }).click();
  await adminPage.getByRole("button", { name: /^Food Shipment\b/ }).click();
  await adminPage.getByRole("button", { name: "Continue" }).click();
  await adminPage
    .getByLabel("Supplier", { exact: true })
    .fill("Food browser test");
  await adminPage.getByLabel("Purchase order (PO)").fill("FOOD-TEST");
  await adminPage.getByRole("button", { name: "Continue" }).click();
  await adminPage
    .getByRole("button", { name: "Create shipment", exact: true })
    .click();
  await adminPage.getByRole("heading", { name: /IMP-\d{4}-0001/ }).waitFor();
  await adminPage.getByRole("button", { name: "Details", exact: true }).click();
  await adminPage
    .getByRole("button", { name: "Browser updated Food activity", exact: true })
    .waitFor();
  assert.equal(
    await adminPage
      .getByLabel("Status for Browser updated Food activity")
      .inputValue(),
    "Not Applicable",
  );
  assert.equal(
    await adminPage.locator(".checklist-table tbody tr").count(),
    60,
  );
  console.log(
    "Browser passed: Food workbook import, validation errors, draft edit and reorder, publish, role denial and new 60-step shipment.",
  );
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await client.query("drop schema " + schema + " cascade");
  client.release();
  await pool.end();
  for (const name of await readdir(uploads)) await unlink(join(uploads, name));
  await rmdir(uploads);
}
