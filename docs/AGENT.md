# AGENT.md: Instructions for AI coding agents

Read this first. It tells an AI coding agent (Claude Code or similar) how to work in this repository. Humans can follow it too. It is rooted in the other design docs, which are the source of truth for what to build: `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `IMPLEMENTATION_PLAN.md`.

## 1. Project in one paragraph

Rainbow Chemicals Export & Import Management System. Staff create a **ticket** per shipment. Each ticket gets a **checklist** generated from a workflow template built from three Excel workbooks. They record **costs** in several currencies, attach files, and produce **client documents** that need approval before being emailed. Stack: Next.js 15 (App Router), TypeScript strict, PostgreSQL, Prisma, Auth.js, Tailwind v4, shadcn/ui, Zod, TanStack Table, Recharts, ExcelJS, `@react-pdf/renderer`, Resend.

## 2. Reference material

- `reference/prototype.html`: the working UI prototype. Use it for look, layout and behaviour. **Do not copy its code structure**; it is a single-file demo.
- `source/*.xlsx`: the three workbooks. The seed reads them. Do not edit them.
- `docs/OPEN_QUESTIONS.md`: record every assumption you make here.

## 3. Commands

```
pnpm install
docker compose up -d            # Postgres + Mailpit
pnpm prisma migrate dev
pnpm db:seed                    # templates from Excel + demo data (non-prod only)
pnpm dev
pnpm lint && pnpm typecheck && pnpm test      # must pass before every commit
pnpm test:e2e
pnpm build
```

## 4. Non-negotiable rules

1. **Authorise on the server.** Every server action and route handler calls `can(user, action, resource)` first. Never rely on hidden buttons.
2. **Scope queries by department** for Export and Import users. Never fetch by ID alone.
3. **Money is exact.** Use `Decimal` and `NUMERIC`. Never use JavaScript floating-point arithmetic for money or percentages. Rounding is half-up to 2 decimals per cost line.
4. **No currency mixing.** Totals are per currency. Do not add USD to AED. No conversion in v1.
5. **Workflow rules live in `server/domain`** as pure functions with unit tests: task generation, conditional evaluation, progress, ticket status, closure, cost maths. Do not duplicate them in components.
6. **Never delete Not Applicable tasks.** Conditional steps become `NOT_APPLICABLE` with a reason.
7. **Preserve original Excel labels** in `original_label`. Never edit them in the UI. Never create tasks from blank or `ColumnNN` columns.
8. **Seed assertions:** template activity counts must be exactly **31 / 18 / 21 / 14 / 38 / 60**. If your change breaks that, fix the change.
9. **Templates are versioned and immutable once published.** Tickets keep the version they were created with.
10. **Ticket status is derived.** Do not add a code path that lets a user type a status.
11. **Only APPROVED client documents can be emailed.** Editing an Approved or Sent document creates a new version. Versions are append-only.
12. **Do not invent business data** in production code (tax rates, bank details, amounts). Missing data is shown as "Information required".
13. **Email safety:** default `EMAIL_MODE=sandbox`. Never send real email from tests, preview or development.
14. **Secrets** never go in code, logs or commits. Update `.env.example` (placeholders only) when you add a variable.
15. **Log every mutation** to `activity_logs` through the shared helper.

## 5. Conventions

**Code**
- TypeScript strict, no `any` (use `unknown` and narrow). No non-null assertions without a comment.
- Validation: one Zod schema per input in `server/validation`, shared by client and server.
- Server actions are thin: authenticate, authorise, validate, call a service, return a typed result `{ ok: true, data } | { ok: false, error }`.
- Services contain use-case logic and open transactions. Repositories are the only code that imports Prisma.
- No business logic in React components. Components render and call actions.
- Prefer server components; add `"use client"` only for interactivity.
- File names `kebab-case`; components `PascalCase`; one exported component per file.

**UI**
- Follow the prototype's design language: primary orange `#B9570B`, background `#F7F6F3`, white cards, charcoal text, warm cream sidebar with orange active state.
- Status colours: Completed green, In Progress blue, Pending and Not Started amber or orange, Blocked and Delayed red, Not Applicable grey. A progress value of 100% is always green.
- Checklist is **one table with no stage sub-headings**; a small stage tag sits under each activity name; Food regulatory stages use the green tag.
- Labels: the Export table's order-reference column is **SO**; all others say **PO**.
- Tabs on ticket detail, in order: Overview, Details, Costs, Documents, Client Documents, Comments & History.
- Accessible: labels on inputs, focus states, keyboard operable, no colour-only meaning.

**Database**
- Change the schema only through Prisma migrations. Never edit an applied migration. Follow `DATABASE.md` naming and types.
- Add indexes for new filters. Check query plans for list and dashboard queries.

**Git**
- Small commits, Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
- Branch per task: `phase-N/short-name`. Open a PR with a checklist from `IMPLEMENTATION_PLAN.md`.

## 6. How to do common tasks

**Add a permission**
1. Add the action to the permission map in `server/domain/permissions`.
2. Add rows to the test matrix (every role, with and without department match).
3. Call `can(...)` in the action. Add an e2e denial test.

**Add or change a workflow template**
1. Edit `prisma/seed-data/<template>.json` or use the Admin UI (which creates a new version).
2. Keep `original_label` verbatim. Update stage names and rules if needed.
3. Run the seed. Counts must still match. Add a test for any new rule.

**Add a charge type**
Insert via Charge Core or the seed (`charge_types`). Choose `calc_mode` (`AMOUNT` or `PERCENT_OF_BASE`) and category (`INVOICE` or `CHARGE`). No code change should be needed for a new amount-type charge.

**Add a client document type**
1. Add a config entry (fields, line-item shape, department availability).
2. Add a renderer layout shared by the preview and the PDF.
3. Add it to the type selector for the right department. Add a test that Export tickets do not see Import types.

## 7. Testing expectations

- Unit tests for every domain function. Aim for 90% coverage in `server/domain`.
- Integration tests for services with a real Postgres (ticket numbering under concurrency, transactions, permission scoping).
- E2E for the flows in `ARCHITECTURE.md` section 11.
- A change is not done until lint, typecheck, unit and integration tests pass and any affected e2e flow is covered.

## 8. Definition of done (per task)

- [ ] Meets the acceptance criteria in `IMPLEMENTATION_PLAN.md`
- [ ] Authorisation and department scoping in place and tested
- [ ] Inputs validated with Zod on the server
- [ ] Activity log written for each mutation
- [ ] Tests added and passing; lint and typecheck clean
- [ ] No secrets, no demo data in production paths
- [ ] Docs updated if behaviour or schema changed (including `.env.example`)
- [ ] Assumptions recorded in `docs/OPEN_QUESTIONS.md`

## 9. Do not

- Do not rewrite or restructure the repo outside the task's scope.
- Do not disable lint rules, type checks or tests to make something pass.
- Do not add dependencies without a one-line justification in the PR.
- Do not bypass the permission map, even for "admin-only" convenience endpoints.
- Do not store files in the database or in browser memory.
- Do not log personal data or document contents.
- Do not run destructive database commands against anything but a local or throwaway database.
- Do not publish or change a template version in a migration; use the seed or the Admin UI.

## 10. When to ask the human

Stop and ask when: a requirement conflicts with another doc; a change needs a destructive migration; you need a credential or external account; an open question in `PRD.md` section 12 blocks the task. Otherwise make the most conservative decision, record it, and continue.

## 11. Reporting back

At the end of each task, report: what changed (files), commands run and results, tests added, decisions and assumptions, and anything left undone.

## 12. Optional: in-app AI assistant (future)

If an in-app assistant is added later (v2), it must call the same services with the **caller's own permissions**, never a service account. It cannot approve or send documents, change templates or users, or act without an explicit user confirmation. Every assistant action is written to `activity_logs` with an `via_assistant` flag.
