import { parseWorkbook } from "../lib/workflow-parser.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const dir = process.argv[2];
if (!dir) throw Error("Supply workbook directory.");
const config = JSON.parse(
  await readFile(new URL("./mapping.json", import.meta.url)),
);
const output = [];
for (const [file, definitions] of Object.entries(config)) {
  const book = await parseWorkbook(
    await readFile(join(dir, file)),
    Object.fromEntries(
      definitions.map((_, i) => [i, { layout: "across", row: 1, column: 1 }]),
    ),
  );
  for (const [index, d] of definitions.entries()) {
    const sheet = book.sheets[index];
    const labels = sheet.steps.map((step) => step.originalLabel);
    const stages = d.stages.flatMap(([name, count]) => Array(count).fill(name));
    if (labels.length !== stages.length)
      throw Error(
        sheet.name + ": expected " + stages.length + ", found " + labels.length,
      );
    output.push({
      key: d.key,
      name: d.name,
      department: d.key === "EXP" ? "Export" : "Import",
      source: file,
      sheet: sheet.name,
      steps: labels.map((label, i) => ({
        original: label,
        name: label.trim().replace(/\s+/g, " "),
        stage: stages[i],
        regulatory:
          d.key === "FD" &&
          /Food Labels|Dubai Municipality|Health Certificates|Food Clearance/.test(
            stages[i],
          ),
        condition:
          Object.keys(d.rules).find((k) => d.rules[k].includes(i + 1)) || null,
      })),
    });
    console.log(d.name, labels.length);
  }
}
await writeFile(
  new URL("../lib/workflows.json", import.meta.url),
  JSON.stringify(output, null, 2) + "\n",
);
