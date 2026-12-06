import pg from "pg";
const pool = (globalThis.rainbowPool ??= new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DATABASE_POOL_MAX || 8),
  connectionTimeoutMillis: 10000,
}));
export { pool };
export async function transaction(fn) {
  const db = await pool.connect();
  try {
    await db.query("begin");
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    db.release();
  }
}
export const audit = (db, user, ticket, action, detail = {}) =>
  db.query(
    "insert into activity(actor,ticket,action,detail) values($1,$2,$3,$4)",
    [user, ticket, action, detail],
  );
