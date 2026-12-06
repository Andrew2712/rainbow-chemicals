# Rainbow Chemicals shipment operations

A web MVP for testing Rainbow Chemicals' export and import process. Staff can take a shipment from its workbook-defined checklist through costs, files, a versioned PDF, independent approval, and email delivery. PostgreSQL retains operational data. Files use a private filesystem or Cloudflare R2.

## Test with Docker Desktop

Open Docker Desktop in Linux containers mode. This project has its own database, upload volume and sandbox inbox. It uses port 3100 for the app and 8026 for Mailpit, so it can run alongside other Postgres and Mailpit containers.

On the prepared workstation, run this in the project directory to start or resume the test stack.

```powershell
docker compose --env-file .uat/compose.env -f compose.uat.yaml up -d --build
docker compose --env-file .uat/compose.env -f compose.uat.yaml ps
```

Open [the Docker MVP](http://localhost:3100) and [the Docker test inbox](http://localhost:8026). Read the generated Docker tester credentials with `Get-Content .uat/.test-accounts`. The setup service runs once per startup and can exit successfully. The web, db and mailpit services continue running. Database records and uploads persist in named Docker volumes.

On another Windows machine, extract the submission archive and generate its private Compose configuration before the first start.

```powershell
New-Item -ItemType Directory -Force .uat | Out-Null
if (!(Test-Path .uat/compose.env)) {
  [IO.File]::WriteAllText("$pwd/.uat/compose.env", "POSTGRES_PASSWORD=" + [guid]::NewGuid().ToString("N"))
}
docker compose --env-file .uat/compose.env -f compose.uat.yaml up -d --build
```

On Linux, create .uat as a directory writable by container UID 1000, save a generated hexadecimal POSTGRES_PASSWORD in .uat/compose.env, and use the same Compose commands. Keep that password for the lifetime of its database volume. To stop while retaining data, use `docker compose --env-file .uat/compose.env -f compose.uat.yaml stop`. To inspect a startup failure, use the same Compose arguments with `logs setup web`.

## Run the development server on the prepared Windows workstation

Open PowerShell in this project. The local PostgreSQL test instance uses port 15432. The generated database credentials are in the ignored .env file. Four individual tester passwords are in the ignored .test-accounts file.

```powershell
npm run dev
```

Open [the local application](http://localhost:3000). Use one of the accounts listed by `Get-Content .test-accounts`. If restarting the workstation stopped the isolated database, run the following before starting the app.

```powershell
$cluster = (Get-Content .test-cluster -Raw).Trim()
pg_ctl -D $cluster -l "$cluster/server.log" -o "-h 127.0.0.1 -p 15432" -w start
```

For sandbox email on this workstation, start just Mailpit. Compose requires POSTGRES_PASSWORD for parsing the unused database service. Set a temporary value in that PowerShell session.

```powershell
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
docker compose up -d mailpit
```

## Start from a clean checkout or submission archive

Install Node.js 22 LTS, npm and Docker with Compose. Run commands from the directory containing package.json. A local PostgreSQL 16 installation also works.

1. Copy .env.example to .env. On Windows use `Copy-Item .env.example .env`. On Linux or macOS use `cp .env.example .env`.
2. Generate a local database password with `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"`. Put the same value in POSTGRES_PASSWORD and the password segment of DATABASE_URL. Keep APP_ORIGIN equal to the exact origin opened in the browser, without a trailing slash.
3. Run the following commands. Wait for PostgreSQL to become healthy before migrating.

```sh
npm ci
docker compose up -d --wait
npm run db:migrate
npm run db:demo
npm run db:examples
npm run dev
```

Open [the application](http://localhost:3000) and [the Mailpit inbox](http://localhost:8025). The optional examples command creates four clearly labelled synthetic shipments. The account seeder generates unique passwords and writes them to .test-accounts. Existing accounts retain their passwords on repeat runs. Both demo commands require a local development database or this dedicated Docker UAT database. Treat the credential file as private and submit the source archive separately.

| Account | Access |
| --- | --- |
| admin@rainbow.test | All departments, users, charges and approvals |
| export@rainbow.test | Export shipments and tasks |
| import@rainbow.test | Import shipments and tasks |
| management@rainbow.test | Cross-department reporting and independent approval |

## Phases and scope

| Phase | Delivered for testing |
| --- | --- |
| 0–1 · Foundation and identity | Next.js 15, React, PostgreSQL, Argon2id, expiring database sessions, role and department checks, lockout, audit history, HTTPS configuration and CI |
| 2 · Workflow seed | Six versioned definitions with 31 / 18 / 21 / 14 / 38 / 60 verified activities, original labels, stage tags and conditional reasons |
| 3 · Shipments and checklists | Sequential transactional numbers, multi-step creation, private saved drafts, filters, paginated list, priority and ETA, assignment, manual tasks, reasons, completion dates and stale-edit checks |
| 4 · Costs | Charge master, same-currency invoice base suggestion, exact decimal freight calculations, immutable line classification and per-currency totals |
| 5 · Files | Task and ticket uploads, format validation, private storage, PDF/image preview, R2 signed links, production ClamAV integration |
| 6 · Operations | Dashboard, arrival list, status and volume charts, employee task lists, notifications and repeatable overdue job |
| 7 · Client documents | Eight department-specific types, line items, saved PDF snapshots, independent approval and rejection, version history, saved email drafts, selected attachments, sandbox SMTP and production Resend adapter |
| 8 · Reports | Department, workload and financial views plus authentic XLSX ticket, task, cost and overdue exports |
| 9 · Administration | Member creation, role changes, deactivation, password setup links, Charge Core management |
| 10 · Verification | Automated domain, database and browser tests, a manual acceptance script, deployment and rollback instructions |

The original six design documents are in docs/. Admin workflow authoring and publishing are now available. Historical shipment import and advanced reports remain future work. Published template snapshots are immutable. Read the [open decisions](docs/OPEN_QUESTIONS.md) and [tester walkthrough](docs/ACCEPTANCE.md) before business sign-off.

### Configure workflows

Sign in as an Admin and open **Workflow configuration**. Choose **Import from Excel** to preview the workbook, map individual sheets to existing or new workflows, and create drafts. In a draft, edit display names, stages, due offsets and activity rules, then save, validate and publish. Use **History** to view and compare published versions. Deactivation removes a workflow from new shipment choices. Published versions remain available on the tickets that use them.

Run `npm run db:migrate` for local databases or `npm run db:neon` for the Neon database before starting the updated app. The additive migration keeps the existing six templates and ticket references. Reapply the runtime role grants for an existing production deployment. Hosted uploads need private object storage, a configured scanner and a request size limit that accommodates the workbook. The daily cron removes workbook files and import sessions after seven days.

Set `WORKFLOW_FIXTURES_DIR` to the directory containing the three original workbooks to include real-file parser and Food import checks. The browser suite can also run with a generated workbook fixture.

**Implementation differences.** This implementation uses parameterized PostgreSQL queries and an idempotent SQL bootstrap, custom database sessions, PDFKit, and authored CSS. Tasks and costs live in a revision-locked JSONB shipment aggregate. Decimal values persist as exact decimal strings. Most application code is JavaScript/JSX with Zod validation. TypeScript strict mode applies to TypeScript sources. The prototype supplied the visual and workflow reference.

**Current acceptance limits.** The shipment wizard captures shipment-specific notes, then supports costs and files on the saved ticket. Document editing has a live summary and a downloadable final PDF. Dashboard aggregates and report workbooks currently load department-scoped data into application memory. The 50,000-ticket performance targets, company-approved PDF layout fidelity, full accessibility audit and production service recovery targets require separate acceptance. Source files contain English workflow labels with the original workbook spelling.

## Run the checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npx playwright install chromium
npm run test:browser
```

The integration and browser suites use random schemas in a local test database and remove only their own schemas. The test database account needs permission to create schemas. The integration suite runs a loopback SMTP receiver. The browser suite starts a temporary production server on 127.0.0.1:3137. Set BROWSER_PATH to an installed Chrome executable to use that browser instead of the Playwright download. The included GitHub Actions workflow repeats these checks with a throwaway PostgreSQL service. Run `npm audit --omit=dev` when preparing a release and review the results.

To regenerate the workflow catalogue, provide the directory containing the three matching workbooks. The repository ships the resulting activity definitions and extraction mappings.

```sh
node scripts/workflows.mjs "/path/to/workbooks"
npm test
```

Changing a generated definition requires a new reviewed template version for existing installations. The migration leaves already-published versions intact.

## Production deployment

For the first Neon setup from this workspace, save the Neon connection string
as `DATABASE_URL` in the ignored `.env` file. Use the database-owner role with
pooling off, or set `DATABASE_URL_DIRECT` to that owner URL when
`DATABASE_URL` uses the runtime role. Both URLs must target the same Neon branch
and database. Run `npm run db:neon`. The command uses the database named in the
URL, creates it if absent and the owner role has permission, initializes the
public schema, and checks the six seeded workflows. Run the deployment steps
below to provision application users and set the restricted runtime credentials.

Use a dedicated production database and credentials. Rehearse these steps against staging first. A Node or container host behind an HTTPS proxy supports the full 15 MB upload limit. The app checks the user and file contents before it writes the private object. [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting)

1. **Provision PostgreSQL.** Use PostgreSQL 16 or a managed Neon database with TLS, backups, and point-in-time recovery. Create separate migration-owner and runtime roles. Put the migration owner's DATABASE_URL into a release job, run `npm ci` and `npm run db:migrate`. As that owner, run `psql "$DATABASE_URL" -v runtime_role=rainbow_app -f scripts/runtime-grants.sql` after creating the rainbow_app login. Use the runtime URL with TLS verification in the web service. Restrict database networking to your deployment environment.
2. **Provision private file storage.** Create a private R2 bucket per environment. Set R2_ENDPOINT to your account's HTTPS S3 endpoint, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY. Limit its credentials to this bucket. On a single persistent host you may instead mount a backed-up volume at /app/uploads and set UPLOAD_DIR=/app/uploads. Local-disk mode requires one shared durable directory across all app replicas. Keep bucket public access disabled. [R2 S3 API](https://developers.cloudflare.com/r2/api/s3/api/)
3. **Connect scanning.** Run ClamAV clamd with updated signatures on a private network reachable from the web service. Set CLAMD_HOST and CLAMD_PORT. Allow at least 15 MB per INSTREAM scan. Production uploads fail when the scanner is absent or does not return a clean result. Verify both a clean upload and rejection in staging.
4. **Configure the web service.** Set APP_ENV=production and NODE_ENV=production. For self-hosted deployments, set APP_ORIGIN to the exact public HTTPS origin. Vercel uses the domain that received the request and supplies the VERCEL system environment variable automatically when system variables are enabled. Generate CRON_SECRET with at least 32 random characters. Set the runtime DATABASE_URL and storage/scanner settings. Keep secrets in the deployment environment's secret store. Run `npm run check:production` with that environment before rollout.
5. **Create the first named administrator.** In a one-off release job, provide ADMIN_NAME, ADMIN_EMAIL and a randomly generated ADMIN_PASSWORD of at least 12 characters, then run `npm run db:admin`. Remove those bootstrap values after provisioning. Sign in, create the named staff accounts in Team members and issue private one-time password setup links. Only the first creation of a given email is effective.
6. **Build and serve.** For a Node host run `npm ci`, `npm run build`, then `npm start`. Alternatively build the supplied Dockerfile and run the example below. The production container runs as the node user. Set an HTTPS reverse proxy in front, forward the original origin, enforce a request size limit slightly above 15 MB, and configure an appropriate timeout for scanning.
7. **Configure email.** Use EMAIL_MODE=sandbox and a private Mailpit instance for acceptance. For staging provider tests use APP_ENV=staging, EMAIL_MODE=allowlist, EMAIL_ALLOWLIST as a comma-separated recipient list, MAIL_FROM and RESEND_API_KEY. For live delivery verify your sending domain in Resend, configure its supplied SPF and DKIM records and your organization's DMARC policy. Set MAIL_FROM, RESEND_API_KEY and EMAIL_MODE=live in production. The sending user must explicitly confirm an approved version. Provider acceptance is recorded as Sent. Delivery/bounce webhooks are a follow-up. [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction)
8. **Schedule and observe.** Schedule `npm run reminders` once daily on a trusted worker, or issue an HTTPS GET to /api/cron with an Authorization header of Bearer followed by CRON_SECRET. The job deduplicates reminders. Monitor /api/health for HTTP 200, failed sends, database capacity, scanner health and storage errors. Verify backups by restoring a database and its corresponding files in an isolated environment.
9. **Accept and release.** Test each role, compare real cost sheets, verify approved delivery to a controlled recipient, then complete the parallel run in the acceptance guide. Capture the image digest, commit or archive checksum and migration state for rollback.

```sh
docker build -t rainbow-operations:uat .
docker volume create rainbow-uploads
docker run -d --name rainbow-operations --restart unless-stopped \
  --env-file /secure/path/rainbow.production.env \
  -p 127.0.0.1:3000:3000 -v rainbow-uploads:/app/uploads rainbow-operations:uat
```

For a container, localhost in DATABASE_URL, MAILPIT_HOST or CLAMD_HOST refers to the container itself. Supply service DNS names or reachable private endpoints. Use the deployment platform's secrets manager where available.

**Vercel option.** Import this source as a Next.js project, use npm ci and npm run build, set separate Preview/Staging/Production environments, use Neon and private R2, and run the database migration in a release job. Set CRON_SECRET for the included vercel.json schedule. Check the plan's supported cron frequency, scanner connectivity and request-body limits. Vercel Functions enforce a 4.5 MB request/response body limit. The current upload path passes bytes through the function, so the full 15 MB requirement needs the container deployment or a future direct-to-quarantine upload flow. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

**Rollback.** Stop new mutations during recovery, switch EMAIL_MODE to sandbox, and retain a copy of current data. Redeploy the previously verified image against a compatible schema. For a data or schema regression, restore the pre-release backup to a separate database, reconcile shipments and sent messages created since that backup, verify attachments, then switch the runtime connection. Check provider records before replaying a send after an ambiguous delivery failure. Resend's idempotency key for this application is the document ID and version, with the provider's 24-hour retention. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Release handoff

The source submission excludes .env, tester passwords, uploaded files, build output and node_modules. The owner must supply hosting, DNS, verified sender, storage, scanner and production credentials. Local checks cover the application and an SMTP receiver. Hosted R2, Resend delivery, malware scanning, disaster recovery, external security review and business UAT need verification in the target environment. The dependency audit at handoff reported seven moderate findings and no high or critical findings. Review the dependency advisories before public deployment.

