# IMPLEMENTATION_PLAN

Plan to turn the interactive prototype into the production web application described in `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md` and `SECURITY.md`. Estimates assume one experienced full-stack developer working with an AI coding agent; adjust for team size.

**Overall estimate:** about 14 to 16 weeks to a production launch (about 11 weeks to a usable internal beta).

## 0. Principles

- Build vertical slices that can be demonstrated. Every phase ends with something users can click.
- Domain logic first (pure functions and tests), screens second.
- Security and audit are part of every phase, not a final phase.
- Parallel-run with the Excel workbooks before retiring them.

## 1. Phase overview

| Phase | Name | Duration | Outcome |
|---|---|---|---|
| 0 | Foundations and decisions | 1 week | Repo, CI, database, design decisions closed |
| 1 | Identity, shell and permissions | 1.5 weeks | Real sign-in, roles, app shell |
| 2 | Workflow templates and seed | 1.5 weeks | Six templates from Excel, verified counts |
| 3 | Tickets and checklist | 3 weeks | Create, list, detail, task management |
| 4 | Costs and Charge Core | 1 week | Multi-currency cost sheet with totals |
| 5 | Files and attachments | 1 week | Real uploads, previews, downloads |
| 6 | Dashboard, My Tasks, notifications | 1.5 weeks | Live KPIs and personal task lists |
| 7 | Client documents and email | 3 weeks | Generate, approve, version, PDF, send |
| 8 | Reports and Excel | 1.5 weeks | Reports, exports, record import |
| 9 | Admin: users and workflow configuration | 1.5 weeks | Template editing and publishing |
| 10 | Hardening, UAT and launch | 2 weeks | Security review, parallel run, go-live |

Phases 4 and 5 can overlap with the end of 3. Phase 9 can run before 8 if the teams need to adjust templates early.

---

## Phase 0: Foundations and decisions (1 week)

**Tasks**
- [ ] Create the repository, pnpm workspace, Next.js 15 + TypeScript strict, Tailwind v4, shadcn/ui.
- [ ] ESLint with import-boundary rules, Prettier, Husky, lint-staged, commit lint.
- [ ] `docker-compose.yml` (Postgres 16, Mailpit). `.env.example`.
- [ ] Neon project with dev, staging and production branches. Vercel project and environments. R2 buckets.
- [ ] GitHub Actions: lint, typecheck, unit tests, build, migrate on a throwaway database, Playwright smoke.
- [ ] Add `source/` workbooks, `reference/prototype.html`, and the `docs/` set.
- [ ] Close or log open questions Q1 to Q7 in `PRD.md` with the business owner (Charge Core meaning, SO field, stage groupings and conditional mappings, email domain).

**Exit criteria:** a blank app deploys to a preview URL from CI; open questions list agreed.

## Phase 1: Identity, shell and permissions (1.5 weeks)

**Tasks**
- [ ] Prisma schema for users, sessions, departments, activity logs.
- [ ] Auth.js credentials sign-in (single Sign in button), argon2id, lockout, session policy.
- [ ] Middleware route guard; permission map (`can`) with the full matrix from `SECURITY.md`.
- [ ] App shell: collapsible sidebar (cream and orange styling, line icons, role-filtered menu), top bar, profile menu with Sign out.
- [ ] Logo placement in sidebar and login.
- [ ] Activity-log helper and audit table.
- [ ] Tests: permission matrix (all roles × actions × departments), sign-in, lockout.

**Exit criteria:** four seeded role users can sign in; each sees the correct menu; direct calls to forbidden actions are denied and logged.

## Phase 2: Workflow templates and seed (1.5 weeks)

**Tasks**
- [ ] Prisma models: templates, template_versions, template_steps.
- [ ] Excel parser: read the three workbooks, ignore blank and `ColumnNN` columns, preserve original labels.
- [ ] Seed data JSON: stage names and conditional rules (Food and Non-Food mappings from `PRD.md`).
- [ ] **Assertion: 31 / 18 / 21 / 14 / 38 / 60**, failing the seed otherwise.
- [ ] Domain functions: `generateTasks`, `evaluateConditions`, `dueDate` with unit tests.
- [ ] Immutable published versions (service check and DB trigger).

**Exit criteria:** seed passes; unit tests prove conditional steps become Not Applicable with reasons and are never dropped.

## Phase 3: Tickets and checklist (3 weeks)

**Slice 3a: Tickets (1.5 weeks)**
- [ ] Models: tickets, ticket_counters, comments.
- [ ] Gap-free numbering (`EXP-2026-0001`) with concurrency test.
- [ ] All Tickets: server-side search, filters, sorting, pagination (TanStack Table).
- [ ] Export Management and Import Management pages (KPIs, filtered table; Export order column labelled **SO**).
- [ ] Create Export ticket (multi-step, validation, draft).
- [ ] Create Import ticket (five template cards, dynamic form sections, draft).

**Slice 3b: Checklist and detail (1.5 weeks)**
- [ ] Models: tasks, task_comments.
- [ ] Ticket detail: header, KPI cards, overall progress (100% green), tabs in the agreed order.
- [ ] **Details tab:** single combined checklist table, no stage sub-headings, stage tag under each activity, Food regulatory tags in green.
- [ ] Inline status and assignee editing; Blocked and Not Applicable reasons; completion dates.
- [ ] Task drawer: remarks, comments, history.
- [ ] **Add item** (manual checklist item) with append, flag, history and removal rule.
- [ ] Derived ticket status, progress and closure rule on the server; cached fields refreshed in-transaction.
- [ ] Optimistic concurrency on task updates.
- [ ] Priority and ETA edits with logging.

**Exit criteria:** create an Export ticket (31 tasks) and a Food ticket (60 tasks with correct Not Applicable steps); update tasks; closure blocked while mandatory tasks remain; progress excludes Not Applicable.

## Phase 4: Costs and Charge Core (1 week)

**Tasks**
- [ ] Models: charge_types, cost_lines, currencies, totals view.
- [ ] Cost engine (decimal maths): freight = base × % ÷ 100, half-up 2 decimals; totals per currency.
- [ ] Costs tab matching the Excel layout: Details, Base amount, %, Amount, Currency; add and remove lines; freight base prefilled from invoice total in the same currency.
- [ ] Totals by currency table (Invoice amount, Charges, Total).
- [ ] Charge Core page (Admin CRUD; seeded Invoice amount, Freight, COO, Marine insurance, Other certificates, Other and the import clearance charges).
- [ ] Tests: the worked example (5,000 × 10% = 500), multi-currency totals, rounding edge cases.

**Exit criteria:** finance reproduces three real cost sheets and gets identical totals.

## Phase 5: Files and attachments (1 week)

**Tasks**
- [ ] Storage port with local and R2 implementations; attachments model.
- [ ] Upload from device (drag and drop and picker) to tasks and tickets; allow-list, magic-byte check, size limits.
- [ ] Signed-URL download and inline preview (images and PDFs).
- [ ] Documents tab grouped by category; Upload column in the checklist; file counts.
- [ ] Malware scan integration (or a documented interim control).
- [ ] Tests: type spoofing rejected, cross-department access denied, expired URL fails.

**Exit criteria:** files survive refresh and deploy; cannot be fetched without authorisation.

## Phase 6: Dashboard, My Tasks, notifications (1.5 weeks)

**Tasks**
- [ ] Dashboard queries and KPI cards; charts; delayed and blocked list; upcoming arrivals; recent activity; filters.
- [ ] My Tasks with Due today, Upcoming, Overdue, Blocked, Completed; quick-update drawer.
- [ ] Notifications model, bell, read state; events for assignment, blocked, overdue.
- [ ] Nightly cron: overdue flags, delayed tickets, reminders (secret-protected, idempotent).
- [ ] Query plan review for dashboard.

**Exit criteria:** dashboard matches database counts on a seeded set; cron runs twice with no duplicate notifications.

## Phase 7: Client documents and email (3 weeks)

**Slice 7a: Documents core (1.5 weeks)**
- [ ] Models: client_documents, versions, document_emails.
- [ ] Client Documents tab: summary cards, table, filters, sorting, pagination.
- [ ] Type selector by department; pre-fill from ticket; "Information required" for gaps.
- [ ] Config-driven editor with live A4 preview (invoice, packing list, report layouts); line-item calculations; no tax unless configured.
- [ ] Progress report from real checklist data, excluding internal comments and blocking reasons.
- [ ] Real PDF generation shared with the preview layout.

**Slice 7b: Approval and email (1.5 weeks)**
- [ ] State machine: Draft, Pending Approval, Approved, Rejected, Sent; role rules; reject reason.
- [ ] Versioning: new version for Approved or Sent edits; version viewer; activity timeline.
- [ ] Email composer; preview; save draft; confirmation; Resend integration; Mailpit in dev; staging allow-list.
- [ ] Domain verification (SPF, DKIM, DMARC) for production.
- [ ] Tests: unapproved document cannot be sent; self-approval blocked; failed send leaves status unchanged.

**Exit criteria:** an Export Team user drafts a Proforma Invoice, Management approves, it is emailed (Mailpit), status becomes Sent, versions retained.

## Phase 8: Reports and Excel (1.5 weeks)

**Tasks**
- [ ] Operational, department, employee and financial reports with filters; per-currency financials.
- [ ] `.xlsx` exports: all, export, import tickets, tasks, costs, overdue.
- [ ] Record import: upload, template choice, mapping, validation, row-level errors, commit.
- [ ] Spreadsheet formula-injection neutralisation on exports.
- [ ] Tests on large exports (streaming) and import error cases.

**Exit criteria:** exports open cleanly in Excel; a 500-row import reports errors correctly.

## Phase 9: Admin: users and workflow configuration (1.5 weeks)

**Tasks**
- [ ] User management: add, edit, deactivate, role and department, assigned-task counts, invite link flow.
- [ ] Workflow configuration: view, add step, edit display name (original label read-only), reorder, mandatory, conditional rules, default team, due offset, activate or deactivate, **publish new version**.
- [ ] Tickets keep their original version; verified by test.
- [ ] Settings page (company details, numbering, email sender).
- [ ] Admin MFA (TOTP) if it did not ship earlier.

**Exit criteria:** publishing version 2 changes only new tickets.

## Phase 10: Hardening, UAT and launch (2 weeks)

**Tasks**
- [ ] Security checklist from `SECURITY.md`; OWASP ZAP baseline; dependency and secret scans; external pen test if budgeted.
- [ ] Performance pass: indexes, `EXPLAIN` on list and dashboard, load test with 50k tickets.
- [ ] Accessibility and responsive review (phone, tablet, desktop).
- [ ] Backup restore drill; monitoring and alerts live.
- [ ] Training notes and one-page user guides per role.
- [ ] **UAT with real users**; fix list triaged.
- [ ] **Parallel run (2 weeks):** run 20 live shipments in both Excel and the app; compare progress and cost totals.
- [ ] Production data load of open shipments (import or manual).
- [ ] Go-live checklist; rollback plan; hypercare for 2 weeks.

**Exit criteria:** parallel run discrepancies resolved; security checklist signed; business owner signs off.

---

## 2. Dependencies

| Item | Needed by | Owner |
|---|---|---|
| Answers to open questions Q1 to Q7 | Phase 0 to 2 | Business owner |
| Company details, logo files, document terms | Phase 7 | Management |
| Sending domain and DNS access | Phase 7 | IT |
| Neon, Vercel and R2 accounts | Phase 0 | Engineering |
| Sample real tickets and cost sheets for tests | Phases 3, 4 | Export and Import teams |
| Legal advice on data protection | Phase 10 | Management |

## 3. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Stage groupings or conditional rules are wrong for real operations | Medium | Medium | Admin-editable rules; confirm in Phase 0; version templates |
| Cost rules differ from Excel (for example the second freight row) | Medium | High | Reproduce real sheets in Phase 4 before sign-off |
| Scope creep ("Charge Core", extra document types) | High | Medium | Change control against `PRD.md`; defer to v1.1 |
| Email deliverability or accidental sends | Low | High | Sandbox default, approval gate, domain authentication, staging allow-list |
| File storage or malware issues | Low | High | Private storage, scanning, signed URLs |
| Users keep using Excel | Medium | High | Parallel run, training, retire workbooks by date |
| Single-developer dependency | Medium | Medium | AGENT.md, tests, docs, CI |

## 4. Quality gates

- Every PR: lint, typecheck, unit tests, relevant integration and e2e tests.
- End of each phase: demo to a business user and sign-off against the exit criteria.
- Before launch: permission matrix, seed assertions, backup restore, parallel-run comparison.

## 5. Cutover plan

1. Freeze template changes; publish version 1 final.
2. Create real users and send invites.
3. Load open shipments (import job or manual) and verify ten at random against Excel.
4. Switch teams to create all new tickets in the app; Excel becomes read-only for history.
5. Hypercare: daily check of errors, email logs and cron results for two weeks.
6. Retire the workbooks after the success metrics in `PRD.md` section 10 are met.

## 6. Post-launch backlog (v1.1 and v2)

- Email digests and reminders
- Currency conversion with locked rates and reporting currency
- Admin MFA for all users, SSO
- Customs and bank integrations
- Customer or supplier portal
- In-app AI assistant (see `AGENT.md` section 12)
- Calendar-aware due dates with working days and holidays
