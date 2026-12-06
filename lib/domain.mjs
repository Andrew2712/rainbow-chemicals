import Decimal from "decimal.js";
import { randomUUID } from "node:crypto";
import { evaluateRule } from "./workflow-rules.mjs";
export const roles = ["Admin", "Export", "Import", "Management"];
export const states = [
  "Not Started",
  "In Progress",
  "Blocked",
  "Completed",
  "Not Applicable",
];
export const currencies = ["USD", "AED", "EUR", "INR", "GBP"];
export const docTypes = {
  Export: [
    "Shipment Progress Report",
    "Proforma Invoice",
    "Commercial Invoice",
    "Packing List",
  ],
  Import: [
    "Import Shipment Progress Report",
    "Supplier Invoice Record",
    "Purchase/Import Cost Statement",
    "Import Shipment Summary",
  ],
};
export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message, status) {
  if (!ok) throw new InputError(message, status);
}
export function allowed(role, action, department) {
  if (!roles.includes(role)) return false;
  if (action === "admin") return role === "Admin";
  if (action === "approve") return role === "Admin" || role === "Management";
  if (action === "read")
    return role === "Admin" || role === "Management" || role === department;
  return action === "write" && (role === "Admin" || role === department);
}
export const today = () => new Date().toISOString().slice(0, 10);
export function tasksFor(
  template,
  answers,
  assignee,
  date = today(),
  teamOwners = {},
) {
  return template.steps.map((step, index) => {
    const { applies, reason } = evaluateRule(step.condition, answers);
    const due = new Date(date + "T00:00:00Z");
    due.setUTCDate(due.getUTCDate() + (step.offset ?? 2));
    return {
      ...step,
      id: randomUUID(),
      position: index + 1,
      mandatory: step.mandatory ?? true,
      assignee: teamOwners[step.defaultTeam] ?? assignee,
      due: due.toISOString().slice(0, 10),
      status: applies ? "Not Started" : "Not Applicable",
      reason,
      completed: null,
    };
  });
}
export function metrics(tasks, eta, date = today()) {
  const applicable = tasks.filter((t) => t.status !== "Not Applicable");
  const done = applicable.filter((t) => t.status === "Completed").length;
  const blocked = applicable.some((t) => t.status === "Blocked");
  const complete =
    tasks.length > 0 &&
    applicable.every((t) => !t.mandatory || t.status === "Completed");
  const status = complete
    ? "Completed"
    : blocked
      ? "Blocked"
      : eta && eta < date
        ? "Delayed"
        : applicable.some((t) => t.status !== "Not Started")
          ? "In Progress"
          : "Pending";
  return {
    status,
    progress: applicable.length
      ? Math.round((done / applicable.length) * 100)
      : 0,
    done,
    overdue: applicable.filter(
      (t) => t.due && t.due < date && t.status !== "Completed",
    ).length,
  };
}
export function money(input, digits = 2) {
  check(
    typeof input === "string" &&
      new RegExp("^\\d{1,12}(?:\\.\\d{1," + digits + "})?$").test(input),
    "Enter a positive decimal amount or zero.",
  );
  return new Decimal(input);
}
export function lineAmount(percent, base, rate, amount) {
  return (percent ? money(base).times(money(rate, 4)).div(100) : money(amount))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
}
export function totals(lines) {
  const result = {};
  for (const l of lines) {
    const row = (result[l.currency] ??= {
      invoice: "0.00",
      charges: "0.00",
      total: "0.00",
    });
    const k = l.category === "Invoice" ? "invoice" : "charges";
    row[k] = new Decimal(row[k]).plus(l.amount).toFixed(2);
    row.total = new Decimal(row.total).plus(l.amount).toFixed(2);
  }
  return result;
}
