import { z } from "zod";
import Decimal from "decimal.js";
import PDFDocument from "pdfkit";
import nodemailer from "nodemailer";
import { bytes } from "./objects.mjs";
import { permit, rateLimit } from "./access.mjs";
import { audit } from "./db.mjs";
import { check, docTypes, money, totals, metrics } from "./domain.mjs";
const text = z.string().trim().max(3000),
  address = z.email().max(254);
const item = z
  .object({
    description: z.string().trim().min(1).max(200),
    quantity: z.string().max(18),
    price: z.string().max(18),
  })
  .strict();
const contents = z
  .object({
    recipient: text,
    terms: text,
    currency: z.enum(["USD", "AED", "EUR", "INR", "GBP"]),
    items: z.array(item).max(100),
    charges: z.string().max(18),
    discount: z.string().max(18),
  })
  .strict();
export function snapshot(t, kind, fields) {
  const p = contents.parse(fields);
  const items = p.items.map((i) => ({
    ...i,
    total: money(i.quantity, 4)
      .times(money(i.price))
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2),
  }));
  const subtotal = items.reduce((s, i) => s.plus(i.total), new Decimal(0));
  const grand = subtotal.plus(money(p.charges)).minus(money(p.discount));
  check(grand.gte(0), "Discount exceeds the document total.");
  return {
    ...p,
    items,
    subtotal: subtotal.toFixed(2),
    total: grand.toFixed(2),
    kind,
    number: t.number,
    party: t.data.party,
    order: t.data.order,
    reference: t.data.reference,
    eta: t.data.eta,
    progress: metrics(t.data.tasks, t.data.eta).progress,
    activities: kind.includes("Progress")
      ? t.data.tasks.map((k) => ({ name: k.name, status: k.status }))
      : [],
    costs: kind.includes("Cost Statement") ? totals(t.data.costs) : {},
  };
}
export function pdf(content) {
  const d = new PDFDocument({
    size: "A4",
    margin: 46,
    info: { Title: content.kind },
  });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    d.on("data", (b) => chunks.push(b));
    d.on("end", () => resolve(Buffer.concat(chunks)));
    d.on("error", reject);
  });
  d.fillColor("#a74710")
    .fontSize(12)
    .text("RAINBOW CHEMICALS")
    .moveDown()
    .fillColor("#242b27")
    .fontSize(24)
    .text(content.kind)
    .moveDown(0.5)
    .fontSize(11);
  for (const [label, value] of Object.entries({
    Shipment: content.number,
    Party: content.party,
    Recipient: content.recipient,
    "Order reference": content.order,
    "Shipment reference": content.reference,
    ETA: content.eta,
  }))
    d.text(label + "  " + (value || "Information required"));
  d.moveDown();
  if (content.kind.includes("Progress"))
    d.text("Workflow completion: " + content.progress + "%").moveDown();
  for (const t of content.activities)
    d.text(t.name + "  |  " + t.status).moveDown(0.25);
  if (content.kind.includes("Invoice") || content.kind === "Packing List") {
    if (content.kind === "Supplier Invoice Record")
      d.text("Supplier-provided information").moveDown();
    for (const i of content.items)
      d.text(
        i.description +
          "  |  Qty " +
          i.quantity +
          (content.kind === "Packing List"
            ? ""
            : "  |  " + i.price + "  |  " + i.total + " " + content.currency),
      );
    if (!content.items.length) d.text("Line items: Information required");
    if (content.kind !== "Packing List")
      d.moveDown()
        .text(
          "Subtotal: " +
            content.subtotal +
            "   Charges: " +
            content.charges +
            "   Discount: " +
            content.discount,
        )
        .text("Total: " + content.currency + " " + content.total);
  }
  for (const [c, v] of Object.entries(content.costs))
    d.text(
      c +
        "   Invoice " +
        v.invoice +
        "   Charges " +
        v.charges +
        "   Total " +
        v.total,
    );
  d.moveDown().text(content.terms || "");
  d.end();
  return result;
}
async function sendMail(doc, p, content, extras) {
  const attachment = await pdf(content);
  const attachments = [
    { filename: doc.kind + ".pdf", content: attachment },
    ...extras,
  ];
  const staging =
    process.env.APP_ENV === "staging" && process.env.EMAIL_MODE === "allowlist";
  const live = process.env.EMAIL_MODE === "live" || staging;
  const from = process.env.MAIL_FROM || "test@rainbow.invalid";
  if (live) {
    if (staging) {
      const allowed = (process.env.EMAIL_ALLOWLIST || "")
        .toLowerCase()
        .split(",")
        .map((s) => s.trim());
      check(
        [p.to, ...p.cc].every((s) => allowed.includes(s.toLowerCase())),
        "A recipient is outside the staging allow-list.",
        403,
      );
    }
    check(
      (staging || process.env.APP_ENV === "production") &&
        process.env.NODE_ENV === "production" &&
        process.env.RESEND_API_KEY &&
        process.env.MAIL_FROM,
      "Live email is unavailable.",
      503,
    );
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": doc.id + "-v" + doc.version,
      },
      body: JSON.stringify({
        from,
        to: [p.to],
        cc: p.cc,
        subject: p.subject,
        text: p.body,
        attachments: attachments.map((a) => ({
          filename: a.filename,
          content: a.content.toString("base64"),
        })),
      }),
    });
    check(
      response.ok,
      "Email provider did not confirm delivery. The document remains approved.",
      502,
    );
    return (await response.json()).id;
  }
  const host = process.env.MAILPIT_HOST || "localhost";
  check(
    ["127.0.0.1", "localhost", "mailpit"].includes(host),
    "Sandbox transport must use Mailpit.",
  );
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.MAILPIT_PORT || 1025),
    secure: false,
    connectionTimeout: 5000,
  });
  try {
    return (
      await transport.sendMail({
        from,
        to: p.to,
        cc: p.cc,
        subject: p.subject,
        text: p.body,
        attachments,
      })
    ).messageId;
  } catch {
    check(
      false,
      "Mailpit could not accept the message. Start Mailpit and retry.",
      502,
    );
  }
}
export async function documentAction(db, user, t, action, p) {
  const review = ["approve", "reject"].includes(action);
  await permit(user, review ? "approve" : "write", t.department);
  let doc, content;
  if (action === "create") {
    check(
      docTypes[t.department].includes(p.kind),
      "Select a document type for this department.",
    );
    content = snapshot(t, p.kind, p.fields);
    doc = (
      await db.query(
        "insert into documents(ticket,kind,author) values($1,$2,$3) returning *",
        [t.id, p.kind, user.id],
      )
    ).rows[0];
  } else {
    doc = (
      await db.query(
        "select * from documents where id=$1 and ticket=$2 for update",
        [z.uuid().parse(p.id), t.id],
      )
    ).rows[0];
    check(doc, "Unknown document.");
    check(
      doc.version === p.version && doc.status === p.status,
      "This document changed. Refresh to continue.",
      409,
    );
  }
  let after = doc.status,
    detail = { kind: doc.kind };
  switch (action) {
    case "create":
    case "revise": {
      if (action === "revise") {
        content = snapshot(t, doc.kind, p.fields);
        doc.version++;
        await db.query(
          "update documents set version=$2,author=$3,status='Draft' where id=$1",
          [doc.id, doc.version, user.id],
        );
      }
      await db.query(
        "insert into versions(document,version,content,author) values($1,$2,$3,$4)",
        [doc.id, doc.version, content, user.id],
      );
      after = "Draft";
      break;
    }
    case "submit":
      check(
        ["Draft", "Rejected"].includes(doc.status),
        "Submit a draft or rejected document.",
      );
      after = "Pending Approval";
      await db.query(
        "insert into notifications(user_id,ticket,message) select id,$1,$2 from users where active and role in ('Admin','Management') and id<>$3",
        [t.id, "Review " + doc.kind + " · " + t.number, doc.author],
      );
      break;
    case "approve":
    case "reject":
      check(
        doc.status === "Pending Approval" && doc.author !== user.id,
        "An independent reviewer must decide a pending document.",
        403,
      );
      if (action === "reject")
        detail.reason = z.string().trim().min(1).max(1000).parse(p.reason);
      after = action === "approve" ? "Approved" : "Rejected";
      await db.query(
        "insert into notifications(user_id,ticket,message) values($1,$2,$3)",
        [doc.author, t.id, doc.kind + " · " + after],
      );
      break;
    case "send": {
      check(
        doc.status === "Approved",
        "Approval is required before sending.",
        409,
      );
      const mail = z
        .object({
          to: address,
          cc: z.array(address).max(9),
          subject: z
            .string()
            .trim()
            .min(1)
            .max(200)
            .regex(/^[^\r\n]+$/),
          body: text,
          attachments: z.array(z.uuid()).max(10).default([]),
          confirmed: z.literal(true),
        })
        .strict()
        .parse(p.mail);
      content = (
        await db.query(
          "select content from versions where document=$1 and version=$2",
          [doc.id, doc.version],
        )
      ).rows[0].content;
      await rateLimit("send:" + user.id, 20, 60);
      const files = (
        await db.query(
          "select id,name,bytes from files where ticket=$1 and id=any($2::uuid[])",
          [t.id, mail.attachments],
        )
      ).rows;
      check(
        files.length === mail.attachments.length &&
          files.reduce((sum, f) => sum + f.bytes, 0) <= 15 * 1024 * 1024,
        "Choose attachments from this ticket up to 15 MB in total.",
      );
      const extras = await Promise.all(
        files.map(async (f) => ({
          filename: f.name,
          content: await bytes(f.id),
        })),
      );
      const provider = await sendMail(doc, mail, content, extras);
      detail.files = mail.attachments;
      await db.query(
        "insert into deliveries(document,version,recipient,provider) values($1,$2,$3,$4)",
        [doc.id, doc.version, [mail.to, ...mail.cc].join(", "), provider],
      );
      after = "Sent";
      detail.recipient = mail.to;
      break;
    }
    default:
      check(false, "Unknown document action.");
  }
  await db.query("update documents set status=$2 where id=$1", [doc.id, after]);
  await audit(db, user.id, t.id, "Document " + action, {
    ...detail,
    version: doc.version,
    status: after,
  });
  return { id: doc.id };
}
