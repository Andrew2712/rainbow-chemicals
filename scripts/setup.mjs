import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { pool, transaction, audit } from "../lib/db.mjs";
import { roles } from "../lib/domain.mjs";
import { migrate } from "./migrate.mjs";
const mode = process.argv[2];
try {
  if (mode === "migrate") {
    const result = await transaction(migrate);
    console.log(
      "Verified workflow activity counts:",
      result.counts.join(" / "),
    );
  } else if (mode === "demo" || mode === "admin") {
    const demo = mode === "demo";
    if (
      demo &&
      (process.env.NODE_ENV === "production" ||
        process.env.APP_ENV === "production" ||
        (!(
          process.env.APP_ENV === "uat" &&
          new URL(process.env.DATABASE_URL).hostname === "db" &&
          new URL(process.env.DATABASE_URL).pathname === "/rainbow_uat"
        ) &&
          !["localhost", "127.0.0.1"].includes(
            new URL(process.env.DATABASE_URL).hostname,
          )))
    )
      throw Error("Demo accounts require a local development database.");
    const accounts = [];
    await transaction(async (db) => {
      for (const role of demo ? roles : ["Admin"]) {
        const email = demo
          ? role.toLowerCase() + "@rainbow.test"
          : process.env.ADMIN_EMAIL?.trim().toLowerCase();
        const password = demo
          ? randomBytes(18).toString("base64url")
          : process.env.ADMIN_PASSWORD;
        if (!email || !password || password.length < 12)
          throw Error("Set ADMIN_EMAIL and a 12+ character ADMIN_PASSWORD.");
        const result = await db.query(
          "insert into users(name,email,password,role) values($1,$2,$3,$4) on conflict do nothing returning id",
          [
            demo ? role + " Tester" : process.env.ADMIN_NAME || "Administrator",
            email,
            await hash(password),
            role,
          ],
        );
        if (result.rowCount) {
          accounts.push(email + "  " + password);
          await audit(db, result.rows[0].id, null, "Account provisioned");
        }
      }
      if (demo && accounts.length)
        await writeFile(
          process.env.DEMO_ACCOUNTS_FILE || ".test-accounts",
          accounts.join("\n") + "\n",
          {
            mode: 0o600,
            flag: "a",
          },
        );
    });
    if (demo) console.log("Local tester credentials are in .test-accounts");
  } else throw Error("Choose migrate, demo or admin.");
} finally {
  await pool.end();
}
