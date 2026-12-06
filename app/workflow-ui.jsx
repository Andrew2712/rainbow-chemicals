import { api } from "./ui";

export function workflowRequest(action, input = {}) {
  return api("/api/workflows", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
}
export function WorkflowChanges({ changes }) {
  return changes.length ? (
    <div className="scroll workflow-changes">
      <table>
        <thead>
          <tr>
            <th>Change</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change, index) => (
            <tr key={index}>
              <td>{change.kind}</td>
              <td>
                {change.from ? change.from + ". " + change.before : "—"}
                {change.fields?.map(({ field, before }) => (
                  <small key={field}>
                    {fieldLabel(field)} · {fieldValue(field, before)}
                  </small>
                ))}
              </td>
              <td>
                {change.to ? change.to + ". " + change.after : "—"}
                {change.fields?.map(({ field, after }) => (
                  <small key={field}>
                    {fieldLabel(field)} · {fieldValue(field, after)}
                  </small>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No activity changes.</p>
  );
}
export const questions = {
  payment: "Payment method",
  fob: "Freight on board",
  dmBarcode: "DM barcode",
  direct: "Direct shipment",
  stock: "Stock shipment",
};
function fieldLabel(field) {
  return (
    {
      name: "Display name",
      stage: "Stage",
      condition: "Rule",
      mandatory: "Required",
      regulatory: "Regulatory",
      defaultTeam: "Default team",
      offset: "Days until due",
    }[field] || field
  );
}
function fieldValue(field, value) {
  if (field === "condition") return ruleLabel(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field === "defaultTeam" && !value) return "Shipment assignee";
  return value === "" || value == null ? "—" : value;
}
export function ruleLabel(rule) {
  if (!rule) return "Always applies";
  return (
    questions[rule.requires] +
    " is " +
    (typeof rule.equals === "boolean"
      ? rule.equals
        ? "Yes"
        : "No"
      : rule.equals === "ADVANCE"
        ? "Advance"
        : "LC")
  );
}
