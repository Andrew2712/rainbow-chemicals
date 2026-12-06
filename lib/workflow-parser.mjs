import Excel from "exceljs/dist/exceljs.min.js";
import { inflateRawSync } from "node:zlib";
import { check } from "./domain.mjs";

export const maxWorkbookBytes = 10 * 1024 * 1024;
const maxExpanded = 64 * 1024 * 1024;
const maxSteps = 500;
const autoNamed = /^Column\s*\d+$/i;
const workbookError = "This file is not a valid unencrypted .xlsx workbook.";

// Check both the declared ZIP sizes and actual inflated size before ExcelJS opens it.
function checkArchive(buf) {
  check(buf.length <= maxWorkbookBytes, "Workbook exceeds 10 MB.", 413);
  check(buf.length >= 22 && buf.readUInt32LE(0) === 0x04034b50, workbookError);
  let end = buf.length - 22;
  const start = Math.max(0, end - 65535);
  while (
    end >= start &&
    (buf.readUInt32LE(end) !== 0x06054b50 ||
      end + 22 + buf.readUInt16LE(end + 20) !== buf.length)
  )
    end--;
  check(end >= start, workbookError);
  const count = buf.readUInt16LE(end + 10),
    directory = buf.readUInt32LE(end + 16);
  check(
    buf.readUInt32LE(end + 4) === 0 &&
      count <= 1000 &&
      buf.readUInt16LE(end + 8) === count &&
      directory + buf.readUInt32LE(end + 12) === end,
    workbookError,
  );
  let offset = directory,
    expanded = 0;
  const files = new Set();
  for (let i = 0; i < count; i++) {
    check(
      offset + 46 <= end && buf.readUInt32LE(offset) === 0x02014b50,
      workbookError,
    );
    const flags = buf.readUInt16LE(offset + 8),
      method = buf.readUInt16LE(offset + 10);
    const packed = buf.readUInt32LE(offset + 20),
      size = buf.readUInt32LE(offset + 24);
    const length = buf.readUInt16LE(offset + 28),
      local = buf.readUInt32LE(offset + 42);
    const name = buf.toString("utf8", offset + 46, offset + 46 + length);
    offset +=
      46 +
      length +
      buf.readUInt16LE(offset + 30) +
      buf.readUInt16LE(offset + 32);
    expanded += size;
    check(
      expanded <= maxExpanded,
      "Workbook expands beyond the processing limit.",
      413,
    );
    check(
      offset <= end &&
        !(flags & 1) &&
        [0, 8].includes(method) &&
        local + 30 <= directory &&
        buf.readUInt32LE(local) === 0x04034b50,
      workbookError,
    );
    const localNameLength = buf.readUInt16LE(local + 26),
      localName = buf.toString(
        "utf8",
        local + 30,
        local + 30 + localNameLength,
      );
    const dataStart =
      local + 30 + localNameLength + buf.readUInt16LE(local + 28);
    check(
      name === localName &&
        buf.readUInt16LE(local + 8) === method &&
        !(buf.readUInt16LE(local + 6) & 1) &&
        dataStart + packed <= directory &&
        !files.has(name) &&
        !name.split(/[\\/]/).includes(".."),
      workbookError,
    );
    check(
      !/vbaProject|macroSheets/i.test(name),
      "Macro-enabled workbooks are not supported.",
    );
    files.add(name);
    const compressed = buf.subarray(dataStart, dataStart + packed);
    let content;
    try {
      content =
        method === 0
          ? compressed
          : inflateRawSync(compressed, { maxOutputLength: Math.max(size, 1) });
    } catch {
      check(false, workbookError);
    }
    check(content.length === size, workbookError);
    if (name === "[Content_Types].xml")
      check(
        !/macroEnabled|vbaProject/i.test(content.toString("utf8")),
        "Macro-enabled workbooks are not supported.",
      );
  }
  check(
    offset === end &&
      files.has("[Content_Types].xml") &&
      files.has("xl/workbook.xml"),
    workbookError,
  );
}

function labelOf(cell) {
  let value = cell.value;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    value =
      value.result ??
      value.text ??
      value.richText?.map(({ text }) => text).join("") ??
      "";
  }
  return String(value ?? "").trim();
}
function active(label) {
  return label && !autoNamed.test(label);
}

function layoutFor(sheet) {
  const first = sheet.getRow(1);
  const columns = first.values.filter((value) => value !== undefined).length;
  if (columns > 1 || sheet.rowCount <= 1)
    return { layout: "across", row: 1, column: 1 };
  const header =
    /^(activity|activities|step|steps|task|tasks|activity name)$/i.test(
      labelOf(first.getCell(1)),
    );
  return { layout: "down", row: header ? 2 : 1, column: 1 };
}

function parseSheet(sheet, override) {
  const spec = override ?? layoutFor(sheet);
  const warnings = [],
    columns = [],
    steps = [],
    seen = new Set();
  if (sheet.state !== "visible")
    warnings.push({
      code: "HIDDEN_SHEET",
      message: "This worksheet is hidden.",
    });
  const selected = [];
  if (spec.layout === "across")
    sheet.getRow(spec.row).eachCell((cell) => selected.push(cell));
  else
    sheet.eachRow((row, index) => {
      if (index >= spec.row && row.getCell(spec.column).value != null)
        selected.push(row.getCell(spec.column));
    });
  const indexOf = (cell) => (spec.layout === "across" ? cell.col : cell.row);
  const end = selected.reduce((last, cell) => Math.max(last, indexOf(cell)), 0);
  const beginning = spec.layout === "across" ? 1 : spec.row;
  check(end - beginning < 20000, "The selected area is too large to preview.");
  const cells = new Map(selected.map((cell) => [indexOf(cell), cell]));
  for (let index = beginning; index <= end; index++) {
    const address =
      spec.layout === "across"
        ? sheet.getRow(spec.row).getCell(index).address
        : sheet.getRow(index).getCell(spec.column).address;
    const cell = cells.get(index);
    const label = cell ? labelOf(cell.master) : "";
    check(label.length <= 2000, "An activity label exceeds 2,000 characters.");
    let reason;
    if (cell?.isMerged && cell.master.address !== address) reason = "MERGED";
    else if (!label) reason = "BLANK";
    else if (!active(label)) reason = "AUTO_NAMED";
    const fingerprint = label.replace(/\s+/g, " ").toLowerCase();
    if (!reason && seen.has(fingerprint)) {
      warnings.push({
        code: "DUPLICATE",
        message: "Duplicate activity kept for review.",
        cell: address,
      });
    }
    if (cell?.isMerged && cell.master.address === address)
      warnings.push({
        code: "MERGED",
        message: "Merged cell uses the top-left value.",
        cell: address,
      });
    if (!reason) {
      seen.add(fingerprint);
      steps.push({
        position: steps.length + 1,
        originalLabel: label,
        sourceCell: address,
      });
      check(
        steps.length <= maxSteps,
        "A worksheet has more than 500 activities.",
      );
    }
    const previous = columns.at(-1);
    if (reason === "BLANK" && previous?.reason === "BLANK") {
      previous.endCell = address;
      previous.count = (previous.count || 1) + 1;
    } else
      columns.push({
        index,
        label,
        cell: address,
        ignored: Boolean(reason),
        ...(reason ? { reason } : {}),
      });
  }
  return {
    name: sheet.name,
    headerRow: spec.row,
    ...spec,
    columns,
    steps,
    warnings,
  };
}

export async function parseWorkbook(buffer, overrides = {}) {
  checkArchive(buffer);
  const book = new Excel.Workbook();
  try {
    await book.xlsx.load(buffer);
  } catch {
    check(false, workbookError);
  }
  check(
    book.worksheets.length > 0 && book.worksheets.length <= 20,
    "Choose a workbook with 1–20 worksheets.",
  );
  return {
    sheets: book.worksheets.map((sheet, index) =>
      parseSheet(sheet, overrides[index]),
    ),
  };
}
