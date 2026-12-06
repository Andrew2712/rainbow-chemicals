import { readFile } from "node:fs/promises";

const expectedCounts = [31, 18, 21, 14, 38, 60];
const chargeNames = [
  "Invoice amount",
  "Freight",
  "COO",
  "Marine insurance",
  "Other certificates",
  "Other",
  "Clearance",
  "Transport",
  "Delivery order",
];

export async function migrate(db) {
  const [schema, workflowSchema, catalogue] = await Promise.all([
    readFile(new URL("./schema.sql", import.meta.url), "utf8"),
    readFile(new URL("./workflow-schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../lib/workflows.json", import.meta.url), "utf8"),
  ]);
  const templates = JSON.parse(catalogue);
  if (templates.map((t) => t.steps.length).join() !== expectedCounts.join())
    throw Error("Workflow activity counts failed validation.");

  // Serialize setup runs against the same database.
  await db.query("select pg_advisory_xact_lock(1460741127)");
  await db.query(schema);
  await db.query(workflowSchema);
  for (const template of templates)
    await db.query(
      "insert into templates(key,version,definition) values($1,1,$2) on conflict do nothing",
      [template.key, template],
    );
  for (const name of chargeNames)
    await db.query(
      "insert into charges(name,category,percent) values($1,$2,$3) on conflict do nothing",
      [
        name,
        name === "Invoice amount" ? "Invoice" : "Charge",
        name === "Freight",
      ],
    );

  const keys = templates.map((template) => template.key);
  const stored = await db.query(
    "select key,jsonb_array_length(definition->'steps') as count from templates where version=1 and key=any($1)",
    [keys],
  );
  const counts = keys.map(
    (key) => stored.rows.find((row) => row.key === key)?.count,
  );
  if (counts.join() !== expectedCounts.join())
    throw Error("Stored workflow activity counts failed validation.");
  return { counts };
}
