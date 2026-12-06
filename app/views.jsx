"use client";
import { useState, useEffect } from "react";
import Decimal from "decimal.js";
import {
  Icon,
  Button,
  Field,
  Select,
  Badge,
  Empty,
  Modal,
  showDate,
  day,
  api,
  post,
} from "./ui";
const depItems = [["", "All departments"], "Export", "Import"];
const statusItems = [
  ["", "All statuses"],
  "Pending",
  "In Progress",
  "Blocked",
  "Delayed",
  "Completed",
];
export function Heading({ title, subtitle, children }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
function New({ ws, create }) {
  return (
    ws.user.role !== "Management" && (
      <Button className="primary" icon="plus" onClick={create}>
        New shipment
      </Button>
    )
  );
}
export function Stats({ items }) {
  return (
    <div className="stats">
      {items.map(([label, value, icon, style]) => (
        <article key={label}>
          <div>
            <small>{label}</small>
            <span className={"tile " + (style || "")}>
              <Icon name={icon} />
            </span>
          </div>
          <strong>{value}</strong>
        </article>
      ))}
    </div>
  );
}
function Table({ tickets, ws, open, department }) {
  return tickets.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Shipment",
              "Party",
              department === "Export" ? "SO" : "PO",
              "Status",
              "Progress",
              "ETA",
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tickets.map((t) => (
            <tr key={t.id}>
              <td>
                <button className="link" onClick={() => open(t.id)}>
                  {t.number}
                </button>
                <small>
                  {ws.templates.find((x) => x.key === t.workflow)?.name}
                </small>
              </td>
              <td>{t.data.party}</td>
              <td>{t.data.order}</td>
              <td>
                <Badge value={t.status} />
              </td>
              <td>
                <div className="progress">
                  <i
                    className={t.progress === 100 ? "done" : ""}
                    style={{ width: t.progress + "%" }}
                  />
                </div>
                {t.progress}%
              </td>
              <td>{showDate(t.data.eta)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No shipments match this view.</Empty>
  );
}
export function Dashboard({ ws, open, create, go }) {
  const [department, setD] = useState(""),
    [workflow, setW] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [status, setS] = useState(""),
    [person, setP] = useState(""),
    [filter, setF] = useState(false);
  const tickets = ws.tickets.filter(
    (t) =>
      (!department || t.department === department) &&
      (!workflow || t.workflow === workflow) &&
      (!from || t.created.slice(0, 10) >= from) &&
      (!to || t.created.slice(0, 10) <= to) &&
      (!status || t.status === status) &&
      (!person || t.data.assignee === person),
  );
  const complete = tickets.filter((t) => t.status === "Completed").length,
    overdue = tickets.reduce((a, t) => a + t.overdue, 0);
  const buckets = Array.from({ length: 6 }, (_, i) => {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    const key = d.toISOString().slice(0, 7);
    return {
      label: d.toLocaleString("en", { month: "short", timeZone: "UTC" }),
      values: ["Export", "Import"].map(
        (dep) =>
          tickets.filter(
            (t) => t.department === dep && t.created.startsWith(key),
          ).length,
      ),
    };
  });
  const max = Math.max(1, ...buckets.flatMap((b) => b.values));
  const idSet = new Set(tickets.map((t) => t.id)),
    events = ws.activity.filter((a) => idSet.has(a.ticket));
  return (
    <>
      <Heading
        title="Operations overview"
        subtitle="Shipment activity across your workspace."
      >
        <Button icon="filter" onClick={() => setF(!filter)}>
          Filters
        </Button>
        <New ws={ws} create={create} />
      </Heading>
      {filter && (
        <div className="filters">
          <Select
            aria-label="Department"
            items={depItems}
            value={department}
            onChange={(e) => setD(e.target.value)}
          />
          <Select
            aria-label="Workflow"
            items={[
              ["", "All workflows"],
              ...ws.templates.map((w) => [w.key, w.name]),
            ]}
            value={workflow}
            onChange={(e) => setW(e.target.value)}
          />
          <Select
            aria-label="Status"
            items={statusItems}
            value={status}
            onChange={(e) => setS(e.target.value)}
          />
          <Select
            aria-label="Assignee"
            items={[
              ["", "All assignees"],
              ...ws.users.map((u) => [u.id, u.name]),
            ]}
            value={person}
            onChange={(e) => setP(e.target.value)}
          />
          <Field label="From">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </Field>
        </div>
      )}
      <Stats
        items={[
          ["Total shipments", tickets.length, "ship"],
          ["Open shipments", tickets.length - complete, "box", "blue"],
          ["Completed", complete, "tasks", "green"],
          ["Overdue activities", overdue, "clock", "red"],
        ]}
      />
      <div className="dashboard-grid">
        <section className="panel">
          <header>
            <h2>Shipment volume</h2>
            <div className="legend">
              <i />
              Export <i />
              Import
            </div>
          </header>
          <div className="chart">
            {buckets.map((b) => (
              <div key={b.label} className="group">
                <div>
                  {b.values.map((v, i) => (
                    <i
                      title={v + " shipments"}
                      key={i}
                      style={{ height: Math.max(2, (v / max) * 105) + "px" }}
                    >
                      <span>{v}</span>
                    </i>
                  ))}
                </div>
                <small>{b.label}</small>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <header>
            <h2>Workflow status</h2>
            <Icon name="tasks" />
          </header>
          <div className="breakdown">
            {statusItems.slice(1).map((s) => {
              const n = tickets.filter((t) => t.status === s).length;
              return (
                <div key={s}>
                  <span>{s}</span>
                  <div className="progress">
                    <i
                      className={s === "Completed" ? "done" : ""}
                      style={{
                        width:
                          (tickets.length ? (n / tickets.length) * 100 : 0) +
                          "%",
                      }}
                    />
                  </div>
                  <b>{n}</b>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      <section className="panel">
        <header>
          <h2>Recent shipments</h2>
          <Button className="link" onClick={() => go("All shipments")}>
            View all <Icon name="arrow" size={15} />
          </Button>
        </header>
        <Table tickets={tickets.slice(0, 5)} ws={ws} open={open} />
      </section>
      <div className="dashboard-grid">
        <section className="panel">
          <header>
            <h2>Needs attention</h2>
            <Icon name="flag" />
          </header>
          {tickets
            .filter(
              (t) => ["Delayed", "Blocked"].includes(t.status) || t.overdue,
            )
            .slice(0, 5)
            .map((t) => (
              <button
                className="alertrow"
                key={t.id}
                onClick={() => open(t.id)}
              >
                {t.number}
                <Badge value={t.status} />
              </button>
            ))}
          {!tickets.some(
            (t) => ["Delayed", "Blocked"].includes(t.status) || t.overdue,
          ) && <Empty>No delayed or blocked shipments.</Empty>}
        </section>
        <section className="panel">
          <header>
            <h2>Recent activity</h2>
            <Icon name="clock" />
          </header>
          {events.length ? (
            events.slice(0, 5).map((a) => (
              <button
                className="alertrow"
                key={a.id}
                onClick={() => open(a.ticket)}
              >
                <span>
                  {a.action}
                  <small>
                    {a.number} · {a.name}
                  </small>
                </span>
              </button>
            ))
          ) : (
            <Empty>No shipment activity yet.</Empty>
          )}
        </section>
      </div>
      <section className="panel">
        <header>
          <h2>Upcoming arrivals</h2>
        </header>
        <Table
          tickets={tickets
            .filter((t) => t.data.eta >= day() && t.status !== "Completed")
            .sort((a, b) => a.data.eta.localeCompare(b.data.eta))
            .slice(0, 5)}
          ws={ws}
          open={open}
        />
      </section>
    </>
  );
}
export function Tickets({ ws, page, open, create }) {
  const initial = page.endsWith("management") ? page.split(" ")[0] : "";
  const [q, setQ] = useState(""),
    [dept, setD] = useState(initial),
    [status, setS] = useState(""),
    [wf, setW] = useState(""),
    [priority, setP] = useState(""),
    [sort, setSort] = useState("Newest"),
    [pg, setPg] = useState(1),
    [from, setFrom] = useState("");
  const filtered = ws.tickets
    .filter(
      (t) =>
        (!dept || t.department === dept) &&
        (!status || t.status === status) &&
        (!wf || t.workflow === wf) &&
        (!priority || t.data.priority === priority) &&
        (!from || t.created.slice(0, 10) >= from) &&
        [t.number, t.data.party, t.data.order, t.data.reference]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Oldest"
        ? a.created.localeCompare(b.created)
        : sort === "ETA"
          ? (a.data.eta || "9999").localeCompare(b.data.eta || "9999")
          : b.created.localeCompare(a.created),
    );
  const [result, setResult] = useState({ tickets: [], total: 0 }),
    [listError, setListError] = useState("");
  const p = pg;
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api(
        "/api/tickets?" +
          new URLSearchParams({
            q,
            department: dept,
            status,
            workflow: wf,
            priority,
            from,
            sort,
            page: String(pg),
          }),
      )
        .then((v) => {
          if (active) {
            if (!v.tickets.length && pg > 1) setPg(1);
            setResult(v);
            setListError("");
          }
        })
        .catch((e) => {
          if (active) setListError(e.message);
        });
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, dept, status, wf, priority, from, sort, pg, ws]);
  return (
    <>
      <Heading
        title={page}
        subtitle="Track orders, shipment milestones and ownership."
      >
        <New ws={ws} create={create} />
      </Heading>
      {initial && (
        <Stats
          items={[
            ["Shipments", filtered.length, "ship"],
            [
              "In progress",
              filtered.filter((t) => t.status === "In Progress").length,
              "clock",
            ],
            [
              "Completed",
              filtered.filter((t) => t.status === "Completed").length,
              "tasks",
              "green",
            ],
          ]}
        />
      )}
      <section className="panel">
        <div className="filters">
          <input
            aria-label="Search shipments"
            placeholder="Search shipment, order or party"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPg(1);
            }}
          />
          {!initial && (
            <Select
              aria-label="Department"
              items={depItems}
              value={dept}
              onChange={(e) => setD(e.target.value)}
            />
          )}
          <Select
            aria-label="Status"
            items={statusItems}
            value={status}
            onChange={(e) => setS(e.target.value)}
          />
          <Select
            aria-label="Workflow"
            items={[
              ["", "All workflows"],
              ...ws.templates.map((w) => [w.key, w.name]),
            ]}
            value={wf}
            onChange={(e) => setW(e.target.value)}
          />
          <Select
            aria-label="Priority"
            items={[["", "All priorities"], "Low", "Medium", "High"]}
            value={priority}
            onChange={(e) => setP(e.target.value)}
          />
          <Field label="Created since">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </Field>
          <Select
            aria-label="Sort by"
            items={["Newest", "Oldest", "ETA"]}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          />
        </div>
        {listError && <p role="alert">{listError}</p>}
        <Table
          tickets={result.tickets}
          ws={ws}
          open={open}
          department={initial}
        />
        <footer>
          {result.total} shipments{" "}
          <Button disabled={p === 1} onClick={() => setPg(p - 1)}>
            Previous
          </Button>
          {p}
          <Button
            disabled={p * 20 >= result.total}
            onClick={() => setPg(p + 1)}
          >
            Next
          </Button>
        </footer>
      </section>
    </>
  );
}
export function MyTasks({ ws, open, change, busy }) {
  const [q, setQ] = useState(""),
    [priority, setP] = useState(""),
    [dep, setD] = useState(""),
    [status, setS] = useState(""),
    [edit, setEdit] = useState(null),
    [err, setErr] = useState("");
  const [group, setG] = useState("Overdue");
  const rows = ws.tickets.flatMap((t) =>
    t.data.tasks
      .filter((k) => k.assignee === ws.user.id && k.status !== "Not Applicable")
      .map((k) => ({ t, k })),
  );
  const matches = ({ k, t }) =>
    (!dep || dep === t.department) &&
    (!priority || priority === t.data.priority) &&
    (!status || status === k.status) &&
    (!q || t.number.toLowerCase().includes(q.toLowerCase())) &&
    (group === "Completed" || group === "Blocked"
      ? k.status === group
      : k.status !== "Completed" &&
        (group === "Due today"
          ? k.due === day()
          : group === "Overdue"
            ? k.due && k.due < day()
            : !k.due || k.due > day()));
  return (
    <>
      <Heading
        title="My tasks"
        subtitle="Activities assigned to you across shipments."
      />
      <div className="filters">
        <input
          placeholder="Search shipment number"
          aria-label="Shipment"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          aria-label="Department"
          items={depItems}
          value={dep}
          onChange={(e) => setD(e.target.value)}
        />
        <Select
          aria-label="Priority"
          items={[["", "All priorities"], "Low", "Medium", "High"]}
          value={priority}
          onChange={(e) => setP(e.target.value)}
        />
        <Select
          aria-label="Status"
          items={[
            ["", "All statuses"],
            "Not Started",
            "In Progress",
            "Completed",
            "Blocked",
          ]}
          value={status}
          onChange={(e) => setS(e.target.value)}
        />
      </div>
      <div className="tabs">
        {["Overdue", "Due today", "Upcoming", "Blocked", "Completed"].map(
          (g) => (
            <button
              className={g === group ? "selected" : ""}
              onClick={() => setG(g)}
              key={g}
            >
              {g}
            </button>
          ),
        )}
      </div>
      <section className="panel">
        {rows.filter(matches).map(({ t, k }) => (
          <button
            key={k.id}
            className="alertrow"
            onClick={() => {
              setErr("");
              setEdit({
                ticket: t,
                task: k,
                status: k.status,
                reason: k.reason || "",
              });
            }}
          >
            <span>
              {k.name}
              <small>
                {t.number} · {showDate(k.due)}
              </small>
            </span>
            <Badge value={k.status} />
          </button>
        ))}
        {!rows.some(matches) && <Empty>No activities in this group.</Empty>}
      </section>
      {edit && (
        <Modal title={edit.task.name} close={() => setEdit(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const k = edit.task;
              if (
                await change(
                  "task",
                  {
                    id: k.id,
                    status: edit.status,
                    reason: edit.reason,
                    due: k.due || "",
                    remarks: k.remarks || "",
                    assignee: k.assignee,
                  },
                  edit.ticket.id,
                  edit.ticket.revision,
                )
              )
                setEdit(null);
              else
                setErr(
                  "Update failed. Reopen the task to use its latest version.",
                );
            }}
          >
            {err && <p role="alert">{err}</p>}
            <Field label="Status">
              <Select
                value={edit.status}
                items={[
                  "Not Started",
                  "In Progress",
                  "Blocked",
                  "Completed",
                  "Not Applicable",
                ]}
                onChange={(e) => setEdit({ ...edit, status: e.target.value })}
              />
            </Field>
            <Field label="Reason">
              <input
                required={["Blocked", "Not Applicable"].includes(edit.status)}
                value={edit.reason}
                onChange={(e) => setEdit({ ...edit, reason: e.target.value })}
              />
            </Field>
            <footer>
              <Button onClick={() => open(edit.ticket.id)}>
                Open shipment
              </Button>
              <button disabled={busy} className="primary">
                Update task
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
export function Reports({ ws }) {
  const [dep, setD] = useState(""),
    [wf, setW] = useState(""),
    [employee, setEmployee] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const tickets = ws.tickets.filter(
    (t) =>
      (!dep || t.department === dep) &&
      (!wf || wf === t.workflow) &&
      (!employee || employee === t.data.assignee) &&
      (!from || t.created.slice(0, 10) >= from) &&
      (!to || t.created.slice(0, 10) <= to),
  );
  const params = new URLSearchParams({
    department: dep,
    workflow: wf,
    employee,
    from,
    to,
  });
  const costs = {};
  for (const t of tickets)
    for (const c of t.data.costs) {
      const k = c.currency + " · " + c.name;
      costs[k] = new Decimal(costs[k] || 0).plus(c.amount).toFixed(2);
    }
  return (
    <>
      <Heading
        title="Reports"
        subtitle="Shipment performance, employee workload and costs."
      />
      <div className="filters">
        <Select
          aria-label="Department"
          items={depItems}
          value={dep}
          onChange={(e) => setD(e.target.value)}
        />
        <Select
          aria-label="Workflow"
          items={[
            ["", "All workflows"],
            ...ws.templates.map((w) => [w.key, w.name]),
          ]}
          value={wf}
          onChange={(e) => setW(e.target.value)}
        />
        <Select
          aria-label="Shipment owner"
          items={[
            ["", "All shipment owners"],
            ...ws.users.map((u) => [u.id, u.name]),
          ]}
          value={employee}
          onChange={(e) => setEmployee(e.target.value)}
        />
        <Field label="From">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="To">
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
        {["Tickets", "Tasks", "Costs", "Overdue"].map((k) => (
          <a
            className="button"
            key={k}
            href={"/api/report?kind=" + k + "&" + params}
          >
            {k} ↓ XLSX
          </a>
        ))}
      </div>
      <Stats
        items={["Export", "Import"].map((k) => [
          k + " shipments",
          tickets.filter((t) => t.department === k).length,
          k.toLowerCase(),
        ])}
      />
      <div className="dashboard-grid">
        <section className="panel">
          <header>
            <h2>Costs by currency</h2>
          </header>
          {Object.entries(costs).map(([k, v]) => (
            <div className="pair" key={k}>
              {k}
              <strong>{v}</strong>
            </div>
          ))}
          {!Object.keys(costs).length && <Empty>No recorded costs.</Empty>}
        </section>
        <section className="panel">
          <header>
            <h2>Employee workload</h2>
          </header>
          {ws.users
            .filter((u) => u.active)
            .map((u) => (
              <div className="pair" key={u.id}>
                {u.name}
                <b>
                  {
                    tickets
                      .flatMap((t) => t.data.tasks)
                      .filter(
                        (k) =>
                          k.assignee === u.id &&
                          !["Completed", "Not Applicable"].includes(k.status),
                      ).length
                  }{" "}
                  open
                </b>
              </div>
            ))}
        </section>
      </div>
    </>
  );
}
export function Administration({ ws, page, change, busy }) {
  const users = page === "Team members",
    items = users ? ws.users : ws.charges;
  const [edit, setEdit] = useState(null),
    [failed, setFailed] = useState(""),
    [inviteLink, setInviteLink] = useState("");
  const field = (k, v) => setEdit({ ...edit, [k]: v });
  function start(x) {
    setFailed("");
    setInviteLink("");
    setEdit(
      users
        ? {
            ...(x.id ? { id: x.id } : {}),
            name: x.name || "",
            email: x.email || "",
            role: x.role || "Export",
            active: x.active ?? true,
            password: "",
          }
        : {
            ...(x.id ? { id: x.id } : {}),
            name: x.name || "",
            percent: x.percent || false,
            category: x.category || "Charge",
            active: x.active ?? true,
          },
    );
  }
  return (
    <>
      <Heading title={page}>
        <Button className="primary" icon="plus" onClick={() => start({})}>
          {users ? "Add member" : "Add charge type"}
        </Button>
      </Heading>
      <section className="panel">
        {items.map((x) => (
          <button className="alertrow" key={x.id} onClick={() => start(x)}>
            <span>
              {x.name}
              <small>
                {users
                  ? x.email
                  : x.percent
                    ? "Percentage of base"
                    : "Direct amount"}
              </small>
            </span>
            <Badge value={!x.active ? "Inactive" : x.role || x.category} />
          </button>
        ))}
      </section>
      {edit && (
        <Modal
          title={users ? "Team member" : "Charge type"}
          close={() => setEdit(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await change(users ? "user" : "charge", edit)) setEdit(null);
              else
                setFailed(
                  "Could not save. Check the account or charge details.",
                );
            }}
          >
            {failed && <p role="alert">{failed}</p>}
            <Field label="Name">
              <input
                required
                value={edit.name}
                onChange={(e) => field("name", e.target.value)}
              />
            </Field>
            {users ? (
              <>
                <Field label="Email">
                  <input
                    type="email"
                    required
                    value={edit.email}
                    onChange={(e) => field("email", e.target.value)}
                  />
                </Field>
                <Field label="Role">
                  <Select
                    items={["Admin", "Export", "Import", "Management"]}
                    value={edit.role}
                    onChange={(e) => field("role", e.target.value)}
                  />
                </Field>
                <Field
                  label={
                    edit.id ? "New password (optional)" : "Initial password"
                  }
                >
                  <input
                    type="password"
                    minLength="12"
                    required={!edit.id}
                    value={edit.password}
                    onChange={(e) => field("password", e.target.value)}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="Category">
                  <Select
                    items={["Invoice", "Charge"]}
                    value={edit.category}
                    onChange={(e) => field("category", e.target.value)}
                  />
                </Field>
                <label>
                  <input
                    type="checkbox"
                    checked={edit.percent}
                    onChange={(e) => field("percent", e.target.checked)}
                  />{" "}
                  Calculate as percentage of base
                </label>
              </>
            )}
            <label>
              <input
                type="checkbox"
                checked={edit.active}
                onChange={(e) => field("active", e.target.checked)}
              />{" "}
              Active
            </label>
            {users && edit.id && edit.active && (
              <>
                <Button
                  onClick={async () => {
                    try {
                      setInviteLink(
                        (
                          await post({
                            action: "invite",
                            payload: { id: edit.id },
                          })
                        ).url,
                      );
                    } catch (e) {
                      setFailed(e.message);
                    }
                  }}
                >
                  Create password setup link
                </Button>
                {inviteLink && (
                  <Field label="Private setup link · expires in 24 hours">
                    <input
                      readOnly
                      value={inviteLink}
                      onFocus={(e) => e.target.select()}
                    />
                  </Field>
                )}
              </>
            )}
            <button className="primary" disabled={busy}>
              Save changes
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
