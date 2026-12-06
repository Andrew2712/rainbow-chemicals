import { put, remove, download } from "../../../lib/objects.mjs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool, transaction, audit } from "../../../lib/db.mjs";
import {
  ticket,
  identity,
  permit,
  origin,
  failure,
  rateLimit,
} from "../../../lib/access.mjs";
import { check } from "../../../lib/domain.mjs";
import { fileType, scan } from "../../../lib/storage.mjs";

export const dynamic = "force-dynamic";
export async function POST(req) {
  let path;
  try {
    origin(req);
    const user = await identity(req),
      q = req.nextUrl.searchParams;
    const t = await ticket(pool, user, z.uuid().parse(q.get("ticket")));
    await permit(user, "write", t.department);
    await rateLimit("upload:" + user.id, 60, 60);
    const max = 15 * 1024 * 1024;
    check(
      Number(req.headers.get("content-length") || 0) <= max,
      "15 MB file limit.",
      413,
    );
    const name = z.string().trim().min(1).max(200).parse(q.get("name")),
      category = z
        .string()
        .min(1)
        .max(60)
        .parse(q.get("category") || "Other");
    const task = q.get("task") || null;
    const reader = req.body?.getReader();
    check(reader, "Choose a file.");
    let size = 0;
    const chunks = [];
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > max) {
        await reader.cancel();
        check(false, "15 MB file limit.", 413);
      }
      chunks.push(part.value);
    }
    const b = Buffer.concat(chunks);
    const mime = await fileType(name, b);
    await scan(b);
    const id = randomUUID();
    await transaction(async (db) => {
      const current = await ticket(db, user, t.id, true);
      check(
        !task || current.data.tasks.some((k) => k.id === task),
        "Unknown activity.",
      );
      await put(id, b, mime);
      path = id;
      await db.query("insert into files values($1,$2,$3,$4,$5,$6,$7)", [
        id,
        t.id,
        task,
        name,
        mime,
        category,
        b.length,
      ]);
      await audit(db, user.id, t.id, "File uploaded", { name, category, task });
    });
    return Response.json({ id });
  } catch (e) {
    if (path) await remove(path).catch(() => {});
    return failure(e);
  }
}
export async function GET(req) {
  try {
    const user = await identity(req),
      q = req.nextUrl.searchParams,
      t = await ticket(pool, user, z.uuid().parse(q.get("ticket")));
    const f = (
      await pool.query("select * from files where ticket=$1 and id=$2", [
        t.id,
        z.uuid().parse(q.get("id")),
      ])
    ).rows[0];
    check(f, "File unavailable.", 404);
    const inline =
      !q.has("download") &&
      (f.mime.startsWith("image/") || f.mime === "application/pdf");
    return download(f, {
      "Content-Type": f.mime,
      "Content-Disposition":
        (inline ? "inline" : "attachment") +
        "; filename*=UTF-8''" +
        encodeURIComponent(f.name),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    });
  } catch (e) {
    return failure(e);
  }
}
