# ARCHITECTURE

## 1. Style and principles

- **Modular monolith** in a single Next.js repository. One deployable unit, clear internal module boundaries. No microservices: the team is small and the domain is cohesive.
- **Server is the authority.** Permissions, validation, workflow rules and money maths run on the server. The UI never decides what is allowed.
- **Pure domain core.** Workflow rules (task generation, conditional evaluation, progress, status derivation, closure, cost totals) are pure functions with no database or framework imports, so they are cheap to test.
- **Thin edges.** Route handlers and server actions only authenticate, authorise, validate, call a service, and return.
- **Replaceable infrastructure.** Storage, email and PDF sit behind interfaces with a local and a production implementation.

## 2. Stack

| Concern | Choice |
|---|---|
| Framework | Next.js 15 (App Router), TypeScript strict, React Server Components |
| Database | PostgreSQL (Neon in production, Docker locally) |
| ORM | Prisma (migrations, typed client) |
| Auth | Auth.js v5, credentials provider, database sessions |
| UI | Tailwind CSS v4, shadcn/ui (Radix), lucide-react |
| Data tables | TanStack Table, server-side sort, filter, pagination |
| Charts | Recharts |
| Forms | React Hook Form + Zod (shared schemas) |
| Files | S3-compatible object storage (Cloudflare R2) or Vercel Blob; local disk in dev |
| PDF | `@react-pdf/renderer`, server-side |
| Excel | ExcelJS |
| Email | Resend + React Email; Mailpit in local dev |
| Jobs | Vercel Cron calling protected route handlers |
| Tests | Vitest (unit), Playwright (e2e) |
| Tooling | pnpm, ESLint, Prettier, Husky + lint-staged, GitHub Actions |

## 3. System context

```
 Browser (staff)
      │ HTTPS
      ▼
 ┌─────────────────────── Next.js app (Vercel) ───────────────────────┐
 │  Middleware (session, route guard)                                   │
 │  UI (RSC + client components)                                        │
 │  Server actions / route handlers ──► Services ──► Domain (pure)      │
 │                                          │                           │
 │                    ┌─────────────────────┼──────────────┐            │
 │                    ▼                     ▼              ▼            │
 │               Prisma/Postgres      Storage port     Email port       │
 └────────────────────┬───────────────────┬──────────────┬─────────────┘
                      ▼                   ▼              ▼
                Neon Postgres      R2 / Blob store     Resend (SMTP in dev)
 Vercel Cron ──► /api/cron/* (secret header) ──► overdue + notification jobs
```

## 4. Repository layout

```
app/
  (auth)/login
  (app)/dashboard | tickets | tasks | export | import | charge-core
        reports | admin/{users,workflows,excel,settings}
  api/  files/ | pdf/ | excel/ | cron/ | auth/
components/   ui/ | tickets/ | checklist/ | costs/ | documents/ | layout/
server/
  actions/        one file per module (thin)
  services/       ticket, task, cost, document, email, report, excel, user
  domain/         workflow/ | costs/ | documents/ | permissions/   (pure TS)
  repositories/   Prisma queries (only place that imports the client)
  infra/          storage/ | email/ | pdf/ | logger/ | auth/
  validation/     Zod schemas shared with the client
prisma/           schema.prisma | migrations/ | seed.ts | seed-data/
source/           the three Excel workbooks (seed input only)
tests/            unit/ | integration/ | e2e/
docs/
```

Import rules (enforced by ESLint boundaries): `domain` imports nothing from the app; `repositories` is the only importer of Prisma; components never import `services` or `repositories` directly. They call server actions.

## 5. Core modules

### 5.1 Workflow engine (`server/domain/workflow`)
- `generateTasks(templateVersion, answers, ticketCreatedAt)` returns task drafts. Conditional steps return `NOT_APPLICABLE` with an automatic reason; none are dropped.
- `evaluateConditions(rules, answers)`: rules are JSON, for example `{ "when": "payment", "equals": "LC" }`.
- `progress(tasks)` = completed ÷ applicable × 100 (rounded). Manual tasks included.
- `deriveTicketStatus(tasks, eta, now)`: Completed, Blocked, Delayed, In Progress or Pending.
- `canClose(tasks)` returns false while any applicable mandatory task is open.
- `dueDate(createdAt, offsetDays, override?)`.

### 5.2 Cost engine (`server/domain/costs`)
- `lineAmount(line)`: for `PERCENT_OF_BASE`, `round2(base × pct ÷ 100)`; for `AMOUNT`, the entered value. Uses a decimal library (`decimal.js`), never floats.
- `totalsByCurrency(lines)` returns `{ [currency]: { invoice, charges, total } }`. No cross-currency addition.
- `defaultFreightBase(lines, currency)` prefills from invoice lines in that currency.

### 5.3 Permissions (`server/domain/permissions`)
One map: `can(user, action, resource)`. Actions such as `ticket:create`, `task:update`, `document:approve`. Department scope is part of the check (an Export user cannot touch an Import ticket). Every server action calls it first. See `SECURITY.md`.

### 5.4 Templates and versioning
Templates are rows, not code. A ticket references a `template_version_id`. Publishing creates a new immutable version; tickets already created are untouched. The seed script builds version 1 of each template from the Excel files and **fails if counts are not 31 / 18 / 21 / 14 / 38 / 60**.

### 5.5 Client documents
- A document has versions; each version stores a JSON snapshot of its content.
- A **renderer** takes `(documentType, snapshot, ticketData)` and returns a React-PDF tree. The same layout config feeds the on-screen A4 preview and the PDF, so they cannot drift.
- State machine: `DRAFT → PENDING_APPROVAL → APPROVED | REJECTED → SENT`. Transitions are validated in the service; `APPROVED/SENT → DRAFT` is allowed only by creating a new version.
- Sending: service checks status = APPROVED, renders PDF, stores it, calls the email port, records a `document_email` row, then moves to SENT, all in one transaction (email send last, with a compensating note if it fails).

### 5.6 Files
`StoragePort { put, getSignedUrl, delete }`. Uploads go through the app (size and type checks), are stored under `tenant/ticket/uuid`, and downloaded through short-lived signed URLs. Previews use the same URL. Metadata lives in `attachments`.

### 5.7 Notifications and jobs
- Event-style writes: services insert `notifications` rows in the same transaction as the change.
- Nightly cron: marks overdue tasks (flag, not status change), computes delayed tickets, creates reminders. Idempotent and secret-protected.
- v1 delivers in-app only. Email digests are a later option.

### 5.8 Excel
Export streams `.xlsx` via ExcelJS. Import is a three-step job: upload, parse and map, validate, then commit in a transaction. Row errors are stored on `excel_import_jobs` and downloadable.

## 6. Key request flows

**Create ticket.** Form (Zod validated client and server) → `createTicket` action → authorise → service opens a transaction → allocates number from `ticket_counters` with a row lock → inserts ticket → `generateTasks` → bulk insert tasks → insert activity log → commit → revalidate lists.

**Update a task.** Inline select → `updateTask` action → authorise (assignee, department role, or Admin) → validate transition (reason required for BLOCKED and NOT_APPLICABLE) → update → recompute ticket status → activity log → revalidate ticket page.

**Add manual checklist item.** `addTask` → authorise → append with `position = max + 1`, `is_manual = true` → log.

**Approve and send a document.** Approver action sets APPROVED with approver and time → creator opens composer → `sendDocument` re-checks status → renders and stores PDF → email port → `document_emails` row → status SENT → log → notification.

## 7. Data access and consistency
- All writes that touch more than one table run in a transaction.
- Optimistic concurrency on tasks and documents via an `updated_at` or `version` check, to avoid two users overwriting one another.
- Lists use server-side pagination with indexed filters. Detail pages load one ticket with its tasks in a single query.

## 8. Environments and deployment

| Env | Hosting | Database | Email | Storage |
|---|---|---|---|---|
| Local | `pnpm dev` | Docker Postgres | Mailpit | Local disk |
| Preview (per PR) | Vercel | Neon branch | Mailpit-like sink or disabled | R2 test bucket |
| Staging | Vercel | Neon staging branch | **Allow-listed recipients only** | R2 staging |
| Production | Vercel | Neon main (PITR on) | Resend, verified domain | R2 production |

CI (GitHub Actions): install, lint, typecheck, unit tests, build, Prisma migrate on a throwaway database, Playwright smoke suite. Migrations deploy with the release; destructive migrations need a manual approval step.

## 9. Observability
Structured JSON logs with a request ID, error tracking (Sentry), uptime check on `/api/health`, slow-query logging, and an admin-visible audit trail. Alerts on error rate, cron failure and email failures.

## 10. Performance and scaling
Expected load is small (tens of concurrent users, thousands of tickets a year). Targets are met with indexes, server pagination and RSC caching. Heavy work (PDF, Excel) runs in route handlers with size limits. If volume grows, move PDF and Excel to a queue worker without changing service interfaces.

## 11. Testing strategy
- **Unit:** domain functions (progress, conditions, status, closure, cost maths, permission map). Target 90% on `domain/`.
- **Integration:** services against a real Postgres (Testcontainers), including ticket-number concurrency and transactions.
- **E2E (Playwright):** sign-in per role, create Export ticket (31 tasks), create Food ticket (60 tasks, conditional Not Applicable), update tasks, add manual item, cost totals, document approve and send to Mailpit, permission denials.
- **Seed test:** counts of 31 / 18 / 21 / 14 / 38 / 60.

## 12. Architecture decision records (summary)

| ADR | Decision | Why |
|---|---|---|
| 1 | Modular monolith on Next.js | One team, one repo, simple deploys |
| 2 | Templates as data with immutable versions | Admin can change workflows without redeploying; old tickets stay stable |
| 3 | Pure domain layer | Business rules testable without a database |
| 4 | Decimal maths and `NUMERIC` money | Exact currency calculations |
| 5 | Per-currency totals, no conversion in v1 | Avoids unagreed FX rules |
| 6 | Server-side authorisation on every action | UI hiding is not security |
| 7 | Storage, email and PDF behind ports | Local dev and test safety; vendor swap |
| 8 | Derived ticket status | Prevents status and task drift |
