"use client";
import { useState, useEffect } from "react";
import Decimal from "decimal.js";
import { Heading, Stats } from "./views";
import {
  Badge,
  Button,
  Field,
  Select,
  Empty,
  Modal,
  showDate,
  api,
} from "./ui";
import { Checklist } from "./checklist";
import { ClientDocuments } from "./client-documents";
const choices = [
  "Not Started",
  "In Progress",
  "Blocked",
  "Completed",
  "Not Applicable",
];
const priorities = ["Low", "Medium", "High"];
const currencies = ["USD", "AED", "EUR", "INR", "GBP"];
const assignees = (ws, dep) =>
  ws.users
    .filter((u) => u.active && (u.role === dep || u.role === "Admin"))
    .map((u) => [u.id, u.name]);
export function CreateShipment(props) {
  const templates = props.ws.templates.filter(
    (workflow) => workflow.active !== false,
  );
  if (!templates.length)
    return (
      <Modal title="New shipment" close={props.close}>
        <Empty>No active workflows are available.</Empty>
      </Modal>
    );
  return <CreateShipmentForm {...props} ws={{ ...props.ws, templates }} />;
}
function CreateShipmentForm({ ws, initialDept, close, change, busy, error }) {
  const first =
    ws.templates.find((w) => w.department === initialDept) || ws.templates[0];
  const [step, setStep] = useState(0),
    [p, setP] = useState({
      workflow: first.key,
      party: "",
      order: "",
      reference: "",
      priority: "Medium",
      eta: "",
      assignee: assignees(ws, first.department)[0]?.[0] || "",
      answers: {
        payment: "Advance",
        fob: false,
        dm: false,
        direct: false,
        stock: true,
      },
      details: "",
    });
  const wf = ws.templates.find((w) => w.key === p.workflow),
    people = assignees(ws, wf.department);
  const update = (key, value) => setP({ ...p, [key]: value });
  const draftUrl = "/api/drafts?key=shipment";
  const [saved, setSaved] = useState(null),
    [draftError, setDraftError] = useState("");
  useEffect(() => {
    api(draftUrl)
      .then((r) => setSaved(r.content))
      .catch((e) => setDraftError(e.message));
  }, []);
  const saveDraft = (data) =>
    api(draftUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  return (
    <Modal title="New shipment" close={close}>
      <div className="steps">
        {["Workflow", "Order details", "Assignment"].map((s, i) => (
          <span key={s} className={step === i ? "current" : ""}>
            {i + 1}. {s}
          </span>
        ))}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (step < 2) setStep(step + 1);
          else if (await change("create", p))
            await saveDraft(null).catch(() => {});
        }}
      >
        {(error || draftError) && <p role="alert">{error || draftError}</p>}
        {step === 0 ? (
          <>
            <div className="workflow-options">
              {ws.templates.map((w) => (
                <button
                  type="button"
                  key={w.key}
                  className={p.workflow === w.key ? "chosen" : ""}
                  onClick={() =>
                    setP({
                      ...p,
                      workflow: w.key,
                      assignee: assignees(ws, w.department)[0]?.[0] || "",
                    })
                  }
                >
                  <strong>{w.name}</strong>
                  <small>
                    {w.department} · {w.count} activities
                  </small>
                </button>
              ))}
            </div>
            <Button
              onClick={() => {
                if (
                  saved &&
                  ws.templates.some(
                    (workflow) => workflow.key === saved.workflow,
                  )
                ) {
                  setP(saved);
                  setStep(1);
                }
              }}
              disabled={
                !saved ||
                !ws.templates.some(
                  (workflow) => workflow.key === saved.workflow,
                )
              }
            >
              Resume saved draft
            </Button>
          </>
        ) : step === 1 ? (
          <>
            <Field label={wf.department === "Export" ? "Customer" : "Supplier"}>
              <input
                required
                maxLength="200"
                value={p.party}
                onChange={(e) => update("party", e.target.value)}
              />
            </Field>
            <div className="two">
              <Field
                label={
                  wf.department === "Export"
                    ? "Sales order (SO)"
                    : "Purchase order (PO)"
                }
              >
                <input
                  required
                  value={p.order}
                  onChange={(e) => update("order", e.target.value)}
                />
              </Field>
              <Field label="Shipment reference">
                <input
                  value={p.reference}
                  onChange={(e) => update("reference", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Shipment details">
              <textarea
                placeholder="Carrier, ports, freight or warehouse details"
                value={p.details}
                onChange={(e) => update("details", e.target.value)}
              />
            </Field>
            {["FD", "NF"].includes(wf.key) && (
              <>
                <Field label="Payment method">
                  <Select
                    items={["Advance", "LC"]}
                    value={p.answers.payment}
                    onChange={(e) =>
                      update("answers", {
                        ...p.answers,
                        payment: e.target.value,
                      })
                    }
                  />
                </Field>
                {[
                  "fob",
                  ...(wf.key === "FD" ? ["dm"] : []),
                  "direct",
                  "stock",
                ].map((k, i) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={p.answers[k]}
                      onChange={(e) =>
                        update("answers", {
                          ...p.answers,
                          [k]: e.target.checked,
                        })
                      }
                    />{" "}
                    {
                      {
                        fob: "FOB shipment",
                        dm: "DM barcode required",
                        direct: "Direct shipment",
                        stock: "Stock shipment",
                      }[k]
                    }
                  </label>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <Field label="Assigned to">
              <Select
                required
                items={people}
                value={p.assignee}
                onChange={(e) => update("assignee", e.target.value)}
              />
            </Field>
            <Field label="Priority">
              <Select
                items={priorities}
                value={p.priority}
                onChange={(e) => update("priority", e.target.value)}
              />
            </Field>
            <Field label="Expected arrival">
              <input
                type="date"
                value={p.eta}
                onChange={(e) => update("eta", e.target.value)}
              />
            </Field>
            <p>
              {wf.name} will generate {wf.count} checklist activities.
            </p>
          </>
        )}
        <footer>
          <Button
            onClick={async () => {
              try {
                await saveDraft(p);
                close();
              } catch (e) {
                setDraftError(e.message);
              }
            }}
          >
            Save draft
          </Button>
          {step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}
          <button className="primary" disabled={busy}>
            {step < 2 ? "Continue" : "Create shipment"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function CostSheet({ t, ws, change, edit, busy }) {
  const active = ws.charges.filter((c) => c.active);
  const [p, setP] = useState({
    charge: active[0]?.id || "",
    currency: "USD",
    amount: "",
    rate: "",
    base: "",
  });
  const c = active.find((c) => c.id === p.charge),
    sum = {};
  for (const l of t.data.costs) {
    const r = (sum[l.currency] ??= {
      invoice: new Decimal(0),
      charges: new Decimal(0),
    });
    const k = l.category === "Invoice" ? "invoice" : "charges";
    r[k] = r[k].plus(l.amount);
  }
  function select(k, v) {
    const next = { ...p, [k]: v };
    if (active.find((c) => c.id === next.charge)?.percent)
      next.base = sum[next.currency]?.invoice.toFixed(2) || "0.00";
    setP(next);
  }
  return (
    <section className="panel">
      <header>
        <h2>Shipment costs</h2>
      </header>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {["Details", "Base amount", "%", "Amount", "Currency", ""].map(
                (k, i) => (
                  <th key={i}>{k}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {t.data.costs.map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td>{l.rate ? l.base : "—"}</td>
                <td>{l.rate || "—"}</td>
                <td>{l.amount}</td>
                <td>{l.currency}</td>
                <td>
                  {edit && (
                    <Button onClick={() => change("removeCost", { id: l.id })}>
                      Remove
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <form
          className="filters"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change("cost", p)) setP({ ...p, amount: "", rate: "" });
          }}
        >
          <Field label="Details">
            <Select
              items={active.map((c) => [c.id, c.name])}
              value={p.charge}
              onChange={(e) => select("charge", e.target.value)}
            />
          </Field>
          <Field label="Currency">
            <Select
              items={currencies}
              value={p.currency}
              onChange={(e) => select("currency", e.target.value)}
            />
          </Field>
          {(c?.percent ? ["base", "rate"] : ["amount"]).map((k) => (
            <Field
              key={k}
              label={
                { base: "Base amount", rate: "Percentage", amount: "Amount" }[k]
              }
            >
              <input
                type="number"
                step={k === "rate" ? ".0001" : ".01"}
                min="0"
                required
                value={p[k]}
                onChange={(e) => setP({ ...p, [k]: e.target.value })}
              />
            </Field>
          ))}
          <button className="primary" disabled={busy || !c}>
            Add line
          </button>
        </form>
      )}
      <header>
        <h2>Totals by currency</h2>
      </header>
      {Object.keys(sum).length ? (
        <table>
          <thead>
            <tr>
              {["Currency", "Invoice amount", "Charges", "Total"].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(sum).map(([k, r]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{r.invoice.toFixed(2)}</td>
                <td>{r.charges.toFixed(2)}</td>
                <td>{r.invoice.plus(r.charges).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty>No cost lines recorded.</Empty>
      )}
    </section>
  );
}
function Files({ t, edit, reload, setError, task = "" }) {
  const [category, setCat] = useState("Shipping documents"),
    [uploading, setU] = useState(false);
  async function upload(files) {
    setU(true);
    try {
      if (files.length > 20) throw Error("Choose at most 20 files.");
      for (const f of files) {
        await api(
          "/api/file?" +
            new URLSearchParams({ ticket: t.id, task, name: f.name, category }),
          { method: "POST", body: f },
        );
      }
      await reload();
    } catch (e) {
      setError(e.message);
      await reload();
    } finally {
      setU(false);
    }
  }
  const rows = t.files.filter((f) => !task || f.task === task);
  return (
    <section className="panel">
      <header>
        <h2>Attachments</h2>
      </header>
      {edit && (
        <div
          className="upload"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!uploading) upload([...e.dataTransfer.files]);
          }}
        >
          <Field label="File category">
            <Select
              items={[
                "Shipping documents",
                "Customer PO",
                "PFI",
                "Sales invoice",
                "Certificates",
                "Other",
              ]}
              value={category}
              onChange={(e) => setCat(e.target.value)}
            />
          </Field>
          <Field
            label={uploading ? "Uploading…" : "Drop files here or choose files"}
          >
            <input
              type="file"
              multiple
              disabled={uploading}
              accept=".pdf,.xlsx,.docx,.jpg,.jpeg,.png"
              onChange={(e) => upload([...e.target.files])}
            />
          </Field>
          <small>PDF, Excel, Word, JPG or PNG · 15 MB each</small>
        </div>
      )}
      {[...new Set(rows.map((f) => f.category))].map((c) => (
        <div key={c}>
          <h3>{c}</h3>
          {rows
            .filter((f) => f.category === c)
            .map((f) => (
              <div className="pair" key={f.id}>
                <a
                  href={"/api/file?ticket=" + t.id + "&id=" + f.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  {f.name}
                </a>
                <a
                  href={
                    "/api/file?ticket=" + t.id + "&id=" + f.id + "&download=1"
                  }
                >
                  Download
                </a>
              </div>
            ))}
        </div>
      ))}
      {!rows.length && <Empty>No attachments yet.</Empty>}
    </section>
  );
}
export function Ticket({ t, ws, change, busy, go, reload, setError }) {
  const [tab, setTab] = useState("Overview"),
    [modal, setM] = useState(""),
    [p, setP] = useState({}),
    [msg, setMsg] = useState(""),
    [err, setErr] = useState("");
  const d = t.data,
    edit = ws.user.role !== "Management",
    wf = ws.templates.find((w) => w.key === t.workflow),
    people = assignees(ws, t.department);
  const field = (k, v) => setP({ ...p, [k]: v });
  const dialog = (m, p) => {
    setErr("");
    setM(m);
    setP(p);
  };
  const taskDialog = (task, status = task.status) =>
    dialog("task", {
      id: task.id,
      status,
      reason: task.reason || "",
      assignee: task.assignee,
      due: task.due || "",
      remarks: task.remarks || "",
    });
  const current = d.tasks.find((k) => k.id === p.id);
  const fileProps = { t, edit, reload, setError };
  return (
    <>
      <Button className="link" onClick={() => go("All shipments")}>
        ← All shipments
      </Button>
      <Heading
        title={t.number}
        subtitle={
          d.party +
          " · " +
          wf?.name +
          " · " +
          (t.department === "Export" ? "SO " : "PO ") +
          d.order
        }
      >
        <Badge value={t.status} />
        {edit && (
          <Button
            onClick={() =>
              dialog("header", { eta: d.eta, priority: d.priority })
            }
          >
            Edit shipment
          </Button>
        )}
      </Heading>
      <Stats
        items={[
          ["Checklist activities", d.tasks.length, "tasks"],
          ["Completed", t.done, "tasks", "green"],
          ["Overdue", t.overdue, "clock", "red"],
          [
            "Overall progress",
            t.progress + "%",
            "report",
            t.progress === 100 ? "green" : "blue",
          ],
        ]}
      />
      <div className="tabs">
        {[
          "Overview",
          "Details",
          "Costs",
          "Documents",
          "Client Documents",
          "Comments & History",
        ].map((s) => (
          <button
            className={tab === s ? "selected" : ""}
            key={s}
            onClick={() => setTab(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <section className="panel">
          <header>
            <h2>Shipment details</h2>
          </header>
          <div className="facts">
            {Object.entries({
              Department: t.department,
              Workflow: wf?.name,
              "Template version": t.version,
              Priority: d.priority,
              Assignee: ws.users.find((u) => u.id === d.assignee)?.name,
              Created: showDate(t.created),
              ETA: showDate(d.eta),
              Reference: d.reference,
              Notes: d.details,
              ...Object.fromEntries(
                choices.map((s) => [
                  s,
                  d.tasks.filter((k) => k.status === s).length,
                ]),
              ),
            }).map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <strong>{v || v === 0 ? String(v) : "—"}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      {tab === "Details" && (
        <Checklist
          ticket={t}
          people={edit ? people : ws.users.map(({ id, name }) => [id, name])}
          statuses={choices}
          editable={edit}
          busy={busy}
          onAdd={() =>
            dialog("manual", { name: "", assignee: d.assignee, due: "" })
          }
          onOpenTask={taskDialog}
          onStatus={taskDialog}
          onAssign={(task, assignee) =>
            change("task", {
              id: task.id,
              status: task.status,
              reason: task.reason || "",
              due: task.due || "",
              remarks: task.remarks || "",
              assignee,
            })
          }
          onFiles={(task, upload) => dialog("files", { id: task.id, upload })}
        />
      )}
      {tab === "Costs" && <CostSheet {...{ t, ws, change, edit, busy }} />}
      {tab === "Documents" && <Files {...fileProps} />}
      {tab === "Client Documents" && (
        <ClientDocuments {...{ t, ws, change, edit, busy }} />
      )}
      {tab === "Comments & History" && (
        <section className="panel">
          <header>
            <h2>Shipment history</h2>
          </header>
          {edit && (
            <form
              className="filters"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await change("comment", { text: msg })) setMsg("");
              }}
            >
              <input
                aria-label="Comment"
                placeholder="Add a shipment comment"
                required
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
              />
              <button disabled={busy}>Add comment</button>
            </form>
          )}
          {t.history.map((a) => (
            <div className="history" key={a.id}>
              <strong>{a.action}</strong>
              <small>
                {a.name} · {showDate(a.created)}
              </small>
              <p>
                {a.detail.text ||
                  a.detail.activity ||
                  a.detail.name ||
                  a.detail.kind ||
                  ""}{" "}
                {a.detail.after?.status} {a.detail.reason}
              </p>
            </div>
          ))}
        </section>
      )}
      {modal && (
        <Modal
          title={
            {
              manual: "Add checklist item",
              task: current?.name || "Activity",
              header: "Edit shipment",
              files: p.upload ? "Upload activity files" : "Activity files",
            }[modal]
          }
          close={() => setM("")}
        >
          {modal === "files" ? (
            <Files {...fileProps} edit={edit && p.upload} task={p.id} />
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await change(modal, p)) setM("");
                else
                  setErr(
                    "Could not save. Check the values and refresh if the shipment changed.",
                  );
              }}
            >
              {err && <p role="alert">{err}</p>}
              {modal === "header" ? (
                <>
                  <Field label="Priority">
                    <Select
                      items={priorities}
                      value={p.priority}
                      onChange={(e) => field("priority", e.target.value)}
                    />
                  </Field>
                  <Field label="ETA">
                    <input
                      type="date"
                      value={p.eta}
                      onChange={(e) => field("eta", e.target.value)}
                    />
                  </Field>
                </>
              ) : (
                <>
                  <fieldset disabled={!edit}>
                    {modal === "manual" ? (
                      <Field label="Activity name">
                        <input
                          required
                          value={p.name}
                          onChange={(e) => field("name", e.target.value)}
                        />
                      </Field>
                    ) : (
                      <>
                        <Field label="Status">
                          <Select
                            items={choices}
                            value={p.status}
                            onChange={(e) => field("status", e.target.value)}
                          />
                        </Field>
                        <Field label="Reason">
                          <input
                            required={["Blocked", "Not Applicable"].includes(
                              p.status,
                            )}
                            value={p.reason}
                            onChange={(e) => field("reason", e.target.value)}
                          />
                        </Field>
                        <Field label="Remarks">
                          <textarea
                            value={p.remarks}
                            onChange={(e) => field("remarks", e.target.value)}
                          />
                        </Field>
                      </>
                    )}
                    <Field label="Assignee">
                      <Select
                        items={people}
                        value={p.assignee}
                        onChange={(e) => field("assignee", e.target.value)}
                      />
                    </Field>
                    <Field label="Due date">
                      <input
                        type="date"
                        value={p.due}
                        onChange={(e) => field("due", e.target.value)}
                      />
                    </Field>
                  </fieldset>
                </>
              )}
              {edit && (
                <footer>
                  {current?.manual &&
                    current.status === "Not Started" &&
                    (ws.user.role === "Admin" ||
                      current.creator === ws.user.id) && (
                      <Button
                        onClick={async () => {
                          if (await change("removeTask", { id: current.id }))
                            setM("");
                        }}
                      >
                        Remove item
                      </Button>
                    )}
                  <button disabled={busy} className="primary">
                    Save changes
                  </button>
                </footer>
              )}
            </form>
          )}
          {modal === "task" && current && (
            <>
              <small>
                Original activity · {current.original || current.name}
              </small>
              {current.completed && (
                <p>Completed {showDate(current.completed)}</p>
              )}
              {t.history
                .filter(
                  (a) =>
                    a.detail.after?.id === current.id ||
                    a.detail.task === current.id,
                )
                .map((a) => (
                  <p key={a.id}>
                    {a.name} · {a.detail.text || a.action} ·{" "}
                    {showDate(a.created)}
                  </p>
                ))}
              {edit && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    if (
                      await change("comment", {
                        task: current.id,
                        text: new FormData(form).get("text"),
                      })
                    )
                      form.reset();
                  }}
                >
                  <Field label="Activity comment">
                    <input name="text" required />
                  </Field>
                  <button>Add comment</button>
                </form>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  );
}
