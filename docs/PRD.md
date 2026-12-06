# PRD: Rainbow Chemicals Export & Import Management System

| | |
|---|---|
| Product | Rainbow Chemicals: Export & Import Management System (working name) |
| Status | Draft v1, derived from the working interactive prototype |
| Owner | Product / Engineering lead |
| Related docs | `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `AGENT.md`, `IMPLEMENTATION_PLAN.md` |

## 1. Overview

Rainbow Chemicals tracks every export and import shipment through a fixed sequence of follow-up activities that today live in three Excel workbooks. This product replaces those workbooks with one web application where staff create a **ticket** per shipment, work through its **checklist**, record **costs** in multiple currencies, store **documents**, and issue **client-facing documents** (reports, invoices, packing lists) that go through approval before being emailed.

The prototype already demonstrates the full journey on mock data. This PRD defines the real product: persistent data, real authentication, real files, real PDFs and real email.

## 2. Problem

- Progress lives in spreadsheets, so no one has a live view of what is late or blocked.
- The same activity list is copied per shipment by hand and drifts from the master.
- Costs in different currencies (USD, AED) are calculated by hand, for example freight as a percentage of an invoice base.
- Client documents are produced ad hoc, with no approval trail and no version history.
- There is no audit trail of who did what and when.

## 3. Goals and non-goals

**Goals**

1. One system of record for Export and Import shipments, with per-shipment checklists generated from the existing workbooks.
2. Live visibility: dashboard, overdue and blocked tracking, per-employee task lists.
3. Accurate multi-currency cost capture with automatic freight (base × %) and per-currency totals.
4. Controlled client documents: draft, approve, version, email, with a full audit trail.
5. Role-based access enforced on the server.

**Non-goals (v1)**

- Currency conversion between currencies (totals are shown per currency).
- Accounting or ERP integration, customs-authority integrations, payment processing.
- Customer or supplier self-service portal.
- Mobile native apps (the web app is responsive).

## 4. Users and roles

| Role | Who | Can do |
|---|---|---|
| **Admin** | System owner | Everything: users, workflow configuration, Charge Core, Excel management, document approval, all departments |
| **Export Team** | Export executives | Export tickets: create, edit, update tasks, costs, documents, client documents, submit and send approved documents |
| **Import Team** | Import executives | Same, for Import tickets |
| **Management** | Directors, heads | Read-only across both departments; reports; approve or reject client documents; no ticket or task edits |

A user belongs to one role and one department scope. Admin and Management see both departments.

## 5. Scope: modules

1. Authentication and user management
2. Dashboard
3. Tickets (list, create, detail, edit)
4. Checklist (task) management
5. Costs
6. Documents (attachments)
7. Client Documents (generate, approve, email)
8. My Tasks
9. Reports and analytics
10. Workflow configuration (templates and versions)
11. Charge Core (master list of charge types)
12. Excel import and export
13. Notifications and activity history

## 6. Functional requirements

### 6.1 Authentication and users
- **FR-1** Email and password sign-in. One Sign in action. Sessions expire after inactivity.
- **FR-2** Admin can add, edit, deactivate and re-activate users, change role and department.
- **FR-3** Collapsible sidebar with a role-filtered menu. A profile menu at the bottom shows name, role and Sign out.

### 6.2 Dashboard
- **FR-10** KPI cards: total, export, import, open, in progress, completed, delayed, pending tasks, overdue tasks.
- **FR-11** Export vs Import volume, status breakdown, workflow completion per ticket (100% shown green), delayed or blocked list, upcoming arrivals, pending tasks, recent activity.
- **FR-12** Filters: date range, department, shipment type, status, assignee. All figures come from live data.

### 6.3 Tickets
- **FR-20** Ticket numbers are sequential per department and year: `EXP-2026-0001`, `IMP-2026-0001`. No gaps from concurrency collisions.
- **FR-21** All Tickets: search (ticket, PO, supplier or customer, reference), filters (department, workflow, priority, status, date), sorting, pagination.
- **FR-22** Export Management and Import Management pages show department KPIs and a filtered table. The Export table's order-reference column is labelled **SO**. Other tables label it **PO**.
- **FR-23** **Create Export ticket**: multi-step form (customer and order, shipment, freight, costs, assignment, attachments). Validation on required fields. Save as draft.
- **FR-24** **Create Import ticket**: choose one of five templates (Road DAP, Road Ex Works, Local Ex Works, Non-Food, Food), then a form whose sections vary by template. Save as draft.
- **FR-25** Ticket detail: header (number, department, workflow, party, PO or SO, status, priority, assignee, created, ETA), KPI cards (total, completed, in progress, pending, blocked, not applicable, overdue), overall progress, and tabs **Overview, Details, Costs, Documents, Client Documents, Comments & History**.
- **FR-26** Priority and ETA can be edited from the header. Every change is logged.
- **FR-27** Ticket status is **derived**, never typed in: see section 8.

### 6.4 Checklist (the Details tab)
- **FR-30** On creation, the system generates one task per activity of the chosen template version. The checklist is shown as **one combined table**, with no stage sub-headings. Each row shows a small grey stage tag (Food regulatory stages in green) for traceability.
- **FR-31** Columns: `#`, Activity, Assignee, Due date, Status, Actions (Upload), Files.
- **FR-32** Status and assignee are editable inline. Statuses: Not Started, In Progress, Blocked, Completed, Not Applicable.
- **FR-33** Blocked and Not Applicable require a reason. Completed records the completion date.
- **FR-34** Task drawer: status, reason, assignee, due date, remarks, comments, attachments (drag and drop or picker; PDF, XLSX, DOCX, JPG, PNG), full history.
- **FR-35** **Add item**: a user can add a checklist item manually (text, assignee, optional due date). It is appended to the end, flagged as manual, counts in progress and totals, and appears in history. It can be removed by an Admin or its creator while still Not Started.
- **FR-36** Clicking a file opens a preview: images and PDFs inline, other types as download.
- **FR-37** Conditional activities: depending on ticket answers (payment Advance or LC, FOB, DM barcode, direct shipment, stock shipment), non-applicable activities are created as **Not Applicable with an automatic reason**. They are never deleted.

### 6.5 Costs
- **FR-40** The Costs tab is a table with columns **Details, Base amount, %, Amount, Currency**, mirroring the Excel sheet.
- **FR-41** Details is chosen from Charge Core (Invoice amount, Freight, COO, Marine insurance, Other certificates, Other, plus any added by Admin).
- **FR-42** Each row has its own currency (USD, AED, EUR, INR, GBP and more).
- **FR-43** **Freight rows** take a base amount and a %. Amount = base × % ÷ 100, rounded to 2 decimals. New freight rows prefill the base from the ticket's invoice total in the same currency (editable).
- **FR-44** Other rows take a direct amount.
- **FR-45** **Totals by currency**: for every currency present, show Invoice amount, Charges and Total. There is no conversion between currencies in v1.
- **FR-46** Add and remove lines. Changes are logged.

### 6.6 Documents (attachments)
- **FR-50** Upload files from the device to a ticket or task, grouped by category, with preview and download. Files are stored durably (not browser memory).

### 6.7 Client Documents
- **FR-60** Document types follow the department. Export: Shipment Progress Report, Proforma Invoice, Commercial Invoice, Packing List. Import: Import Shipment Progress Report, Supplier Invoice Record, Purchase/Import Cost Statement, Import Shipment Summary.
- **FR-61** Creating a document pre-fills from the ticket. Missing data stays empty and is flagged "Information required"; nothing is invented.
- **FR-62** Editor with live A4 preview. Invoices: line total = qty × unit price, subtotal = sum, grand total = subtotal + charges − discount. No tax is applied unless tax is configured.
- **FR-63** Progress reports use real checklist data and exclude internal comments and blocking reasons.
- **FR-64** Real PDF download.
- **FR-65** Statuses: Draft → Pending Approval → Approved or Rejected → Sent. Admin and Management approve or reject (reason required on reject). Approved or Sent documents change only through a **new version**. Full version history and activity timeline.
- **FR-66** Email composer: To, CC, subject, body, generated PDF plus extra attachments, preview, save draft, confirmation before sending. Sending is allowed **only for Approved** documents, then sets status Sent and records recipient and time.
- **FR-67** Supplier-provided data (Supplier Invoice Record) is labelled separately from internally calculated data (Cost Statement).

### 6.8 My Tasks
- **FR-70** Tasks assigned to the signed-in user, grouped: Due today, Upcoming, Overdue, Blocked, Completed. Filters by ticket, department, priority, status. Quick-update drawer.

### 6.9 Reports
- **FR-80** Operational, department, employee and financial reports with filters (date, department, workflow, employee).
- **FR-81** Financial reports show Freight, Marine insurance, COO and Other certificates **per currency**.
- **FR-82** Real `.xlsx` downloads.

### 6.10 Workflow configuration (Admin)
- **FR-90** View the six templates. Add a step, edit display name (original Excel label is read-only), reorder, set mandatory or optional, set conditional rules, default team, due-date offset; activate or deactivate; **publish a new version**.
- **FR-91** A ticket keeps the template version it was created with. New tickets use the latest published version.

### 6.11 Charge Core
- **FR-100** Admin maintains the master list of charge types (code, name, category, department, calculation mode, optional default amount). Cost-line Details choices come from this list.

### 6.12 Excel
- **FR-110** Export: all tickets, export tickets, import tickets, workflow tasks, shipment costs, overdue tasks.
- **FR-111** Import of historical shipment records: upload, choose department and template, preview, map columns, validate with row-level errors, confirm. The three source workbooks are workflow *definitions* and are not imported as ticket history.

### 6.13 Notifications and history
- **FR-120** In-app notifications for assignment, blocked tasks, approvals requested and decided, and overdue items.
- **FR-121** Every create, update, status change and document action is written to an immutable activity history.

## 7. Workflow templates (source of truth: the Excel files)

| Template | Department | Activities |
|---|---|---|
| Standard Export | Export | 31 |
| Road, DAP Order | Import | 18 |
| Road, Ex Works Order | Import | 21 |
| Local, Ex Works Order | Import | 14 |
| Non-Food Shipment | Import | 38 |
| Food Shipment | Import | 60 |

Original activity labels are preserved verbatim for traceability. Blank or auto-named workbook columns are never turned into tasks. Food shipments show regulatory activities (Arabic label translation, DM barcode, health certificate, FIRS, PHE, IRS payment, approvals, inspection, sample testing, release) with a distinct treatment.

## 8. Business rules

1. **Progress** = completed applicable tasks ÷ total applicable tasks × 100. Not Applicable is excluded from the denominator. Manual items count.
2. **Ticket status** (derived): Completed when all applicable mandatory tasks are completed; otherwise Blocked if any applicable task is blocked; otherwise Delayed if past ETA; otherwise In Progress if any task has started; otherwise Pending.
3. **Closure**: a ticket cannot be closed while mandatory applicable tasks remain open. Enforced on the server.
4. **Overdue task**: not Completed or Not Applicable, and past its due date. Default due date = ticket creation date + step offset (configurable per step); manual items may set their own.
5. **Money**: stored as exact decimals, never floating point. Rounding: half-up, 2 decimals, applied per cost line.
6. **Client documents**: only Approved documents can be emailed. Editing an Approved or Sent document creates a new version.
7. **Template versions** are immutable once published.

## 9. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | List pages respond in under 1 s at 50k tickets; ticket detail under 1.5 s with 60+ tasks |
| Availability | 99.5% monthly during business hours (Sun to Thu and Mon to Fri coverage to be confirmed) |
| Security | See `SECURITY.md` |
| Audit | Every mutation logged with actor, time, before and after |
| Usability | Responsive from phone to desktop; keyboard accessible; WCAG 2.1 AA target |
| Data | Daily backups, point-in-time recovery, 7-year retention of shipment records (confirm with finance) |
| Browser support | Current Chrome, Edge, Safari, Firefox |

## 10. Success metrics

- 100% of new shipments are created and tracked in the system within 60 days of launch.
- Excel workbooks retired for tracking within 90 days.
- Overdue tasks visible in under 5 seconds from login.
- Zero client documents sent without approval.
- Cost totals match finance's manual calculation on a 20-ticket parallel run.

## 11. Release plan

- **v1.0 (MVP):** sections 6.1 to 6.9, 6.11 and 6.13, with PDF and email in live mode behind approval.
- **v1.1:** workflow configuration with publishing, Excel record import, advanced reports.
- **v2:** currency conversion with locked rates, customs and bank integrations, supplier or customer portal, in-app AI assistant.

## 12. Assumptions and open questions

| # | Question | Working assumption |
|---|---|---|
| Q1 | What exactly is **Charge Core**? | A master list of charge types feeding cost lines (implemented this way in the prototype). To be confirmed. |
| Q2 | Is **SO** a Sales Order number distinct from the customer PO? | Same field, different label on Export. If distinct, add a separate field. |
| Q3 | In the Excel costs sheet the second freight row shows 5% = 450; that implies a base of 9,000, not 5,000. Intended base? | Each freight row has its own base; users type it. |
| Q4 | Is currency conversion needed for reporting? | No for v1; per-currency totals only. |
| Q5 | Stage groupings and conditional-step mappings were proposed by us, not in the workbooks. | Admin-editable; confirm with the teams. |
| Q6 | Working days and holidays for due-date calculation? | Calendar days in v1. |
| Q7 | Which email domain and sender address for client email? | To be provided; verified sender required before live mode. |

## 13. Glossary

**DAP** Delivered at Place · **EXW** Ex Works · **BoE** Bill of Entry · **DO** Delivery Order · **GRR/GRN** Goods receipt · **LC** Letter of Credit · **PFI** Proforma Invoice · **COO** Certificate of Origin · **DM** Dubai Municipality · **FIRS/PHE/IRS** food-clearance systems named in the Food workflow · **SO** Sales Order.
