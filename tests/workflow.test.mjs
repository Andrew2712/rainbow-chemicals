import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import Excel from "exceljs/dist/exceljs.min.js";
import { parseWorkbook } from "../lib/workflow-parser.mjs";
import {
  compareDefinitions,
  editableDefinition,
  evaluateRule,
  ruleSchema,
} from "../lib/workflow-rules.mjs";

test("across-columns parser preserves order and flags ignored and duplicate cells", async () => {
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet("Activities");
  sheet.getRow(1).values = [
    "  Send   PFI  ",
    "",
    "Column33",
    "send PFI",
    "إرسال",
    null,
    "Next",
  ];
  sheet.mergeCells("G1:H1");
  const {
    sheets: [parsed],
  } = await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()));
  assert.deepEqual(
    parsed.steps.map((x) => x.originalLabel),
    ["Send   PFI", "send PFI", "إرسال", "Next"],
  );
  assert.deepEqual(
    parsed.steps.map((x) => x.sourceCell),
    ["A1", "D1", "E1", "G1"],
  );
  assert.equal(
    parsed.columns.find((x) => x.cell === "C1").reason,
    "AUTO_NAMED",
  );
  assert.ok(parsed.columns.some((x) => x.reason === "BLANK"));
  assert.ok(parsed.warnings.some((x) => x.code === "DUPLICATE"));
  assert.ok(parsed.warnings.some((x) => x.code === "MERGED"));
});
test("down-rows parser detects a header, reads cached data and accepts an override", async () => {
  const book = new Excel.Workbook(),
    sheet = book.addWorksheet("Steps", { state: "hidden" });
  sheet.state = "hidden";
  sheet.getColumn(1).values = ["Activity", "first", undefined, "second"];
  sheet.getCell("A5").value = { formula: '"anything"', result: "cached" };
  sheet.getCell("B2").value = "other";
  const payload = Buffer.from(await book.xlsx.writeBuffer());
  const first = (await parseWorkbook(payload)).sheets[0];
  assert.equal(first.layout, "down");
  assert.deepEqual(
    first.steps.map((x) => x.originalLabel),
    ["first", "second", "cached"],
  );
  assert.ok(first.warnings.some((x) => x.code === "HIDDEN_SHEET"));
  assert.deepEqual(
    (
      await parseWorkbook(payload, { 0: { layout: "down", row: 2, column: 2 } })
    ).sheets[0].steps.map((x) => x.originalLabel),
    ["other"],
  );
});
test("invalid and oversized files are rejected before parsing", async () => {
  await assert.rejects(parseWorkbook(Buffer.from("text")), /valid unencrypted/);
  await assert.rejects(
    parseWorkbook(Buffer.alloc(10 * 1024 * 1024 + 1)),
    /10 MB/,
  );
});
test("legacy and structured rules preserve results for all supported answers", () => {
  const answers = {
    payment: "Advance",
    fob: false,
    dm: true,
    direct: false,
    stock: true,
  };
  const tuples = [
    ["adv", true],
    ["lc", false],
    ["fob", false],
    ["dm", true],
    ["direct", false],
    ["stock", true],
  ];
  for (const [rule, applies] of tuples)
    assert.equal(evaluateRule(rule, answers).applies, applies);
  assert.equal(
    evaluateRule({ requires: "direct", equals: false }, answers).applies,
    true,
  );
  assert.equal(
    ruleSchema.safeParse({ requires: "fob", equals: "true" }).success,
    false,
  );
  assert.equal(
    ruleSchema.safeParse({ requires: "unknown", equals: true }).success,
    false,
  );
});
test("workflow comparison reports additions, removals, edits and moves", () => {
  const old = editableDefinition({
    key: "EXP",
    name: "Export",
    department: "Export",
    steps: [
      { original: "A", name: "A" },
      { original: "B", name: "B" },
      { original: "C", name: "C" },
    ],
  });
  const changed = {
    ...old,
    steps: [
      { ...old.steps[1], name: "Edited" },
      old.steps[0],
      { ...old.steps[2], id: "new", original: "D", name: "D" },
    ],
  };
  assert.deepEqual(
    new Set(compareDefinitions(old, changed).map((x) => x.kind)),
    new Set(["Added", "Removed", "Changed", "Moved"]),
  );
});
test(
  "three source workbooks still produce the six original activity counts",
  { skip: !process.env.WORKFLOW_FIXTURES_DIR },
  async () => {
    const files = [
      "Export.xlsx",
      "import flow excel ex works (1).xlsx",
      "IMPORT WORK FLOW EXCEL 2026.xlsx",
    ];
    const counts = [];
    for (const file of files)
      counts.push(
        ...(
          await parseWorkbook(
            await readFile(join(process.env.WORKFLOW_FIXTURES_DIR, file)),
          )
        ).sheets.map((sheet) => sheet.steps.length),
      );
    assert.deepEqual(counts, [31, 18, 21, 14, 38, 60]);
  },
);
