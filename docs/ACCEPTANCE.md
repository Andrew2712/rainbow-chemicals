# Tester walkthrough

Use synthetic shipment and client information. Start PostgreSQL, the web app, and Mailpit using the README. Open a second browser profile for Management so the two roles can work through approval independently.

| Step | Tester action | Expected result |
| --- | --- | --- |
| 1 | Sign in as Export. Open New shipment, choose Standard Export, fill a customer and SO, save the draft, and resume it. | Draft fields survive sign-out and sign-in. Creation allocates an EXP number and exactly 31 tasks. |
| 2 | Sign in as Import. Open Food Shipment, choose Advance, turn off DM barcode and direct shipment, and create the ticket. | Exactly 60 rows appear in Details. LC and non-applicable conditional rows have reasons. Regulatory stage tags appear in green. The Export ticket stays outside this account's scope. |
| 3 | Add a manual checklist item, assign it, set it to Blocked, enter a reason, and then mark it Completed. | Tasks appear under My tasks for the assignee. Progress, status, completion date, notifications and history reflect the edits. An outdated revision returns a conflict. |
| 4 | Add USD 5,000 Invoice amount, USD Freight at 10% of 5,000, then AED 100 Other. | USD invoice 5,000.00, charges 500.00, total 5,500.00. AED total 100.00. |
| 5 | Upload a test PDF to a task. Refresh, open Documents and download the file. | The category, task association and bytes persist. Another department cannot retrieve it. |
| 6 | Create a Proforma Invoice with line items, save the draft, open its PDF and submit for approval. | The PDF contains the saved version. The drafting user cannot approve it. |
| 7 | As Management, reject with a reason, then have Export revise and resubmit. Approve the revised version as Management. | Versions remain available. Management has review rights and read-only shipment access. |
| 8 | As Export, open the approved email, choose recipients, preview the PDF, save the draft, then confirm and send. Check Mailpit. | One sandbox message contains the approved PDF. Status becomes Sent after transport acceptance. A revision creates another Draft. |
| 9 | Download Tickets, Tasks, Costs and Overdue from Reports. Filter by department. | Excel opens the generated workbooks. Data respects the signed-in user's scope. |
| 10 | As Admin, edit a charge type, deactivate a test user, and issue a password setup link to another account. | Existing cost lines keep their original values. A disabled account loses access on its next request. The setup link works once. |
| 11 | Run the reminders job twice for overdue work. | One notification per overdue task, assignee and due date. |

For business sign-off, compare 20 actual shipments against Excel over the requested two-week parallel run. Record the reference, template, task count, exclusions, percentage, freight base, currency totals, expected result, actual result and owner. Obtain approval for the company document layouts and sender before using client email.

