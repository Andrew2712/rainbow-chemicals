import { z } from "zod";
const booleans = ["fob", "dmBarcode", "direct", "stock"];
export const ruleSchema = z
  .union([
    z
      .object({
        requires: z.literal("payment"),
        equals: z.enum(["ADVANCE", "LC"]),
      })
      .strict(),
    z.object({ requires: z.enum(booleans), equals: z.boolean() }).strict(),
  ])
  .nullable();
const legacy = {
  adv: { requires: "payment", equals: "ADVANCE" },
  lc: { requires: "payment", equals: "LC" },
};
export function currentRule(condition) {
  if (!condition || typeof condition === "object") return condition || null;
  return (
    legacy[condition] || {
      requires: condition === "dm" ? "dmBarcode" : condition,
      equals: true,
    }
  );
}
export function evaluateRule(condition, answers) {
  const rule = currentRule(condition);
  if (!rule) return { applies: true, reason: "" };
  const answer =
    rule.requires === "payment"
      ? answers.payment?.toUpperCase()
      : rule.requires === "dmBarcode"
        ? (answers.dmBarcode ?? answers.dm)
        : answers[rule.requires];
  const applies =
    (typeof rule.equals === "boolean" ? Boolean(answer) : answer) ===
    rule.equals;
  const label = rule.requires === "payment" ? rule.equals : rule.requires;
  return { applies, reason: applies ? "" : label + " condition not met" };
}
const text = (max) => z.string().trim().min(1).max(max);
export const stepSchema = z
  .object({
    id: z.string().min(1).max(60),
    original: text(2000),
    name: text(2000),
    stage: z.string().trim().max(200),
    mandatory: z.boolean(),
    regulatory: z.boolean(),
    defaultTeam: z.enum(["", "Admin", "Export", "Import"]),
    offset: z.number().int().min(0).max(365),
    condition: ruleSchema,
    sourceCell: z.string().max(20).optional(),
  })
  .strict();
export const definitionSchema = z
  .object({
    key: z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/),
    name: text(200),
    department: z.enum(["Export", "Import"]),
    steps: z.array(stepSchema).max(500),
  })
  .strict();
export function editableDefinition(definition) {
  return {
    key: definition.key,
    name: definition.name,
    department: definition.department,
    steps: definition.steps.map((step, index) => ({
      id: step.id || "original-" + index,
      original: step.original.trim(),
      name: step.name.trim(),
      stage: step.stage || "",
      regulatory: !!step.regulatory,
      mandatory: step.mandatory ?? true,
      defaultTeam: step.defaultTeam || "",
      offset: step.offset ?? 2,
      condition: currentRule(step.condition),
      ...(step.sourceCell ? { sourceCell: step.sourceCell } : {}),
    })),
  };
}
function indexed(steps) {
  const result = new Map(),
    occurrences = new Map();
  for (const [index, step] of steps.entries()) {
    const n = occurrences.get(step.original) || 0;
    occurrences.set(step.original, n + 1);
    result.set(JSON.stringify([step.original, n]), { step, index });
  }
  return result;
}
export function compareDefinitions(from, to) {
  const before = indexed(from?.steps || []),
    after = indexed(to?.steps || []),
    differences = [];
  for (const [key, entry] of before)
    if (!after.has(key))
      differences.push({
        kind: "Removed",
        before: entry.step.name,
        from: entry.index + 1,
      });
  for (const [key, entry] of after) {
    const previous = before.get(key);
    if (!previous) {
      differences.push({
        kind: "Added",
        after: entry.step.name,
        to: entry.index + 1,
      });
      continue;
    }
    const {
      id: oldId,
      original: oldLabel,
      sourceCell: oldCell,
      ...oldValues
    } = previous.step;
    const {
      id: newId,
      original: newLabel,
      sourceCell: newCell,
      ...newValues
    } = entry.step;
    const fields = Object.keys(newValues).filter(
      (field) =>
        JSON.stringify(oldValues[field]) !== JSON.stringify(newValues[field]),
    );
    if (fields.length)
      differences.push({
        kind: "Changed",
        before: previous.step.name,
        after: entry.step.name,
        from: previous.index + 1,
        to: entry.index + 1,
        fields: fields.map((field) => ({
          field,
          before: oldValues[field],
          after: newValues[field],
        })),
      });
    if (previous.index !== entry.index)
      differences.push({
        kind: "Moved",
        before: previous.step.name,
        after: entry.step.name,
        from: previous.index + 1,
        to: entry.index + 1,
      });
  }
  return differences;
}
