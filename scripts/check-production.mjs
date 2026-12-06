import "dotenv/config";
const errors = [];
const requireValue = (k) => {
  if (!process.env[k]?.trim()) errors.push("Set " + k);
};
for (const key of ["DATABASE_URL", "CLAMD_HOST", "CRON_SECRET"])
  requireValue(key);
if (process.env.APP_ENV !== "production") errors.push("Set APP_ENV=production");
if (process.env.VERCEL !== "1") {
  requireValue("APP_ORIGIN");
  if (process.env.APP_ORIGIN) {
    try {
      const url = new URL(process.env.APP_ORIGIN);
      if (url.protocol !== "https:" || url.origin !== process.env.APP_ORIGIN)
        errors.push(
          "Set APP_ORIGIN to the exact HTTPS origin with no trailing slash",
        );
    } catch {
      errors.push("APP_ORIGIN is invalid");
    }
  }
}
if ((process.env.CRON_SECRET || "").length < 32)
  errors.push("Use a random CRON_SECRET of 32 or more characters");
if (process.env.R2_BUCKET || process.env.VERCEL) {
  for (const k of [
    "R2_ENDPOINT",
    "R2_BUCKET",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
  ])
    requireValue(k);
} else if (!process.env.UPLOAD_DIR?.startsWith("/"))
  errors.push(
    "Set UPLOAD_DIR to an absolute mounted persistent volume, or configure R2",
  );
if (process.env.EMAIL_MODE === "live") {
  requireValue("RESEND_API_KEY");
  requireValue("MAIL_FROM");
} else if (process.env.EMAIL_MODE !== "sandbox")
  errors.push("Choose EMAIL_MODE=sandbox or live");
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    "Production environment values present. Verify service connectivity, scanner, storage and sender in staging.",
  );
