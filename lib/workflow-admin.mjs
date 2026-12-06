import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, pool, transaction } from "./db.mjs";
import { permit } from "./access.mjs";
import { check } from "./domain.mjs";
import { bytes, put, remove } from "./objects.mjs";
import { scan } from "./storage.mjs";
import { maxWorkbookBytes, parseWorkbook } from "./workflow-parser.mjs";
import {
  compareDefinitions,
  definitionSchema,
  editableDefinition,
} from "./workflow-rules.mjs";

const keySchema = definitionSchema.shape.key;
const versionSchema = z.number().int().positive();
const idSchema = z.uuid();
const revisionInput = z
  .object({ key: keySchema, revision: versionSchema })
  .strict();
const sheetIndex = z.number().int().min(0).max(19);
const layout = z
  .object({
    layout: z.enum(["across", "down"]),
    row: z.number().int().min(1).max(1048576),
    column: z.number().int().min(1).max(16384),
  })
  .strict();
const mappingSchema = z
  .object({
    sheet: sheetIndex,
    target: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("existing"), key: keySchema }).strict(),
      z
        .object({
          kind: z.literal("new"),
          key: keySchema,
          name: definitionSchema.shape.name,
          department: definitionSchema.shape.department,
        })
        .strict(),
    ]),
    overrides: z
      .array(
        z
          .object({
            cell: z.string().max(20),
            name: z.string().trim().min(1).max(2000).optional(),
            stage: z.string().trim().max(200).optional(),
            ignore: z.boolean().optional(),
          })
          .strict(),
      )
      .max(500),
  })
  .strict();

async function write(fn) {
  return transaction(async (db) => {
    await db.query("select pg_advisory_xact_lock(1460741128)");
    return fn(db);
  });
}
async function latest(db, key) {
  return (
    await db.query(
      "select version,definition from templates where key=$1 order by version desc limit 1",
      [key],
    )
  ).rows[0];
}
async function draftFor(db, key, revision) {
  const draft = (
    await db.query("select * from workflow_drafts where key=$1 for update", [
      key,
    ])
  ).rows[0];
  check(draft, "Draft unavailable.", 404);
  check(
    draft.revision === revision,
    "This draft was changed. Reopen it before saving.",
    409,
  );
  return draft;
}
async function insertDraft(db, user, definition, source = null) {
  const result = await db.query(
    "insert into workflow_drafts(key,definition,updated_by,source_import_id) values($1,$2,$3,$4) on conflict do nothing returning revision",
    [definition.key, definition, user.id, source],
  );
  check(
    result.rowCount,
    "A draft already exists for this workflow. Open or discard it first.",
    409,
  );
  return result.rows[0].revision;
}
function validated(definition) {
  const parsed = definitionSchema.parse(definition);
  check(
    parsed.steps.length > 0,
    "Add at least one activity before publishing.",
  );
  check(
    new Set(parsed.steps.map((s) => s.id)).size === parsed.steps.length,
    "Activity identifiers must be unique.",
  );
  check(
    parsed.steps.every(
      (s) =>
        !s.defaultTeam ||
        s.defaultTeam === "Admin" ||
        s.defaultTeam === parsed.department,
    ),
    "Choose the workflow's department or Admin as the default team.",
  );
  return parsed;
}
async function sessionFor(db, user, id, lock = false) {
  const s = (
    await db.query(
      "select * from workflow_import_sessions where id=$1 and uploaded_by=$2 and expires_at>now()" +
        (lock ? " for update" : ""),
      [id, user.id],
    )
  ).rows[0];
  check(s?.status === "PARSED", "Import session unavailable or expired.", 404);
  return s;
}
function brief(parsed) {
  return parsed.sheets.map(
    ({ name, layout, row, column, steps, warnings }, index) => ({
      index,
      name,
      layout,
      row,
      column,
      count: steps.length,
      warnings: warnings.length,
    }),
  );
}
async function buildImport(db, session, maps) {
  const keys = new Set(),
    sheets = new Set();
  const results = [];
  for (const mapping of maps) {
    const { target } = mapping;
    check(
      !keys.has(target.key) && !sheets.has(mapping.sheet),
      "Map each worksheet and template only once.",
    );
    keys.add(target.key);
    sheets.add(mapping.sheet);
    const prior = await latest(db, target.key);
    check(
      target.kind === "new" ? !prior : prior,
      target.kind === "new"
        ? "A published workflow already uses this key."
        : "The mapped workflow does not exist.",
    );
    const previous = prior ? editableDefinition(prior.definition) : null;
    const sheet = session.parsed.sheets[mapping.sheet];
    check(sheet?.steps.length, "Choose a layout with at least one activity.");
    const overrides = new Map(mapping.overrides.map((o) => [o.cell, o]));
    check(
      overrides.size === mapping.overrides.length &&
        [...overrides.keys()].every((cell) =>
          sheet.steps.some((step) => step.sourceCell === cell),
        ),
      "An override references an invalid worksheet cell.",
    );
    const oldSteps = new Map();
    for (const step of previous?.steps || []) {
      const sequence = oldSteps.get(step.original) || [];
      sequence.push(step);
      oldSteps.set(step.original, sequence);
    }
    const steps = sheet.steps.flatMap(({ originalLabel, sourceCell }) => {
      const original = oldSteps.get(originalLabel)?.shift();
      const override = overrides.get(sourceCell);
      if (override?.ignore) return [];
      return [
        {
          id: original?.id || randomUUID(),
          original: originalLabel,
          name:
            override?.name ||
            original?.name ||
            originalLabel.replace(/\s+/g, " "),
          stage: override?.stage ?? original?.stage ?? "",
          mandatory: original?.mandatory ?? true,
          regulatory: original?.regulatory ?? false,
          defaultTeam: original?.defaultTeam || "",
          offset: original?.offset ?? 2,
          condition: original?.condition ?? null,
          sourceCell,
        },
      ];
    });
    const draft = validated({
      key: target.key,
      name: previous?.name || target.name,
      department: previous?.department || target.department,
      steps,
    });
    results.push({
      draft,
      version: (prior?.version || 0) + 1,
      changes: compareDefinitions(previous, draft),
    });
  }
  return results;
}

export async function startWorkflowImport(user, name, buffer) {
  await permit(user, "admin");
  check(
    /\.xlsx$/i.test(name),
    "Choose an .xlsx workbook. Macro-enabled .xlsm files are not supported.",
  );
  check(buffer.length <= maxWorkbookBytes, "Workbook exceeds 10 MB.", 413);
  await scan(buffer);
  const parsed = await parseWorkbook(buffer);
  const id = randomUUID(),
    key = randomUUID();
  if (process.env.VERCEL)
    check(
      process.env.R2_BUCKET,
      "Configure private object storage for workbook uploads.",
      503,
    );
  await put(
    key,
    buffer,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  try {
    await write(async (db) => {
      await db.query(
        "insert into workflow_import_sessions(id,file_key,file_name,sha256,uploaded_by,status,parsed) values($1,$2,$3,$4,$5,'PARSED',$6)",
        [
          id,
          key,
          name,
          createHash("sha256").update(buffer).digest("hex"),
          user.id,
          parsed,
        ],
      );
      await audit(db, user.id, null, "Workflow workbook uploaded", {
        id,
        name,
        sheets: parsed.sheets.length,
      });
    });
  } catch (error) {
    await remove(key).catch(() => {});
    throw error;
  }
  return { id, sheets: brief(parsed) };
}
export async function workflowAdmin(user, action, input = {}) {
  await permit(user, "admin");
  switch (action) {
    case "list": {
      const { rows } = await pool.query(`with current as (
        select distinct on(key) key,version,definition from templates order by key,version desc
      )
      select coalesce(c.key,d.key) as key,c.version,(d.key is not null) as draft,
      coalesce(c.definition->>'name',d.definition->>'name') as name,
      coalesce(c.definition->>'department',d.definition->>'department') as department,
      jsonb_array_length(coalesce(c.definition,d.definition)->'steps') as count,
      coalesce(s.active,true) as active,p.published_at,u.name as published_by
      from current c full join workflow_drafts d on d.key=c.key
      left join workflow_settings s on s.key=coalesce(c.key,d.key)
      left join workflow_publications p on p.key=c.key and p.version=c.version
      left join users u on u.id=p.published_by order by name`);
      return rows;
    }
    case "history": {
      const key = keySchema.parse(input.key);
      const { rows } = await pool.query(
        `select t.version,jsonb_array_length(t.definition->'steps') as count,p.published_at,u.name as published_by
        from templates t left join workflow_publications p using(key,version) left join users u on u.id=p.published_by
        where t.key=$1 order by t.version desc`,
        [key],
      );
      return rows.map((row, index) => ({
        ...row,
        status: index ? "Retired" : "Published",
      }));
    }
    case "view":
    case "compare": {
      const key = keySchema.parse(input.key);
      const get = async (version) => {
        const result = await pool.query(
          "select definition from templates where key=$1 and version=$2",
          [key, versionSchema.parse(version)],
        );
        check(result.rowCount, "Published version unavailable.", 404);
        return editableDefinition(result.rows[0].definition);
      };
      if (action === "view")
        return { definition: await get(input.version), version: input.version };
      const [from, to] = await Promise.all([get(input.from), get(input.to)]);
      return { from, to, changes: compareDefinitions(from, to) };
    }
    case "draft":
      return write(async (db) => {
        const key = keySchema.parse(input.key);
        const existing = (
          await db.query("select * from workflow_drafts where key=$1", [key])
        ).rows[0];
        const previous = await latest(db, key);
        if (existing)
          return {
            definition: existing.definition,
            revision: existing.revision,
            version: (previous?.version || 0) + 1,
          };
        const source =
          input.from === undefined
            ? previous
            : (
                await db.query(
                  "select definition from templates where key=$1 and version=$2",
                  [key, versionSchema.parse(input.from)],
                )
              ).rows[0];
        check(source, "Workflow unavailable.", 404);
        const definition = editableDefinition(source.definition);
        const revision = await insertDraft(db, user, definition);
        await audit(db, user.id, null, "Workflow draft created", {
          key,
          version: previous.version + 1,
        });
        return { definition, revision, version: previous.version + 1 };
      });
    case "save":
    case "validate":
    case "publish":
    case "discard":
      return write(async (db) => {
        const { key, revision } = revisionInput.parse({
          key: input.key,
          revision: input.revision,
        });
        const draft = await draftFor(db, key, revision),
          previous = await latest(db, key);
        const version = (previous?.version || 0) + 1;
        if (action === "discard") {
          await db.query("delete from workflow_drafts where key=$1", [key]);
          await audit(db, user.id, null, "Workflow draft discarded", {
            key,
            version,
          });
          return {};
        }
        if (action === "save") {
          const definition = definitionSchema.parse(input.definition);
          check(
            definition.key === key &&
              definition.department === draft.definition.department,
            "A draft cannot change its key or department.",
          );
          check(
            new Set(definition.steps.map((s) => s.id)).size ===
              definition.steps.length,
            "Activity identifiers must be unique.",
          );
          const known = new Map(draft.definition.steps.map((s) => [s.id, s]));
          for (const step of definition.steps) {
            const previous = known.get(step.id);
            check(
              previous
                ? step.original === previous.original &&
                    step.sourceCell === previous.sourceCell
                : !step.sourceCell,
              "Original labels and workbook cells are read-only.",
            );
          }
          const { rows } = await db.query(
            "update workflow_drafts set definition=$2,revision=revision+1,updated_by=$3,updated_at=now() where key=$1 returning revision",
            [key, definition, user.id],
          );
          await audit(db, user.id, null, "Workflow draft saved", {
            key,
            version,
            activityCount: definition.steps.length,
          });
          return { definition, revision: rows[0].revision, version };
        }
        const definition = validated(draft.definition);
        const earlier = previous
          ? editableDefinition(previous.definition)
          : null;
        const changes = compareDefinitions(earlier, definition),
          countChanged = Boolean(
            earlier && earlier.steps.length !== definition.steps.length,
          );
        if (action === "validate")
          return {
            version,
            changes,
            countChanged,
            count: definition.steps.length,
          };
        check(
          input.confirmed === true,
          "Confirm publication before proceeding.",
        );
        await db.query(
          "insert into templates(key,version,definition) values($1,$2,$3)",
          [key, version, definition],
        );
        await db.query(
          "insert into workflow_publications(key,version,published_by,source_import_id) values($1,$2,$3,$4)",
          [key, version, user.id, draft.source_import_id],
        );
        await db.query("delete from workflow_drafts where key=$1", [key]);
        await audit(db, user.id, null, "Workflow published", {
          key,
          version,
          activityCount: definition.steps.length,
        });
        return { version };
      });
    case "active":
      return write(async (db) => {
        const key = keySchema.parse(input.key),
          active = z.boolean().parse(input.active);
        check(
          await latest(db, key),
          "Publish the workflow before changing its availability.",
        );
        await db.query(
          "insert into workflow_settings(key,active) values($1,$2) on conflict(key) do update set active=excluded.active",
          [key, active],
        );
        await audit(db, user.id, null, "Workflow availability changed", {
          key,
          active,
        });
        return {};
      });
    case "preview": {
      const sid = idSchema.parse(input.id),
        index = sheetIndex.parse(input.sheet);
      const session = await sessionFor(pool, user, sid);
      const sheet = session.parsed.sheets[index];
      check(sheet, "Unknown worksheet.");
      return { sheet, sheets: brief(session.parsed) };
    }
    case "layout": {
      const sid = idSchema.parse(input.id),
        index = sheetIndex.parse(input.sheet),
        spec = layout.parse(input.layout);
      const session = await sessionFor(pool, user, sid);
      check(session.parsed.sheets[index], "Unknown worksheet.");
      const overrides = Object.fromEntries(
        session.parsed.sheets.map((sheet, i) => [
          i,
          { layout: sheet.layout, row: sheet.row, column: sheet.column },
        ]),
      );
      overrides[index] = spec;
      const parsed = await parseWorkbook(
        await bytes(session.file_key),
        overrides,
      );
      await write(async (db) => {
        const current = await sessionFor(db, user, sid, true);
        const expected = session.mapping?.layoutRevision || 0;
        check(
          (current.mapping?.layoutRevision || 0) === expected,
          "The import preview changed. Reopen the worksheet.",
          409,
        );
        await db.query(
          "update workflow_import_sessions set parsed=$2,mapping=$3 where id=$1",
          [sid, parsed, { layoutRevision: expected + 1 }],
        );
        await audit(db, user.id, null, "Workflow import layout changed", {
          id: sid,
          sheet: index,
          ...spec,
        });
      });
      return { sheet: parsed.sheets[index], sheets: brief(parsed) };
    }
    case "review":
    case "commit":
      return write(async (db) => {
        const sid = idSchema.parse(input.id),
          session = await sessionFor(db, user, sid, true);
        let mappings = input.mappings;
        if (action === "commit") {
          check(
            input.review === session.mapping?.review,
            "Review the current mapping before creating drafts.",
            409,
          );
          mappings = session.mapping?.sheets;
        }
        const maps = z.array(mappingSchema).min(1).max(20).parse(mappings);
        const imports = await buildImport(db, session, maps);
        const summary = imports.map(({ draft, version, changes }) => ({
          key: draft.key,
          name: draft.name,
          version,
          count: draft.steps.length,
          changes,
        }));
        if (action === "review") {
          const review = randomUUID();
          await db.query(
            "update workflow_import_sessions set mapping=$2 where id=$1",
            [
              sid,
              {
                ...session.mapping,
                sheets: maps,
                review,
                versions: summary.map((row) => row.version),
              },
            ],
          );
          await audit(db, user.id, null, "Workflow import mapping saved", {
            id: sid,
            templates: summary.map((row) => row.key),
          });
          return { review, summary };
        }
        check(
          summary.every(
            (row, index) => row.version === session.mapping?.versions?.[index],
          ),
          "A published workflow changed. Review the mapping again.",
          409,
        );
        for (const { draft } of imports)
          await insertDraft(db, user, draft, sid);
        await db.query(
          "update workflow_import_sessions set status='COMMITTED' where id=$1",
          [sid],
        );
        await audit(
          db,
          user.id,
          null,
          "Workflow workbook committed as drafts",
          { id: sid, templates: summary.map((row) => row.key) },
        );
        return { summary };
      });
    case "discardImport":
      return write(async (db) => {
        const id = idSchema.parse(input.id);
        await sessionFor(db, user, id, true);
        await db.query(
          "update workflow_import_sessions set status='DISCARDED',expires_at=now() where id=$1",
          [id],
        );
        await audit(db, user.id, null, "Workflow import discarded", { id });
        return {};
      });
    default:
      check(false, "Unknown workflow action.");
  }
}
export async function cleanWorkflowImports() {
  return transaction(async (db) => {
    const { rows } = await db.query(
      "select id,file_key from workflow_import_sessions where expires_at<=now() order by expires_at limit 20 for update skip locked",
    );
    for (const row of rows) {
      try {
        await remove(row.file_key);
      } catch (error) {
        if (error.code !== "ENOENT" && error.name !== "NoSuchKey") continue;
      }
      await db.query("delete from workflow_import_sessions where id=$1", [
        row.id,
      ]);
    }
    return rows.length;
  });
}
