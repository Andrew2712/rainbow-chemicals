"use client";
import { useState } from "react";
import Decimal from "decimal.js";
import { Button, Field, Select, Modal, Empty, Badge, api } from "./ui";
const kinds = {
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
const blank = (t) => ({
  recipient: t.data.party,
  terms: "",
  currency: "USD",
  items: [],
  charges: "0",
  discount: "0",
});
function Draft({ t, doc, close, change, busy }) {
  const [kind, setKind] = useState(doc?.kind || kinds[t.department][0]),
    [f, setF] = useState(() => {
      const d = blank(t);
      if (doc)
        for (const k of Object.keys(d))
          d[k] =
            k === "items"
              ? doc.content.items.map(({ description, price, quantity }) => ({
                  description,
                  price,
                  quantity,
                }))
              : doc.content[k];
      return d;
    }),
    [err, setE] = useState("");
  const set = (k, v) => setF({ ...f, [k]: v });
  const lines = kind.includes("Invoice") || kind === "Packing List";
  let total = "—";
  try {
    total = f.items
      .reduce(
        (s, i) =>
          s.plus(
            new Decimal(i.quantity || 0)
              .times(i.price || 0)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
          ),
        new Decimal(f.charges || 0).minus(f.discount || 0),
      )
      .toFixed(2);
  } catch {}
  return (
    <Modal
      title={doc ? "New document version" : "Create client document"}
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await change(
              doc ? "doc.revise" : "doc.create",
              doc
                ? {
                    id: doc.id,
                    version: doc.version,
                    status: doc.status,
                    fields: f,
                  }
                : { kind, fields: f },
            )
          )
            close();
          else setE("Check document amounts and required fields.");
        }}
      >
        {err && <p role="alert">{err}</p>}
        <Field label="Document type">
          <Select
            disabled={!!doc}
            items={kinds[t.department]}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          />
        </Field>
        <Field label="Recipient">
          <input
            value={f.recipient}
            onChange={(e) => set("recipient", e.target.value)}
          />
        </Field>
        {lines && (
          <>
            <Field label="Currency">
              <Select
                items={["USD", "AED", "EUR", "INR", "GBP"]}
                value={f.currency}
                onChange={(e) => set("currency", e.target.value)}
              />
            </Field>
            {f.items.map((item, i) => (
              <div className="lineitems" key={i}>
                {["description", "quantity", "price"].map((k) => (
                  <Field key={k} label={k}>
                    <input
                      required
                      type={k === "description" ? "text" : "number"}
                      step={k === "quantity" ? ".0001" : ".01"}
                      min="0"
                      value={item[k]}
                      onChange={(e) =>
                        set(
                          "items",
                          f.items.map((v, j) =>
                            j === i ? { ...v, [k]: e.target.value } : v,
                          ),
                        )
                      }
                    />
                  </Field>
                ))}
                <Button
                  onClick={() =>
                    set(
                      "items",
                      f.items.filter((_, j) => i !== j),
                    )
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              onClick={() =>
                set("items", [
                  ...f.items,
                  { description: "", quantity: "1", price: "0" },
                ])
              }
            >
              Add line item
            </Button>
            {kind !== "Packing List" && (
              <div className="two">
                {["charges", "discount"].map((k) => (
                  <Field key={k} label={k}>
                    <input
                      type="number"
                      min="0"
                      step=".01"
                      required
                      value={f[k]}
                      onChange={(e) => set(k, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            )}
          </>
        )}
        <Field label="Terms and remarks">
          <textarea
            value={f.terms}
            onChange={(e) => set("terms", e.target.value)}
          />
        </Field>
        <section className="paper">
          <small>RAINBOW CHEMICALS</small>
          <h2>{kind}</h2>
          <p>
            {t.number} · {f.recipient || "Information required"}
          </p>
          <p>
            Order {t.data.order} · ETA {t.data.eta || "Information required"}
          </p>
          {kind.includes("Progress") && (
            <p>
              {t.progress}% complete · {t.data.tasks.length} activities
            </p>
          )}
          {lines && (
            <>
              {f.items.map((l, i) => (
                <p key={i}>
                  {l.description || "Information required"} · Qty {l.quantity}
                </p>
              ))}
              {kind !== "Packing List" && (
                <strong>
                  {f.currency} {total}
                </strong>
              )}
            </>
          )}
          <p>{f.terms}</p>
        </section>
        <button className="primary" disabled={busy}>
          Save draft
        </button>
      </form>
    </Modal>
  );
}
export function ClientDocuments({ t, ws, change, edit, busy }) {
  const [mode, setM] = useState(""),
    [doc, setD] = useState(null),
    [error, setE] = useState(""),
    [mail, setMail] = useState({}),
    [reason, setR] = useState("");
  const draftKey = (d) =>
    "/api/drafts?key=mail-" + d.id + "-" + d.version + "&ticket=" + t.id;
  const saveMail = (data) =>
    api(draftKey(doc), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const open = async (m, d) => {
    setE("");
    setR("");
    setD(d);
    setM(m);
    if (m === "send")
      setMail(
        (
          await api(draftKey(d)).catch((e) => {
            setE(e.message);
            return { content: null };
          })
        ).content || {
          to: "",
          cc: "",
          subject: d.kind + " · " + t.number,
          body: "Please find the shipment document attached.",
          confirmed: false,
        },
      );
  };
  const action = (a, d, p = {}) =>
    change("doc." + a, {
      id: d.id,
      version: d.version,
      status: d.status,
      ...p,
    });
  return (
    <section className="panel">
      <header>
        <h2>Client documents</h2>
        {edit && (
          <Button className="primary" onClick={() => open("draft", null)}>
            Create document
          </Button>
        )}
      </header>
      {!t.documents.length && <Empty>No client documents yet.</Empty>}
      {t.documents.map((d) => (
        <article className="document" key={d.id}>
          <div>
            <h3>{d.kind}</h3>
            <Badge value={d.status} /> <small>Version {d.version}</small>
          </div>
          <div className="actions">
            <a
              className="button"
              target="_blank"
              rel="noreferrer"
              href={
                "/api/report?ticket=" +
                t.id +
                "&document=" +
                d.id +
                "&version=" +
                d.version
              }
            >
              View PDF
            </a>
            <Button onClick={() => open("versions", d)}>Versions</Button>
            {edit && <Button onClick={() => open("draft", d)}>Revise</Button>}
            {edit && ["Draft", "Rejected"].includes(d.status) && (
              <Button disabled={busy} onClick={() => action("submit", d)}>
                Submit for approval
              </Button>
            )}
            {d.status === "Pending Approval" &&
              ["Admin", "Management"].includes(ws.user.role) &&
              ws.user.id !== d.author && (
                <>
                  <Button onClick={() => action("approve", d)}>Approve</Button>
                  <Button onClick={() => open("reject", d)}>Reject</Button>
                </>
              )}
            {edit && d.status === "Approved" && (
              <Button className="primary" onClick={() => open("send", d)}>
                Email document
              </Button>
            )}
          </div>
        </article>
      ))}
      {mode === "draft" && (
        <Draft {...{ t, doc, busy, change }} close={() => setM("")} />
      )}
      {mode === "versions" && (
        <Modal title="Document versions" close={() => setM("")}>
          {Array.from({ length: doc.version }, (_, i) => (
            <a
              className="alertrow"
              key={i}
              target="_blank"
              rel="noreferrer"
              href={
                "/api/report?ticket=" +
                t.id +
                "&document=" +
                doc.id +
                "&version=" +
                (i + 1)
              }
            >
              {doc.kind} · Version {i + 1} ↓ PDF
            </a>
          ))}
        </Modal>
      )}
      {mode === "reject" && (
        <Modal title="Reject document" close={() => setM("")}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await action("reject", doc, { reason })) setM("");
            }}
          >
            <Field label="Reason">
              <textarea
                required
                value={reason}
                onChange={(e) => setR(e.target.value)}
              />
            </Field>
            <button disabled={busy}>Reject document</button>
          </form>
        </Modal>
      )}
      {mode === "send" && (
        <Modal title="Email approved document" close={() => setM("")}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await action("send", doc, {
                  mail: {
                    ...mail,
                    cc: mail.cc
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              ) {
                await saveMail(null).catch(() => {});
                setM("");
              } else
                setE(
                  "Delivery was not confirmed. Check the recipient and email service before retrying.",
                );
            }}
          >
            {error && <p role="alert">{error}</p>}
            {["to", "cc", "subject", "body"].map((k) => (
              <Field
                key={k}
                label={
                  {
                    to: "To",
                    cc: "CC (comma-separated)",
                    subject: "Subject",
                    body: "Message",
                  }[k]
                }
              >
                <input
                  type={k === "to" ? "email" : "text"}
                  required={k !== "cc"}
                  value={mail[k]}
                  onChange={(e) =>
                    setMail({ ...mail, [k]: e.target.value, confirmed: false })
                  }
                />
              </Field>
            ))}
            {t.files.map((f) => (
              <label key={f.id}>
                <input
                  type="checkbox"
                  checked={(mail.attachments || []).includes(f.id)}
                  onChange={(e) =>
                    setMail({
                      ...mail,
                      confirmed: false,
                      attachments: e.target.checked
                        ? [...(mail.attachments || []), f.id]
                        : (mail.attachments || []).filter((id) => id !== f.id),
                    })
                  }
                />{" "}
                {f.name}
              </label>
            ))}
            <p>
              Attachment · {doc.kind} · v{doc.version}.pdf
            </p>
            <label>
              <input
                required
                type="checkbox"
                checked={mail.confirmed}
                onChange={(e) =>
                  setMail({ ...mail, confirmed: e.target.checked })
                }
              />{" "}
              I reviewed the recipients and the approved PDF.
            </label>
            <footer>
              <Button
                onClick={async () => {
                  try {
                    await saveMail({ ...mail, confirmed: false });
                    setM("");
                  } catch (e) {
                    setE(e.message);
                  }
                }}
              >
                Save email draft
              </Button>
              <button className="primary" disabled={busy}>
                Send email
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </section>
  );
}
