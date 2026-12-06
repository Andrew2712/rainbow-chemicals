"use client";
import { useState } from "react";
import { Button, Empty, Field, Select, api } from "./ui";
import { workflowRequest, WorkflowChanges } from "./workflow-ui";

const steps = ["Upload", "Preview", "Map", "Review", "Done"];
const defaultMapping = {
  kind: "skip",
  key: "",
  name: "",
  department: "Export",
  overrides: {},
};
const reasons = {
  BLANK: "Blank",
  AUTO_NAMED: "Generated column label",
  MERGED: "Merged into top-left cell",
};

export function WorkflowImport({ items, run, close, onComplete }) {
  const [phase, setPhase] = useState(0),
    [file, setFile] = useState(null),
    [session, setSession] = useState(null),
    [index, setIndex] = useState(0),
    [sheet, setSheet] = useState(null),
    [spec, setSpec] = useState(null);
  const [maps, setMaps] = useState({}),
    [review, setReview] = useState(null),
    [showIgnored, setIgnored] = useState(false),
    [ignoredPage, setIgnoredPage] = useState(0),
    [dragging, setDragging] = useState(false);
  const mapping = maps[index] || defaultMapping,
    ignored = sheet?.columns.filter((col) => col.ignored) || [];
  function accept(next) {
    if (next) {
      setFile(next);
      setDragging(false);
    }
  }
  function setMapping(update) {
    setMaps({ ...maps, [index]: { ...mapping, ...update } });
  }
  function override(cell, change) {
    setMapping({
      overrides: {
        ...mapping.overrides,
        [cell]: { ...mapping.overrides[cell], ...change },
      },
    });
  }
  function show(result, sheetIndex) {
    if (!result) return;
    setSession((old) => ({ ...old, sheets: result.sheets }));
    setIndex(sheetIndex);
    setSheet(result.sheet);
    setSpec({
      layout: result.sheet.layout,
      row: result.sheet.row,
      column: result.sheet.column,
    });
    setIgnored(false);
    setIgnoredPage(0);
  }
  async function load(sheetIndex, id = session.id) {
    const result = await run(() =>
      workflowRequest("preview", { id, sheet: sheetIndex }),
    );
    show(result, sheetIndex);
    return result;
  }
  async function upload(event) {
    event.preventDefault();
    if (!file) return;
    const result = await run(() =>
      api("/api/workflows?" + new URLSearchParams({ file: file.name }), {
        method: "POST",
        body: file,
      }),
    );
    if (result) {
      setSession(result);
      if (await load(0, result.id)) setPhase(1);
    }
  }
  async function applyLayout() {
    const result = await run(() =>
      workflowRequest("layout", { id: session.id, sheet: index, layout: spec }),
    );
    if (result) {
      show(result, index);
      setMaps({ ...maps, [index]: { ...mapping, overrides: {} } });
    }
  }
  async function validate() {
    const mappings = Object.entries(maps)
      .filter(([, v]) => v.kind !== "skip")
      .map(([index, value]) => ({
        sheet: Number(index),
        target:
          value.kind === "existing"
            ? { kind: value.kind, key: value.key }
            : {
                kind: value.kind,
                key: value.key,
                name: value.name,
                department: value.department,
              },
        overrides: Object.entries(value.overrides).map(([cell, v]) => ({
          cell,
          ...v,
        })),
      }));
    const result = await run(() =>
      workflowRequest("review", { id: session.id, mappings }),
    );
    if (result) {
      setReview(result);
      setPhase(3);
    }
  }
  async function commit() {
    const result = await run(() =>
      workflowRequest("commit", { id: session.id, review: review.review }),
    );
    if (result) {
      setReview(result);
      setPhase(4);
    }
  }
  async function cancel() {
    if (!session || phase === 4) {
      close();
      return;
    }
    if (await run(() => workflowRequest("discardImport", { id: session.id })))
      close();
  }
  return (
    <section className="panel workflow-import">
      <header>
        <h2>Import workflow from Excel</h2>
        <Button onClick={cancel}>
          {phase === 4 ? "Back to workflows" : "Cancel import"}
        </Button>
      </header>
      <ol className="steps workflow-import-steps">
        {steps.map((step, i) => (
          <li
            key={step}
            className={phase === i ? "current" : ""}
            aria-current={phase === i ? "step" : undefined}
          >
            {step}
          </li>
        ))}
      </ol>
      {phase === 0 && (
        <form className="workflow-dialog" onSubmit={upload}>
          <div
            className={"upload workflow-upload " + (dragging ? "dragging" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              accept(e.dataTransfer.files[0]);
            }}
          >
            <Field label="Drop an Excel workbook here or choose a file">
              <input
                type="file"
                accept=".xlsx"
                onChange={(e) => accept(e.target.files[0])}
              />
            </Field>
            <small>.xlsx only · 10 MB maximum · up to 20 worksheets</small>
            {file && <strong>{file.name}</strong>}
          </div>
          <footer>
            <button className="primary" disabled={!file}>
              Preview workbook
            </button>
          </footer>
        </form>
      )}
      {(phase === 1 || phase === 2) && sheet && (
        <>
          <div className="tabs workflow-sheet-tabs">
            {session.sheets.map((item) => (
              <Button
                key={item.index}
                onClick={() => load(item.index)}
                className={index === item.index ? "selected" : ""}
              >
                {item.name.trim()} · {item.count}
                {phase === 2 &&
                maps[item.index]?.kind &&
                maps[item.index].kind !== "skip"
                  ? " · Mapped"
                  : ""}
              </Button>
            ))}
          </div>
          {phase === 1 ? (
            <div className="workflow-dialog">
              <div className="actions workflow-layout">
                <Field label="Activity layout">
                  <Select
                    items={[
                      ["across", "Across columns"],
                      ["down", "Down rows"],
                    ]}
                    value={spec.layout}
                    onChange={(e) =>
                      setSpec({ ...spec, layout: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label={
                    spec.layout === "across"
                      ? "Header row"
                      : "First activity row"
                  }
                >
                  <input
                    type="number"
                    min="1"
                    value={spec.row || ""}
                    onChange={(e) =>
                      setSpec({ ...spec, row: e.target.valueAsNumber })
                    }
                  />
                </Field>
                {spec.layout === "down" && (
                  <Field label="Activity column number">
                    <input
                      type="number"
                      min="1"
                      value={spec.column || ""}
                      onChange={(e) =>
                        setSpec({ ...spec, column: e.target.valueAsNumber })
                      }
                    />
                  </Field>
                )}
                <Button
                  disabled={!spec.row || !spec.column}
                  onClick={applyLayout}
                >
                  Apply layout
                </Button>
              </div>
              <div className="workflow-import-summary">
                <strong>{sheet.steps.length} activities</strong>
                <Button onClick={() => setIgnored(!showIgnored)}>
                  {showIgnored ? "Hide" : "Show"} ignored cells (
                  {ignored.reduce((sum, col) => sum + (col.count || 1), 0)})
                </Button>
              </div>
              {sheet.warnings.length > 0 && (
                <details open>
                  <summary>{sheet.warnings.length} workbook warnings</summary>
                  <ul>
                    {sheet.warnings.map((warning, i) => (
                      <li key={i}>
                        {warning.cell && warning.cell + " · "}
                        {warning.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {showIgnored && (
                <section aria-label="Ignored worksheet cells">
                  {ignored.length ? (
                    <>
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Cell</th>
                              <th>Label</th>
                              <th>Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ignored
                              .slice(ignoredPage * 50, ignoredPage * 50 + 50)
                              .map((col) => (
                                <tr key={col.cell}>
                                  <td>
                                    {col.cell}
                                    {col.endCell && "–" + col.endCell}
                                  </td>
                                  <td>{col.label || "—"}</td>
                                  <td>{reasons[col.reason]}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                      {ignored.length > 50 && (
                        <footer>
                          <Button
                            disabled={!ignoredPage}
                            onClick={() => setIgnoredPage(ignoredPage - 1)}
                          >
                            Previous
                          </Button>
                          <span>
                            Page {ignoredPage + 1} of{" "}
                            {Math.ceil(ignored.length / 50)}
                          </span>
                          <Button
                            disabled={(ignoredPage + 1) * 50 >= ignored.length}
                            onClick={() => setIgnoredPage(ignoredPage + 1)}
                          >
                            Next
                          </Button>
                        </footer>
                      )}
                    </>
                  ) : (
                    <Empty>No ignored cells in this worksheet.</Empty>
                  )}
                </section>
              )}
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th>Source cell</th>
                      <th>Original label</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.steps.map((step) => (
                      <tr key={step.sourceCell}>
                        <td>{step.position}</td>
                        <td>{step.sourceCell}</td>
                        <td>{step.originalLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer>
                <Button className="primary" onClick={() => setPhase(2)}>
                  Map worksheets
                </Button>
              </footer>
            </div>
          ) : (
            <div className="workflow-dialog">
              <div className="actions workflow-layout">
                <Field label="Import this worksheet">
                  <Select
                    items={[
                      ["skip", "Skip worksheet"],
                      ["existing", "Use existing workflow"],
                      ["new", "Create a new workflow"],
                    ]}
                    value={mapping.kind}
                    onChange={(e) =>
                      setMapping({ kind: e.target.value, key: "" })
                    }
                  />
                </Field>
                {mapping.kind === "existing" && (
                  <Field label="Target workflow">
                    <Select
                      items={[
                        ["", "Choose workflow"],
                        ...items
                          .filter((w) => w.version)
                          .map((w) => [w.key, w.name + " · " + w.department]),
                      ]}
                      value={mapping.key}
                      onChange={(e) => setMapping({ key: e.target.value })}
                    />
                  </Field>
                )}
                {mapping.kind === "new" && (
                  <>
                    <Field label="Workflow key">
                      <input
                        maxLength={32}
                        placeholder="IMPORT_CUSTOM"
                        value={mapping.key}
                        onChange={(e) =>
                          setMapping({ key: e.target.value.toUpperCase() })
                        }
                      />
                    </Field>
                    <Field label="Workflow name">
                      <input
                        maxLength={200}
                        value={mapping.name}
                        onChange={(e) => setMapping({ name: e.target.value })}
                      />
                    </Field>
                    <Field label="Department">
                      <Select
                        items={["Export", "Import"]}
                        value={mapping.department}
                        onChange={(e) =>
                          setMapping({ department: e.target.value })
                        }
                      />
                    </Field>
                  </>
                )}
              </div>
              {mapping.kind !== "skip" && (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Cell</th>
                        <th>Original label</th>
                        <th>Display name override</th>
                        <th>Stage override</th>
                        <th>Ignore</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.steps.map((step) => {
                        const value = mapping.overrides[step.sourceCell] || {};
                        return (
                          <tr key={step.sourceCell}>
                            <td>{step.sourceCell}</td>
                            <td>{step.originalLabel}</td>
                            <td>
                              <input
                                aria-label={
                                  "Display name at " + step.sourceCell
                                }
                                maxLength={2000}
                                placeholder={step.originalLabel}
                                value={value.name || ""}
                                disabled={value.ignore}
                                onChange={(e) =>
                                  override(step.sourceCell, {
                                    name: e.target.value || undefined,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                aria-label={"Stage at " + step.sourceCell}
                                maxLength={200}
                                placeholder="Use existing stage"
                                value={value.stage || ""}
                                disabled={value.ignore}
                                onChange={(e) =>
                                  override(step.sourceCell, {
                                    stage: e.target.value || undefined,
                                  })
                                }
                              />
                            </td>
                            <td>
                              <input
                                aria-label={"Ignore " + step.sourceCell}
                                type="checkbox"
                                checked={value.ignore || false}
                                onChange={(e) =>
                                  override(step.sourceCell, {
                                    ignore: e.target.checked,
                                  })
                                }
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <footer>
                <Button onClick={() => setPhase(1)}>Back to preview</Button>
                <Button
                  className="primary"
                  disabled={!Object.values(maps).some((m) => m.kind !== "skip")}
                  onClick={validate}
                >
                  Review mapping
                </Button>
              </footer>
            </div>
          )}
        </>
      )}
      {phase === 3 && review && (
        <div className="workflow-dialog">
          {review.summary.map((item) => (
            <section key={item.key}>
              <h3>
                {item.name} · Draft v{item.version} · {item.count} activities
              </h3>
              <WorkflowChanges changes={item.changes} />
            </section>
          ))}
          <footer>
            <Button onClick={() => setPhase(2)}>Back to mapping</Button>
            <Button className="primary" onClick={commit}>
              Create draft{review.summary.length === 1 ? "" : "s"}
            </Button>
          </footer>
        </div>
      )}
      {phase === 4 && (
        <div className="workflow-dialog">
          <h3>Drafts created</h3>
          <p>Open a draft to edit and publish it after review.</p>
          {review.summary.map((item) => (
            <div className="pair" key={item.key}>
              <span>
                {item.name} · Draft v{item.version}
              </span>
              <Button onClick={() => onComplete(item.key)}>
                Open {item.name} draft
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
