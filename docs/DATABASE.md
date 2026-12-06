# DATABASE

PostgreSQL 16 (Neon). Managed with Prisma migrations. This document is the design; the Prisma schema is derived from it.

## 1. Conventions

- Primary keys: `uuid` (v7 where available) named `id`.
- Timestamps: `created_at`, `updated_at` as `timestamptz`, default `now()`.
- **Money:** `NUMERIC(18,2)`. **Percentages:** `NUMERIC(7,4)`. Never `float`.
- **Currency:** `CHAR(3)` ISO 4217 with a `CHECK` against a `currencies` lookup.
- Enums are Postgres enums, except where values are admin-extendable (those use lookup tables).
- Soft delete (`deleted_at`) only on users, tickets and documents. Task and cost-line deletes are real deletes but always logged.
- All user-facing business rows reference `created_by` and, where relevant, `updated_by`.
- Table names are `snake_case`, plural.

## 2. Entity overview

```mermaid
erDiagram
  users ||--o{ tickets : "creates / assigned"
  departments ||--o{ tickets : has
  templates ||--o{ template_versions : has
  template_versions ||--o{ template_steps : contains
  template_versions ||--o{ tickets : "used by"
  tickets ||--o{ tasks : has
  tickets ||--o{ cost_lines : has
  tickets ||--o{ attachments : has
  tickets ||--o{ ticket_comments : has
  tickets ||--o{ client_documents : has
  tasks ||--o{ task_comments : has
  tasks ||--o{ attachments : has
  charge_types ||--o{ cost_lines : classifies
  client_documents ||--o{ client_document_versions : has
  client_documents ||--o{ document_emails : "sent as"
  users ||--o{ notifications : receives
  tickets ||--o{ activity_logs : audited
```

## 3. Lookup and enum types

| Name | Values |
|---|---|
| `role` | ADMIN, EXPORT_TEAM, IMPORT_TEAM, MANAGEMENT |
| `department_code` | EXPORT, IMPORT |
| `ticket_status` (derived, cached) | PENDING, IN_PROGRESS, BLOCKED, DELAYED, COMPLETED, CANCELLED |
| `priority` | LOW, MEDIUM, HIGH |
| `task_status` | NOT_STARTED, IN_PROGRESS, BLOCKED, COMPLETED, NOT_APPLICABLE |
| `cost_calc_mode` | AMOUNT, PERCENT_OF_BASE |
| `charge_category` | INVOICE, CHARGE |
| `document_status` | DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, SENT |
| `payment_method` | ADVANCE, LC |
| `currencies` (table) | code PK, name, active (USD, AED, EUR, INR, GBP, extendable) |

## 4. Tables

### 4.1 Identity

**users**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| email | citext UNIQUE NOT NULL | login |
| name | text NOT NULL | |
| password_hash | text NOT NULL | argon2id |
| role | role NOT NULL | |
| department_id | uuid FK → departments NULL | NULL for Admin and Management |
| is_active | boolean NOT NULL default true | |
| last_login_at | timestamptz | |
| failed_logins | int default 0 | lockout |
| locked_until | timestamptz | |
| created_at, updated_at, deleted_at | | |

**sessions** (Auth.js): `id`, `user_id`, `expires`, `session_token UNIQUE`.

**departments**: `id`, `code` (department_code UNIQUE), `name`.

### 4.2 Workflow templates

**templates**: `id`, `key` UNIQUE (e.g. `IMPORT_FOOD`), `name`, `department_id`, `description`, `source_file`, `source_sheet`, `is_active`.

**template_versions**: `id`, `template_id` FK, `version int`, `status` (DRAFT | PUBLISHED | RETIRED), `published_at`, `published_by`, `notes`. UNIQUE (`template_id`, `version`). Published rows are immutable (enforced by service and a trigger).

**template_steps**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| template_version_id | uuid FK | |
| position | int NOT NULL | UNIQUE with version |
| original_label | text NOT NULL | verbatim from Excel, **read-only** |
| display_name | text NOT NULL | cleaned label |
| stage_name | text | grouping tag shown beside each task |
| is_regulatory | boolean default false | Food compliance styling |
| is_mandatory | boolean default true | |
| condition_rule | jsonb NULL | e.g. `{"requires":"payment","equals":"LC"}` |
| default_team | role NULL | |
| due_offset_days | int default 2 | |

### 4.3 Tickets

**ticket_counters**: `department_code`, `year`, `last_number`; PK (`department_code`, `year`). Incremented under `SELECT ... FOR UPDATE` to give gap-free sequential numbers.

**tickets**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| number | text UNIQUE NOT NULL | `EXP-2026-0001` |
| department_id | uuid FK NOT NULL | |
| template_version_id | uuid FK NOT NULL | version snapshot |
| party_name | text NOT NULL | customer (export) or supplier (import) |
| po_number | text | shown as **SO** on the Export page |
| shipment_reference | text | BL or shipment reference |
| assignee_id | uuid FK → users | |
| priority | priority default MEDIUM | |
| eta | date | |
| status | ticket_status | cached; recomputed on every task change |
| progress_pct | smallint default 0 | cached |
| answers | jsonb NOT NULL default '{}' | payment, FOB, DM barcode, direct, stock |
| details | jsonb NOT NULL default '{}' | department and template specific fields (carrier, vessel, ports, customs, warehouse, etc.) |
| closed_at | timestamptz | set only when closure rule passes |
| created_by, created_at, updated_at, deleted_at | | |

Indexes: `(department_id, status)`, `(assignee_id)`, `(eta)`, trigram or full-text on `number, po_number, party_name, shipment_reference`, `(created_at desc)`.

Shipment-specific fields stay in `details` (validated by per-template Zod schemas) because they differ by template and change often. Promote a field to a column when it needs filtering or reporting.

**tasks**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| ticket_id | uuid FK NOT NULL ON DELETE CASCADE | |
| step_id | uuid FK → template_steps NULL | NULL for manual items |
| position | int NOT NULL | UNIQUE (ticket_id, position) |
| original_label | text NOT NULL | snapshot |
| display_name | text NOT NULL | snapshot, or user text for manual items |
| stage_name | text | snapshot; `Added manually` for manual items |
| is_manual | boolean default false | |
| is_mandatory | boolean default true | |
| status | task_status NOT NULL | |
| status_reason | text | required when BLOCKED or NOT_APPLICABLE (CHECK) |
| assignee_id | uuid FK → users | |
| due_date | date | |
| started_at, completed_at | timestamptz | `completed_at` set on COMPLETED |
| created_by | uuid | |
| version | int default 1 | optimistic concurrency |

Constraint: `CHECK (status NOT IN ('BLOCKED','NOT_APPLICABLE') OR status_reason IS NOT NULL)`. Indexes: `(ticket_id, position)`, `(assignee_id, status)`, `(due_date) WHERE status NOT IN ('COMPLETED','NOT_APPLICABLE')`.

**task_comments**: `id`, `task_id`, `author_id`, `body`, `created_at`.
**ticket_comments**: same, keyed by `ticket_id`.

### 4.4 Costs

**charge_types** (Charge Core)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| code | text UNIQUE | `CH-001` |
| name | text NOT NULL | Invoice amount, Freight, COO, Marine insurance, Other certificates, Other, ... |
| category | charge_category NOT NULL | INVOICE or CHARGE |
| calc_mode | cost_calc_mode NOT NULL | Freight = PERCENT_OF_BASE; others AMOUNT |
| department_scope | text | BOTH, EXPORT, IMPORT |
| default_amount | numeric(18,2) NULL | optional |
| is_active | boolean default true | |

**cost_lines**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| ticket_id | uuid FK NOT NULL | |
| charge_type_id | uuid FK NOT NULL | |
| currency | char(3) FK NOT NULL | each row has its own currency |
| base_amount | numeric(18,2) NULL | used when PERCENT_OF_BASE |
| percent | numeric(7,4) NULL | used when PERCENT_OF_BASE |
| entered_amount | numeric(18,2) NULL | used when AMOUNT |
| amount | numeric(18,2) NOT NULL | **stored computed value**, set by the cost engine, rounded half-up |
| note | text | |
| position | int | |
| created_by, created_at, updated_at | | |

Constraints: `CHECK ((calc_mode_is_percent AND base_amount IS NOT NULL AND percent IS NOT NULL) OR entered_amount IS NOT NULL)` enforced in the service (calc mode lives on the charge type) with a matching DB check on column presence. `amount >= 0` unless a credit note is later allowed.

Freight example: base 5,000 USD × 10% → `amount` = 500.00.

**Totals by currency** (view `v_ticket_cost_totals`):

```sql
SELECT cl.ticket_id, cl.currency,
  SUM(cl.amount) FILTER (WHERE ct.category = 'INVOICE') AS invoice_total,
  SUM(cl.amount) FILTER (WHERE ct.category = 'CHARGE')  AS charges_total,
  SUM(cl.amount)                                        AS grand_total
FROM cost_lines cl JOIN charge_types ct ON ct.id = cl.charge_type_id
GROUP BY cl.ticket_id, cl.currency;
```

Reports group by `charge_type_id` and `currency`. No cross-currency sums. A future `fx_rates` table can add a reporting currency without changing `cost_lines`.

### 4.5 Files

**attachments** (polymorphic with real foreign keys)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| ticket_id | uuid FK NULL | |
| task_id | uuid FK NULL | |
| client_document_id | uuid FK NULL | |
| category | text | Customer PO, PFI, Sales Invoice, Shipping Documents, Certificates, Other |
| file_name | text NOT NULL | original name |
| storage_key | text UNIQUE NOT NULL | object key |
| mime_type | text | verified server-side |
| size_bytes | bigint | |
| sha256 | char(64) | |
| uploaded_by, created_at, deleted_at | | |

`CHECK (num_nonnulls(ticket_id, task_id, client_document_id) >= 1)`.

### 4.6 Client documents

**client_documents**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| reference | text UNIQUE NOT NULL | `PI-2026-0001` |
| ticket_id | uuid FK NOT NULL | |
| doc_type | text NOT NULL | PROFORMA_INVOICE, COMMERCIAL_INVOICE, PACKING_LIST, EXPORT_PROGRESS_REPORT, IMPORT_PROGRESS_REPORT, SUPPLIER_INVOICE_RECORD, IMPORT_COST_STATEMENT, IMPORT_SHIPMENT_SUMMARY |
| status | document_status NOT NULL | |
| current_version | int NOT NULL | |
| approved_by, approved_at | | |
| rejection_reason | text | |
| created_by, created_at, updated_at, deleted_at | | |

**client_document_versions**: `id`, `document_id`, `version int`, `status_at_time`, `content jsonb` (full snapshot: parties, line items, charges, discount, terms, remarks), `change_note`, `pdf_attachment_id NULL`, `created_by`, `created_at`. UNIQUE (`document_id`, `version`). Rows are append-only.

**document_emails**: `id`, `document_id`, `version`, `to_addresses text[]`, `cc_addresses text[]`, `subject`, `body`, `attachment_ids uuid[]`, `provider_message_id`, `status` (DRAFT | SENT | FAILED), `error`, `sent_by`, `sent_at`.

### 4.7 Cross-cutting

**activity_logs** (append-only): `id`, `actor_id`, `entity_type`, `entity_id`, `ticket_id NULL`, `action`, `before jsonb`, `after jsonb`, `ip inet`, `created_at`. Index `(ticket_id, created_at)`, `(entity_type, entity_id)`. No UPDATE or DELETE grants for the app role.

**notifications**: `id`, `user_id`, `type`, `title`, `body`, `ticket_id`, `task_id`, `read_at`, `created_at`. Index `(user_id, read_at)`.

**excel_import_jobs**: `id`, `department_id`, `template_id`, `file_key`, `mapping jsonb`, `status`, `total_rows`, `error_rows`, `errors jsonb`, `created_by`, `created_at`.

**settings**: `key` PK, `value jsonb` (company name and address, document numbering, tax config (none by default), default due offsets, email sender).

## 5. Business-rule enforcement

| Rule | Where |
|---|---|
| Template counts 31 / 18 / 21 / 14 / 38 / 60 | Seed script assertion + test |
| Published template versions immutable | Service check + DB trigger blocking UPDATE and DELETE on published rows |
| BLOCKED and NOT_APPLICABLE need a reason | DB CHECK on `tasks` |
| Gap-free ticket numbers | `ticket_counters` with row lock, inside the create transaction |
| Closure only when mandatory applicable tasks done | `canClose` in domain; service refuses; DB trigger on `closed_at` as a backstop |
| Only APPROVED documents are emailed | Service check; `document_emails` insert requires document status APPROVED |
| Document versions never overwritten | Append-only table, no UPDATE grant |
| Money exact | NUMERIC columns + decimal library |

## 6. Cached fields
`tickets.status` and `tickets.progress_pct` are denormalised for fast lists. They are recomputed by the service inside the same transaction as any task change, and a nightly job verifies them against the tasks.

## 7. Seeding
1. Parse the three workbooks, ignore blank and auto-named columns, assert counts.
2. Create departments, currencies, charge types, and templates with version 1 and their steps (stage names and conditional rules from `seed-data/*.json`).
3. Create demo users (one per role) and sample tickets **only in non-production**.

## 8. Migration from Excel
The workbooks are workflow definitions, not history. Existing live shipments are loaded through the Excel import job from a separate shipment-record template, or entered manually at cutover.

## 9. Backup, retention, privacy
- Neon point-in-time recovery, daily logical dump to separate storage, quarterly restore test.
- Shipment and financial records: retain 7 years (confirm with finance). Logs: 2 years.
- Deactivated users are kept (soft delete) so history stays attributable.

## 10. Performance notes
Index every foreign key used in joins, partial index for overdue tasks, `pg_trgm` for search, keyset pagination for the activity log, and `EXPLAIN` review on the dashboard queries before launch.
