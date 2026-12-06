import { createHash, randomBytes } from "node:crypto";
import { verify, hash } from "@node-rs/argon2";
import { pool, transaction, audit } from "./db.mjs";
import { allowed, check, InputError } from "./domain.mjs";
const digest = (value) => createHash("sha256").update(value).digest("hex");
export const cookieName = "rainbow_session";
const fallback = hash(randomBytes(32).toString("hex"));
export async function rateLimit(key, max, seconds) {
  const { rows } = await pool.query(
    "insert into rate_windows(key,hits,expires) values($1,1,now()+$2*interval '1 second') on conflict(key) do update set hits=case when rate_windows.expires<=now() then 1 else rate_windows.hits+1 end,expires=case when rate_windows.expires<=now() then excluded.expires else rate_windows.expires end returning hits",
    [digest(key), seconds],
  );
  check(rows[0].hits <= max, "Too many requests. Try again later.", 429);
}
export async function signIn(email, password) {
  await rateLimit("signin:" + email.trim().toLowerCase(), 20, 900);
  const token = randomBytes(32).toString("base64url");
  const ok = await transaction(async (db) => {
    const user = (
      await db.query("select * from users where email=$1 for update", [
        email.trim().toLowerCase(),
      ])
    ).rows[0];
    if (user?.locked_until > new Date()) return false;
    const matches = await verify(user?.password ?? (await fallback), password);
    if (!user?.active || !matches) {
      if (user) {
        await db.query(
          "update users set failures=(failures+1)%5,locked_until=case when failures+1>=5 then now()+interval '15 minutes' end where id=$1",
          [user.id],
        );
        await audit(db, user.id, null, "Sign-in failed");
      }
      return false;
    }
    await db.query(
      "update users set failures=0,locked_until=null where id=$1",
      [user.id],
    );
    await db.query("insert into sessions(token,user_id) values($1,$2)", [
      digest(token),
      user.id,
    ]);
    await audit(db, user.id, null, "Signed in");
    return true;
  });
  check(
    ok,
    "Email or password is incorrect, or the account is temporarily locked.",
    401,
  );
  return token;
}
export async function identity(request) {
  const token = request.cookies.get(cookieName)?.value || "";
  const { rows } = await pool.query(
    "update sessions s set seen=now() from users u where s.token=$1 and s.user_id=u.id and u.active and s.seen>now()-interval '8 hours' and s.created>now()-interval '24 hours' returning u.id,u.role,u.email,u.name",
    [digest(token)],
  );
  check(rows.length, "Sign in to continue.", 401);
  return rows[0];
}
export async function logout(request) {
  await pool.query("delete from sessions where token=$1", [
    digest(request.cookies.get(cookieName)?.value || ""),
  ]);
}
export function origin(request) {
  check(
    request.headers.get("origin") ===
      (process.env.APP_ORIGIN || new URL(request.url).origin),
    "Request origin denied.",
    403,
  );
}
export async function permit(user, action, department) {
  if (!allowed(user.role, action, department)) {
    await audit(pool, user.id, null, "Access denied", { action, department });
    throw new InputError("Permission denied.", 403);
  }
}
export const scope = (user) =>
  ["Admin", "Management"].includes(user.role) ? null : user.role;
export async function ticket(db, user, id, lock = false) {
  const result = await db.query(
    "select * from tickets where id=$1 and ($2::text is null or department=$2)" +
      (lock ? " for update" : ""),
    [id, scope(user)],
  );
  if (!result.rowCount) {
    await audit(pool, user.id, null, "Ticket access denied");
    throw new InputError("Ticket unavailable.", 404);
  }
  return result.rows[0];
}
export function failure(error) {
  const status =
    error.status ||
    (error.name === "ZodError" || error.code === "22P02"
      ? 400
      : error.code === "23505"
        ? 409
        : 500);
  if (status === 500)
    console.error("Operation failed", error.code || error.name);
  return Response.json(
    {
      error:
        status === 500
          ? "Operation failed. Check the service configuration and retry."
          : error.name === "ZodError"
            ? "Check the required fields and their formats."
            : error.code === "23505"
              ? "This entry already exists."
              : error.message,
    },
    { status },
  );
}
