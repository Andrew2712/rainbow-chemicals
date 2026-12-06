"use client";
import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Empty,
  Field,
  Icon,
  Modal,
  Select,
  api,
  showDate,
} from "./ui";
import { Heading } from "./views";
import { WorkflowImport } from "./workflow-import";
import {
  workflowRequest,
  WorkflowChanges,
  questions,
  ruleLabel,
} from "./workflow-ui";
import "./workflow-admin.css";

function RuleBuilder({ rule, save, close }) {
  const [question, setQuestion] = useState(rule?.requires || ""),
    [value, setValue] = useState(rule ? String(rule.equals) : ""),
    [advanced, setAdvanced] = useState(false),
    [raw, setRaw] = useState(JSON.stringify(rule, null, 2)),
    [error, setError] = useState("");
  const values =
    question === "payment"
      ? [
          ["ADVANCE", "Advance"],
          ["LC", "LC"],
        ]
      : [
          ["true", "Yes"],
          ["false", "No"],
        ];
  const candidate = question
    ? {
        requires: question,
        equals: question === "payment" ? value : value === "true",
      }
    : null;
  function submit(event) {
    event.preventDefault();
    if (!advanced) {
      save(candidate);
      return;
    }
    try {
      const rule = JSON.parse(raw);
      const valid =
        rule === null ||
        (rule &&
          Object.keys(rule).length === 2 &&
          Object.hasOwn(questions, rule.requires) &&
          (rule.requires === "payment"
            ? ["ADVANCE", "LC"].includes(rule.equals)
            : typeof rule.equals === "boolean"));
      if (!valid) throw Error();
      save(rule);
    } catch {
      setError(
        "Enter null or a rule with a supported requires key and equals value.",
      );
    }
  }
  return (
    <Modal title="Activity rule" close={close}>
      <form onSubmit={submit}>
        {error && <p role="alert">{error}</p>}
        {advanced ? (
          <Field label="Rule JSON">
            <textarea value={raw} onChange={(e) => setRaw(e.target.value)} />
          </Field>
        ) : (
          <>
            <Field label="Question">
              <Select
                items={[["", "No condition"], ...Object.entries(questions)]}
                value={question}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuestion(next);
                  setValue(next === "payment" ? "ADVANCE" : "true");
                }}
              />
            </Field>
            {question && (
              <div className="two">
                <Field label="Operator">
                  <Select items={["Equals"]} />
                </Field>
                <Field label="Value">
                  <Select
                    items={values}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </Field>
              </div>
            )}
            <p>{ruleLabel(candidate)}</p>
          </>
        )}
        <footer>
          <Button
            onClick={() => {
              setError("");
              setRaw(JSON.stringify(candidate, null, 2));
              setAdvanced(!advanced);
            }}
          >
            {advanced ? "Use rule builder" : "Advanced (JSON)"}
          </Button>
          <button className="primary">Apply rule</button>
        </footer>
      </form>
    </Modal>
  );
}
function Editor({ initial, close, run, afterChange }) {
  const [payload, setPayload] = useState(initial),
    [definition, setDefinition] = useState(initial.definition);
  const [rule, setRule] = useState(null),
    [validation, setValidation] = useState(null),
    [confirm, setConfirm] = useState(""),
    [drag, setDrag] = useState(null);
  const editable = Boolean(payload.revision),
    dirty = JSON.stringify(payload.definition) !== JSON.stringify(definition);
  const key = definition.key,
    input = { key, revision: payload.revision };
  function reduce(update) {
    setDefinition(update);
    setValidation(null);
  }
  function stepChange(index, change) {
    reduce({
      ...definition,
      steps: definition.steps.map((step, i) =>
        i === index ? { ...step, ...change } : step,
      ),
    });
  }
  function move(from, to) {
    if (to < 0 || to >= definition.steps.length || from === to) return;
    const steps = definition.steps.slice();
    const [step] = steps.splice(from, 1);
    steps.splice(to, 0, step);
    reduce({ ...definition, steps });
  }
  async function save() {
    const result = await run(() =>
      workflowRequest("save", { ...input, definition }),
    );
    if (result) {
      setPayload(result);
      setDefinition(result.definition);
      setValidation(null);
    }
  }
  async function validate(open) {
    const result = await run(() => workflowRequest("validate", input));
    if (result) {
      setValidation(result);
      if (open) setConfirm("publish");
    }
  }
  async function submit() {
    const result = await run(() =>
      workflowRequest(confirm, { ...input, confirmed: true }),
    );
    if (result) await afterChange();
  }
  return (
    <section className="panel workflow-editor">
      <header>
        <div>
          <h2>{definition.name}</h2>
          <p>
            Version {payload.version} · {definition.department} ·{" "}
            {definition.steps.length} activities
          </p>
        </div>
        <div className="actions">
          <Badge value={editable ? "Draft" : payload.status || "Published"} />
          <Button onClick={close}>Back to workflows</Button>
        </div>
      </header>
      {editable && (
        <div className="workflow-metadata">
          <Field label="Workflow name">
            <input
              required
              maxLength={200}
              value={definition.name}
              onChange={(e) => reduce({ ...definition, name: e.target.value })}
            />
          </Field>
          <Button
            icon="plus"
            onClick={() =>
              reduce({
                ...definition,
                steps: [
                  ...definition.steps,
                  {
                    id: crypto.randomUUID(),
                    original: "",
                    name: "",
                    stage: "",
                    mandatory: true,
                    regulatory: false,
                    offset: 2,
                    defaultTeam: "",
                    condition: null,
                  },
                ],
              })
            }
          >
            Add step
          </Button>
        </div>
      )}
      {definition.steps.length ? (
        <div
          className="scroll"
          role="region"
          aria-label="Workflow activities"
          tabIndex={0}
        >
          <table className="workflow-step-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Original label</th>
                <th scope="col">Display name</th>
                <th scope="col">Stage</th>
                <th scope="col">Required</th>
                <th scope="col">Regulatory</th>
                <th scope="col">Default team</th>
                <th scope="col">Due in days</th>
                <th scope="col">Rule</th>
                {editable && <th scope="col">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {definition.steps.map((step, index) => {
                const newStep = !payload.definition.steps.some(
                  (original) => original.id === step.id,
                );
                return (
                  <tr
                    key={step.id}
                    onDragOver={
                      editable
                        ? (e) => {
                            if (drag !== null) e.preventDefault();
                          }
                        : undefined
                    }
                    onDrop={
                      editable
                        ? (e) => {
                            e.preventDefault();
                            if (drag !== null) move(drag, index);
                            setDrag(null);
                          }
                        : undefined
                    }
                  >
                    <td>
                      {editable ? (
                        <span
                          draggable
                          onDragStart={(e) => {
                            setDrag(index);
                            e.dataTransfer.setData("text/plain", String(index));
                          }}
                          onDragEnd={() => setDrag(null)}
                          className="workflow-grip"
                          title="Drag to reorder"
                        >
                          ⠿ {index + 1}
                        </span>
                      ) : (
                        index + 1
                      )}
                    </td>
                    <td>
                      {newStep ? (
                        <input
                          aria-label={
                            "Original label for new activity " + (index + 1)
                          }
                          value={step.original}
                          maxLength={2000}
                          onChange={(e) =>
                            stepChange(index, {
                              original: e.target.value,
                              name:
                                step.name === step.original
                                  ? e.target.value
                                  : step.name,
                            })
                          }
                        />
                      ) : (
                        <>
                          <Icon name="lock" size={13} /> {step.original}
                        </>
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <input
                          aria-label={
                            "Display name for activity " + (index + 1)
                          }
                          maxLength={2000}
                          value={step.name}
                          onChange={(e) =>
                            stepChange(index, { name: e.target.value })
                          }
                        />
                      ) : (
                        step.name
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <input
                          aria-label={"Stage for activity " + (index + 1)}
                          maxLength={200}
                          value={step.stage}
                          onChange={(e) =>
                            stepChange(index, { stage: e.target.value })
                          }
                        />
                      ) : (
                        step.stage || "—"
                      )}
                    </td>
                    {["mandatory", "regulatory"].map((prop) => (
                      <td key={prop}>
                        {editable ? (
                          <input
                            type="checkbox"
                            aria-label={
                              (prop === "mandatory"
                                ? "Required"
                                : "Regulatory") +
                              " activity " +
                              (index + 1)
                            }
                            checked={step[prop]}
                            onChange={(e) =>
                              stepChange(index, { [prop]: e.target.checked })
                            }
                          />
                        ) : step[prop] ? (
                          "Yes"
                        ) : (
                          "No"
                        )}
                      </td>
                    ))}
                    <td>
                      {editable ? (
                        <Select
                          aria-label={
                            "Default team for activity " + (index + 1)
                          }
                          items={[
                            ["", "Shipment assignee"],
                            definition.department,
                            "Admin",
                          ]}
                          value={step.defaultTeam}
                          onChange={(e) =>
                            stepChange(index, { defaultTeam: e.target.value })
                          }
                        />
                      ) : (
                        step.defaultTeam || "Shipment assignee"
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <input
                          className="workflow-offset"
                          type="number"
                          min="0"
                          max="365"
                          aria-label={"Due offset for activity " + (index + 1)}
                          value={step.offset}
                          onChange={(e) =>
                            stepChange(index, {
                              offset: e.target.valueAsNumber,
                            })
                          }
                        />
                      ) : (
                        step.offset
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <Button
                          className="workflow-rule-button"
                          aria-label={"Rule for activity " + (index + 1)}
                          onClick={() => setRule(index)}
                        >
                          {ruleLabel(step.condition)}
                        </Button>
                      ) : (
                        ruleLabel(step.condition)
                      )}
                    </td>
                    {editable && (
                      <td>
                        <div className="workflow-row-actions">
                          <Button
                            aria-label={"Move activity " + (index + 1) + " up"}
                            disabled={!index}
                            onClick={() => move(index, index - 1)}
                          >
                            ↑
                          </Button>
                          <Button
                            aria-label={
                              "Move activity " + (index + 1) + " down"
                            }
                            disabled={index === definition.steps.length - 1}
                            onClick={() => move(index, index + 1)}
                          >
                            ↓
                          </Button>
                          <Button
                            aria-label={"Remove activity " + (index + 1)}
                            onClick={() =>
                              reduce({
                                ...definition,
                                steps: definition.steps.filter(
                                  (_, i) => i !== index,
                                ),
                              })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Add an activity to prepare this draft.</Empty>
      )}
      {editable && (
        <footer>
          {dirty && <span className="workflow-muted">Unsaved changes</span>}
          <Button onClick={() => setConfirm("discard")}>Discard draft</Button>
          <Button disabled={dirty} onClick={() => validate(false)}>
            Validate
          </Button>
          <Button disabled={!dirty} onClick={save}>
            Save draft
          </Button>
          <Button
            className="primary"
            disabled={dirty}
            onClick={() => validate(true)}
          >
            Publish version {payload.version}
          </Button>
        </footer>
      )}
      {validation && !confirm && (
        <p className="workflow-validation" role="status">
          Draft is valid. {validation.count} activities.{" "}
          {validation.countChanged &&
            "The activity count changed from the published version."}
        </p>
      )}
      {rule !== null && (
        <RuleBuilder
          rule={definition.steps[rule].condition}
          save={(condition) => {
            stepChange(rule, { condition });
            setRule(null);
          }}
          close={() => setRule(null)}
        />
      )}
      {confirm && (
        <Modal
          title={
            confirm === "publish"
              ? "Publish version " + payload.version
              : "Discard draft"
          }
          close={() => setConfirm("")}
        >
          <div className="workflow-dialog">
            {confirm === "publish" ? (
              <>
                <p>
                  Existing tickets keep their current workflow and checklist.
                  New shipments will use this version.
                </p>
                {validation?.countChanged && (
                  <p>The activity count changed to {validation.count}.</p>
                )}
                <WorkflowChanges changes={validation?.changes || []} />
              </>
            ) : (
              <p>Discard the draft and its edits?</p>
            )}
            <footer>
              <Button onClick={() => setConfirm("")}>Cancel</Button>
              <Button className="primary" onClick={submit}>
                {confirm === "publish" ? "Publish workflow" : "Discard draft"}
              </Button>
            </footer>
          </div>
        </Modal>
      )}
    </section>
  );
}

function History({ workflow, run, onView, onDraft, close }) {
  const [versions, setVersions] = useState([]),
    [earlier, setEarlier] = useState(""),
    [later, setLater] = useState(""),
    [comparison, setComparison] = useState(null);
  useEffect(() => {
    workflowRequest("history", { key: workflow.key })
      .then((rows) => {
        setVersions(rows);
        setEarlier(String(rows[1]?.version || ""));
        setLater(String(rows[0]?.version || ""));
      })
      .catch(() => setVersions([]));
  }, [workflow.key]);
  return (
    <Modal title={workflow.name + " history"} close={close}>
      <div className="workflow-dialog">
        {versions.map((row) => (
          <div key={row.version} className="pair">
            <div>
              <strong>Version {row.version}</strong> · {row.count} activities
              <br />
              <small>
                {row.published_by || "Initial catalogue"} ·{" "}
                {showDate(row.published_at)}
              </small>
            </div>
            <Badge value={row.status} />
            <Button onClick={() => onView(row)}>View</Button>
            {!workflow.draft && (
              <Button onClick={() => onDraft(row.version)}>
                Draft from v{row.version}
              </Button>
            )}
          </div>
        ))}
        {!versions.length && <Empty>No published versions yet.</Empty>}
        {versions.length > 1 && (
          <>
            <div className="actions workflow-metadata">
              <Field label="Earlier version">
                <Select
                  items={versions.map((v) => String(v.version))}
                  value={earlier}
                  onChange={(e) => setEarlier(e.target.value)}
                />
              </Field>
              <Field label="Later version">
                <Select
                  items={versions.map((v) => String(v.version))}
                  value={later}
                  onChange={(e) => setLater(e.target.value)}
                />
              </Field>
              <Button
                disabled={earlier === later}
                onClick={async () =>
                  setComparison(
                    await run(() =>
                      workflowRequest("compare", {
                        key: workflow.key,
                        from: Number(earlier),
                        to: Number(later),
                      }),
                    ),
                  )
                }
              >
                Compare versions
              </Button>
            </div>
            {comparison && <WorkflowChanges changes={comparison.changes} />}
          </>
        )}
      </div>
    </Modal>
  );
}

export function WorkflowAdmin({ refresh }) {
  const [items, setItems] = useState([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [view, setView] = useState(null),
    [importing, setImporting] = useState(false),
    [history, setHistory] = useState(null),
    [toggle, setToggle] = useState(null);
  useEffect(() => {
    api("/api/workflows")
      .then(setItems)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  async function run(fn) {
    if (busy) return null;
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function sync() {
    setItems(await api("/api/workflows"));
    await refresh();
  }
  async function open(key, action = "draft", version, status) {
    const result = await run(() =>
      workflowRequest(action, {
        key,
        ...(version
          ? action === "draft"
            ? { from: version }
            : { version }
          : {}),
      }),
    );
    if (result) {
      setHistory(null);
      setImporting(false);
      setView({ ...result, status });
    }
  }
  return (
    <div className="workflow-admin" aria-busy={busy}>
      <Heading
        title="Workflow configuration"
        subtitle="Manage shipment checklists, activity rules and published versions."
      >
        {!view && !importing && (
          <Button
            className="primary"
            icon="upload"
            onClick={() => {
              setError("");
              setImporting(true);
            }}
          >
            Import from Excel
          </Button>
        )}
      </Heading>
      {error && <p role="alert">{error}</p>}
      {importing ? (
        <WorkflowImport
          items={items}
          run={run}
          close={() => {
            setImporting(false);
            setError("");
          }}
          onComplete={async (key) => {
            await run(sync);
            await open(key);
          }}
        />
      ) : view ? (
        <Editor
          key={view.definition.key + view.version}
          initial={view}
          close={async () => {
            setView(null);
            await run(sync);
          }}
          run={run}
          afterChange={async () => {
            setView(null);
            await run(sync);
          }}
        />
      ) : (
        <section className="panel">
          <header>
            <h2>Workflow templates</h2>
          </header>
          {items.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Workflow</th>
                    <th>Department</th>
                    <th>Current version</th>
                    <th>Activities</th>
                    <th>Availability</th>
                    <th>Published</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((w) => (
                    <tr key={w.key}>
                      <td>
                        <strong>{w.name}</strong>
                        {w.draft && <small>Draft in progress</small>}
                      </td>
                      <td>{w.department}</td>
                      <td>{w.version ? "v" + w.version : "—"}</td>
                      <td>{w.count}</td>
                      <td>
                        {w.version ? (
                          <Button
                            aria-label={
                              (w.active ? "Deactivate " : "Activate ") + w.name
                            }
                            onClick={() => setToggle(w)}
                          >
                            {w.active ? "Active" : "Inactive"}
                          </Button>
                        ) : (
                          "Draft only"
                        )}
                      </td>
                      <td>
                        {showDate(w.published_at)}
                        {w.published_by && <small>{w.published_by}</small>}
                      </td>
                      <td>
                        <div className="workflow-row-actions">
                          {w.version && (
                            <Button
                              disabled={busy}
                              onClick={() => open(w.key, "view", w.version)}
                            >
                              View
                            </Button>
                          )}
                          <Button disabled={busy} onClick={() => open(w.key)}>
                            {w.draft ? "Open draft" : "Edit"}
                          </Button>
                          {w.version && (
                            <Button onClick={() => setHistory(w)}>
                              History
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>
              {loading
                ? "Loading workflow templates…"
                : "No workflow templates found."}
            </Empty>
          )}
        </section>
      )}
      {history && (
        <History
          workflow={history}
          run={run}
          close={() => setHistory(null)}
          onView={(row) => open(history.key, "view", row.version, row.status)}
          onDraft={(version) => open(history.key, "draft", version)}
        />
      )}
      {toggle && (
        <Modal
          title={(toggle.active ? "Deactivate " : "Activate ") + toggle.name}
          close={() => setToggle(null)}
        >
          <div className="workflow-dialog">
            <p>
              {toggle.active
                ? "This workflow will disappear from new shipment choices. Existing shipments keep their checklists."
                : "This workflow will be available for new shipments."}
            </p>
            <footer>
              <Button onClick={() => setToggle(null)}>Cancel</Button>
              <Button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  const result = await run(() =>
                    workflowRequest("active", {
                      key: toggle.key,
                      active: !toggle.active,
                    }),
                  );
                  if (result) {
                    setToggle(null);
                    await run(sync);
                  }
                }}
              >
                {toggle.active ? "Deactivate" : "Activate"}
              </Button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  );
}
