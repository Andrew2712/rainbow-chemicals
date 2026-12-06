import { createHash, randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { z } from "zod";
import { permit, rateLimit } from "./access.mjs";
import { transaction, audit } from "./db.mjs";
import { check } from "./domain.mjs";
const digest = (v) => createHash("sha256").update(v).digest("hex");
export async function invite(user, p, requestOrigin) {
  await permit(user, "admin");
  const id = z.uuid().parse(p.id);
  const token = randomBytes(32).toString("base64url");
  await transaction(async (db) => {
    const u = (
      await db.query("select id from users where id=$1 and active for update", [
        id,
      ])
    ).rows[0];
    check(u, "Choose an active member.");
    await db.query(
      "insert into invitations(user_id,token,expires) values($1,$2,now()+interval '24 hours') on conflict(user_id) do update set token=excluded.token,expires=excluded.expires",
      [id, digest(token)],
    );
    await audit(db, user.id, null, "Password setup link created", { user: id });
  });
  return { url: new URL("/#setup=" + token, requestOrigin).href };
}
export async function redeem(p) {
  const input = z
    .object({
      token: z.string().min(40).max(60),
      password: z.string().min(12).max(128),
    })
    .strict()
    .parse(p);
  await rateLimit("setup:" + digest(input.token), 10, 600);
  await transaction(async (db) => {
    const r = await db.query(
      "delete from invitations where token=$1 and expires>now() returning user_id",
      [digest(input.token)],
    );
    check(r.rowCount, "This setup link is expired or already used.");
    const id = r.rows[0].user_id;
    check(
      (
        await db.query(
          "update users set password=$2,failures=0,locked_until=null where id=$1 and active",
          [id, await hash(input.password)],
        )
      ).rowCount,
      "Account inactive.",
    );
    await db.query("delete from sessions where user_id=$1", [id]);
    await audit(db, id, null, "Password set via invitation");
  });
}
