"use client";
import { useEffect, useState } from "react";
import {
  Brand,
  Icon,
  Button,
  Field,
  Badge,
  Empty,
  api,
  post,
  Modal,
  showDate,
} from "./ui";
import { Dashboard, Tickets, MyTasks, Reports, Administration } from "./views";
import { Ticket, CreateShipment } from "./ticket";
import { WorkflowAdmin } from "./workflow-admin";
const nav = [
  ["Overview", "grid"],
  ["All shipments", "ship"],
  ["My tasks", "tasks"],
  ["Export management", "export"],
  ["Import management", "import"],
  ["Reports", "report"],
  ["Charge Core", "coin"],
  ["Workflow configuration", "tasks"],
  ["Team members", "team"],
];
export default function Home({ initialPage = "Overview" }) {
  const [ws, setWs] = useState(null),
    [loading, setLoading] = useState(true),
    [page, setPage] = useState(initialPage),
    [ticket, setTicket] = useState(null),
    [modal, setModal] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [collapsed, setCollapsed] = useState(false);
  const [setup, setSetup] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      "setup",
    );
    if (token) {
      setSetup(token);
      history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const refresh = async () => {
    const w = await api("/api/ops");
    setWs(w);
    return w;
  };
  useEffect(() => {
    refresh()
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
      })
      .finally(() => setLoading(false));
  }, []);
  async function run(fn) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e.message);
      if (e.status === 401) {
        setWs(null);
        setTicket(null);
        setModal("");
      }
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function open(id) {
    setTicket(await api("/api/ops?ticket=" + id));
    setPage("Shipment");
    setModal("");
  }
  function go(p) {
    setTicket(null);
    setPage(p);
    setModal("");
    setError("");
  }
  async function change(
    action,
    payload,
    id = ticket?.id,
    revision = ticket?.revision,
  ) {
    return run(async () => {
      const result = await post({ action, payload, ticket: id, revision });
      await refresh();
      if (action === "create") await open(result.id);
      else if (ticket) await open(ticket.id);
    });
  }
  const message = error && (
    <div role="alert" className="error">
      {error}
      <button aria-label="Dismiss error" onClick={() => setError("")}>
        ×
      </button>
    </div>
  );
  if (loading)
    return (
      <main className="loading">
        <Brand />
        <p>Opening workspace…</p>
      </main>
    );
  if (setup)
    return (
      <main className="login-form" style={{ minHeight: "100vh" }}>
        <div>
          <Brand />
          <h1>Set your password</h1>
          {message}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const password = new FormData(e.target).get("password");
              run(async () => {
                await post({
                  action: "redeem",
                  payload: { token: setup, password },
                });
                setSetup("");
                setWs(null);
              });
            }}
          >
            <Field label="New password (12 characters minimum)">
              <input
                name="password"
                type="password"
                minLength="12"
                maxLength="128"
                required
                autoComplete="new-password"
              />
            </Field>
            <button className="primary">Set password</button>
          </form>
        </div>
      </main>
    );
  if (!ws)
    return (
      <main className="login">
        <section className="login-art">
          <Brand />
          <div>
            <small>SHIPMENT OPERATIONS</small>
            <h1>
              Export & import
              <br />
              workspace.
            </h1>
          </div>
          <div className="containers" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </section>
        <section className="login-form">
          <div>
            <Brand />
            <h1>Sign in</h1>
            <p>Use your Rainbow Chemicals work account.</p>
            {message}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.target);
                run(async () => {
                  await post({
                    action: "login",
                    email: f.get("email"),
                    password: f.get("password"),
                  });
                  await refresh();
                  go("Overview");
                });
              }}
            >
              <Field label="Email address">
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                />
              </Field>
              <Field label="Password">
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </Field>
              <button disabled={busy} className="primary">
                Sign in <Icon name="arrow" />
              </button>
            </form>
          </div>
        </section>
      </main>
    );
  const role = ws.user.role,
    canWrite = role !== "Management";
  const common = {
    ws,
    open: (id) => run(() => open(id)),
    change,
    busy,
    create: () => setModal("create"),
    go,
  };
  return (
    <div className={"shell " + (collapsed ? "collapsed" : "")}>
      <aside>
        <Brand />
        <div className="nav-caption">WORKSPACE</div>
        <nav>
          {nav
            .filter(
              ([n]) =>
                !(
                  (n === "Export management" && role === "Import") ||
                  (n === "Import management" && role === "Export") ||
                  ([
                    "Team members",
                    "Charge Core",
                    "Workflow configuration",
                  ].includes(n) &&
                    role !== "Admin")
                ),
            )
            .map(([n, i]) => (
              <button
                key={n}
                title={n}
                onClick={() => go(n)}
                className={
                  page === n || (page === "Shipment" && n === "All shipments")
                    ? "active"
                    : ""
                }
              >
                <Icon name={i} />
                <span>{n}</span>
              </button>
            ))}
        </nav>
        <div className="profile">
          <b>{ws.user.name[0]}</b>
          <span>
            {ws.user.name}
            <small>{role}</small>
          </span>
          <button
            title="Sign out"
            aria-label="Sign out"
            onClick={() =>
              run(async () => {
                await post({ action: "logout" });
                setWs(null);
                setTicket(null);
              })
            }
          >
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="top">
          <button
            aria-label="Toggle sidebar"
            className="plain"
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name="menu" />
          </button>
          <span>
            Workspace <em>/</em> <strong>{page}</strong>
          </span>
          <button
            className="bell"
            aria-label="Notifications"
            onClick={() => setModal("alerts")}
          >
            <Icon name="bell" />
            {ws.alerts.some((x) => !x.seen) && <i />}
          </button>
        </header>
        <div className="content">
          {message}
          {page === "Overview" ? (
            <Dashboard {...common} />
          ) : page === "Shipment" && ticket ? (
            <Ticket
              key={ticket.id}
              {...common}
              t={ticket}
              reload={() =>
                run(async () => {
                  await open(ticket.id);
                  await refresh();
                })
              }
              setError={setError}
            />
          ) : page === "My tasks" ? (
            <MyTasks {...common} />
          ) : page === "Reports" ? (
            <Reports {...common} />
          ) : page === "Workflow configuration" && role === "Admin" ? (
            <WorkflowAdmin refresh={refresh} />
          ) : ["Team members", "Charge Core"].includes(page) ? (
            <Administration key={page} {...common} page={page} />
          ) : (
            <Tickets key={page} {...common} page={page} />
          )}
        </div>
      </main>
      {modal === "create" && canWrite && (
        <CreateShipment
          {...common}
          initialDept={page.split(" ")[0]}
          close={() => setModal("")}
          error={error}
        />
      )}
      {modal === "alerts" && (
        <Modal title="Notifications" close={() => setModal("")}>
          {ws.alerts.length ? (
            <>
              {ws.alerts.map((a) => (
                <button
                  className="alertrow"
                  key={a.id}
                  onClick={() => common.open(a.ticket)}
                >
                  {a.message} <Badge value={a.seen ? "Read" : "New"} />
                </button>
              ))}
              <Button onClick={() => change("readAlerts", {})}>
                Mark all read
              </Button>
            </>
          ) : (
            <Empty>No notifications yet.</Empty>
          )}
        </Modal>
      )}
    </div>
  );
}
