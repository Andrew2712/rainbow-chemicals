import { z } from "zod";
import {
  identity,
  origin,
  permit,
  ticket,
  failure,
} from "../../../lib/access.mjs";
import { pool, transaction, audit } from "../../../lib/db.mjs";
import { check } from "../../../lib/domain.mjs";
async function authorize(req) {
  const u = await identity(req);
  const key = req.nextUrl.searchParams.get("key");
  if (key === "shipment") {
    await permit(u, "write", u.role === "Admin" ? "Export" : u.role);
    return { u, key, tid: null };
  }
  const tid = z.uuid().parse(req.nextUrl.searchParams.get("ticket"));
  const t = await ticket(pool, u, tid);
  await permit(u, "write", t.department);
  const match = /^mail-([0-9a-f-]{36})-(\d+)$/.exec(key || "");
  check(match, "Unknown draft.");
  check(
    (
      await pool.query(
        "select 1 from documents where id=$1 and ticket=$2 and version=$3",
        [z.uuid().parse(match[1]), tid, Number(match[2])],
      )
    ).rowCount,
    "Document changed.",
  );
  return { u, key, tid };
}
export const dynamic = "force-dynamic";
export async function GET(req) {
  try {
    const { u, key } = await authorize(req);
    const r = await pool.query(
      "select content from drafts where owner=$1 and key=$2",
      [u.id, key],
    );
    return Response.json({ content: r.rows[0]?.content ?? null });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req) {
  try {
    origin(req);
    const { u, key, tid } = await authorize(req);
    const raw = await req.text();
    check(raw.length <= 20000, "Draft is too large.");
    const data = JSON.parse(raw);
    await transaction(async (db) => {
      if (data === null)
        await db.query("delete from drafts where owner=$1 and key=$2", [
          u.id,
          key,
        ]);
      else {
        check(
          typeof data === "object" && !Array.isArray(data),
          "Invalid draft.",
        );
        await db.query(
          "insert into drafts(owner,key,content) values($1,$2,$3) on conflict(owner,key) do update set content=excluded.content",
          [u.id, key, data],
        );
      }
      await audit(
        db,
        u.id,
        tid,
        data === null ? "Draft cleared" : "Draft saved",
      );
    });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
