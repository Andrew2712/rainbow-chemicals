import { readFile } from "node:fs/promises";
import pg from "pg";
import dotenv from "dotenv";
import { migrate } from "./migrate.mjs";

const missingDatabase = "3D000";

function neonUrl(value, variable) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error(
      `Set ${variable} to your Neon PostgreSQL connection string in .env.`,
    );
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname.endsWith(".neon.tech") ||
    !url.pathname.slice(1)
  )
    throw Error(`${variable} must point to a named database on Neon.`);
  url.searchParams.set("sslmode", "verify-full");
  return url;
}

async function withClient(url, run) {
  const client = new pg.Client({
    connectionString: url.href,
    connectionTimeoutMillis: 20000,
  });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end();
  }
}

async function createDatabase(url, name) {
  for (const maintenanceDatabase of ["neondb", "postgres"]) {
    if (maintenanceDatabase === name) continue;
    const maintenance = new URL(url);
    maintenance.pathname = "/" + maintenanceDatabase;
    try {
      // The name is validated as a PostgreSQL identifier before this call.
      await withClient(maintenance, (db) =>
        db.query(`create database "${name}"`),
      );
      return true;
    } catch (error) {
      if (error.code === "42P04") return false;
      if (error.code !== missingDatabase) throw error;
    }
  }
  throw Error(
    "No maintenance database found. Create the target under Databases in Neon first.",
  );
}

try {
  const config = dotenv.parse(await readFile(".env"));
  const runtime = neonUrl(config.DATABASE_URL, "DATABASE_URL");
  const direct = config.DATABASE_URL_DIRECT
    ? neonUrl(config.DATABASE_URL_DIRECT, "DATABASE_URL_DIRECT")
    : new URL(runtime);
  const endpoint = (url) => url.hostname.replace(/-pooler(?=\.)/, "");
  if (
    endpoint(runtime) !== endpoint(direct) ||
    runtime.pathname !== direct.pathname
  )
    throw Error(
      "DATABASE_URL and DATABASE_URL_DIRECT must target the same Neon branch and database.",
    );
  direct.hostname = endpoint(direct);
  const name = decodeURIComponent(direct.pathname.slice(1));
  if (!/^[a-zA-Z_][a-zA-Z_0-9]{0,62}$/.test(name))
    throw Error(
      "Use a database name with letters, numbers, or underscores, beginning with a letter or underscore.",
    );

  let exists = true;
  try {
    await withClient(direct, (db) => db.query("select 1"));
  } catch (error) {
    if (error.code !== missingDatabase) throw error;
    exists = !(await createDatabase(direct, name));
  }

  const result = await withClient(direct, async (db) => {
    await db.query("begin");
    try {
      await db.query("set local search_path to public");
      const result = await migrate(db);
      await db.query("commit");
      return result;
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
  });
  console.log(
    `Neon database ${name} ${exists ? "already existed" : "created"}.`,
  );
  console.log(
    "Public schema initialized. Verified workflow activity counts:",
    result.counts.join(" / "),
  );
  await withClient(runtime, async (db) => {
    await db.query("select 1 from public.templates limit 1");
  });
  console.log("Verified DATABASE_URL can read the application schema.");
} catch (error) {
  if (error.code) {
    console.error(
      `Neon setup failed (${error.code}). Check the database owner's permissions, connection settings and network access.`,
    );
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}
