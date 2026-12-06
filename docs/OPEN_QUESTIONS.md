# Decisions for acceptance testing

| PRD question | Implemented assumption | Acceptance owner |
| --- | --- | --- |
| Q1 Charge Core | The administrator maintains charge definitions. Each recorded line snapshots its name, category and calculated amount. | Finance |
| Q2 SO and PO | One order reference. The export department view calls it SO. | Export lead |
| Q3 Freight | Each percentage line has an editable base. The form suggests the sum of invoices in the selected currency. | Finance |
| Q4 FX | Currency totals remain separate. A document uses one chosen currency. | Finance |
| Q5 Stages and conditions | Six ordered workbook header sets and stage sizes from the prototype. Confirm the condition positions with both teams, particularly the single stock-gated marker. | Department leads |
| Q6 Calendar | Initial due dates use two calendar days. Date comparisons and annual numbering use UTC. | Operations |
| Q7 Sender | Environment-owned verified sender, sandbox delivery by default. | IT |

The seed contains workbook headers only. These came from Export.xlsx, import flow excel ex works (1).xlsx, and IMPORT WORK FLOW EXCEL 2026.xlsx. Stage captions and conditional positions came from the matching Rainbow Chemicals prototype. The UI uses the supplied Rainbow Chemicals logo. Management should supply the approved letterhead and document terms.

The approved workflow configuration extension adds workbook imports and version publishing. Historical shipment record import and advanced reports remain future work.

The migration keeps published versions in the existing immutable templates table, adds separate draft and import tables, and treats an older published snapshot as retired once a newer one exists. New activity defaults stay at two days unless an Admin edits the offset. A default team uses the selected shipment assignee when they belong to that team. Otherwise it uses the first active account by name in the allowed team and falls back to the shipment assignee if the team has no active member.

