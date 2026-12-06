# SECURITY

This application holds commercial and financial shipment data and sends documents to clients. The goal is to prevent unauthorised access, unauthorised document release and silent data change.

## 1. Principles

1. **Server-side authorisation on every action.** UI hiding is cosmetic.
2. **Least privilege** for users, database roles and cloud credentials.
3. **Everything is auditable.** Who did what, when, from where.
4. **Safe by default.** Email is off or sandboxed outside production. Files are private. Secrets are never in code.
5. **Defence in depth.** Validation, authorisation, database constraints and monitoring each catch different failures.

## 2. Authentication

| Item | Decision |
|---|---|
| Method | Email and password via Auth.js credentials, database sessions |
| Password hashing | argon2id with per-user salt |
| Password policy | Minimum 12 characters, breach-list check, no forced rotation without cause |
| Lockout | 5 failed attempts then 15-minute lock; generic error messages (no user enumeration) |
| Sessions | HttpOnly, Secure, SameSite=Lax cookies; 8-hour idle timeout, 24-hour absolute; rotate on sign-in; invalidate on password change and deactivation |
| Admin accounts | MFA (TOTP) required in v1.1; until then, restrict to named people and monitor |
| Seed or demo accounts | Never created in production; the seed refuses to run when `NODE_ENV=production` |
| Account provisioning | Admin creates users; users set their password via a one-time, expiring link |

## 3. Authorisation (RBAC with department scope)

Single permission map in `server/domain/permissions`. Every server action and route handler calls `can(user, action, resource)` before doing anything.

| Action | Admin | Export Team | Import Team | Management |
|---|:-:|:-:|:-:|:-:|
| View tickets | all | Export | Import | all |
| Create / edit ticket | ✓ | Export | Import | ✗ |
| Update task (own or department) | ✓ | Export | Import | ✗ |
| Add / remove checklist item | ✓ | Export | Import | ✗ |
| Edit costs | ✓ | Export | Import | ✗ |
| Upload / download attachments | ✓ | Export | Import | download only |
| Create / edit client document | ✓ | Export | Import | ✗ |
| Approve / reject document | ✓ | ✗ | ✗ | ✓ |
| Send approved document | ✓ | Export | Import | ✗ |
| Reports | all | Export | Import | all |
| Users, workflow config, Charge Core, Excel import, settings | ✓ | ✗ | ✗ | ✗ |

Rules:
- Department scope is enforced in queries (`WHERE department_id = …`), not only in checks, so a crafted ID cannot reach another department's data (**IDOR protection**).
- Users cannot approve their own documents.
- Role changes take effect on the next request (sessions store the user ID, not a cached role).
- Denials are logged.

## 4. Input handling

- Zod validation on every server action and route handler; reject unknown fields.
- Prisma parameterised queries only; no string-built SQL. Any raw SQL (the trigram search and the reports) uses tagged, parameterised templates.
- Output is escaped by React. No `dangerouslySetInnerHTML` except through a reviewed sanitiser for rich text, if ever added.
- Free-text fields that reach PDFs or emails (remarks, terms) are length-limited and rendered as text, never as markup.
- Excel import: cell values are treated as data; leading `= + - @` are neutralised on export to prevent spreadsheet formula injection.
- Money and percentage inputs are parsed as decimals with range limits.

## 5. File uploads

| Control | Detail |
|---|---|
| Allow-list | PDF, XLSX, DOCX, JPG, PNG only |
| Verification | Check magic bytes, not just extension or declared MIME |
| Size | 15 MB per file, 20 files per request |
| Storage | Private bucket; random keys; original name stored as metadata only |
| Download | Short-lived signed URLs (5 minutes) issued after an authorisation check; `Content-Disposition: attachment` except for images and PDFs previewed inline with `X-Content-Type-Options: nosniff` |
| Malware | Scan on upload (ClamAV service or a managed scanning API); quarantine on detection |
| SVG, HTML, executables | Rejected |
| Cleanup | Orphaned objects removed by a scheduled job |

## 6. Email safety

- `EMAIL_MODE` = `sandbox` (Mailpit) by default in every non-production environment. Staging sends only to an allow-listed set of addresses.
- Production sending requires: verified sending domain with SPF, DKIM and DMARC; document status **APPROVED**; an explicit confirmation step; a stored `document_emails` record.
- Recipients are validated, capped (for example 10 per email), and logged. Header injection is prevented by never placing user text in headers unescaped.
- Failed sends do not mark a document as Sent.

## 7. Web application hardening

- HTTPS only with HSTS. Security headers: strict **CSP** (no inline scripts except nonce), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'`.
- CSRF: Next.js server actions with origin checking and SameSite cookies; non-action POST routes require a CSRF token.
- Rate limiting on sign-in, password reset, file upload, email send and report export (per IP and per user).
- CORS: same-origin only. The cron endpoints accept only a secret header plus a platform-signed request.
- Dependency hygiene: lockfile, Dependabot, `pnpm audit` in CI, pinned versions for build tools, no unreviewed postinstall scripts.

## 8. Secrets and configuration

- Secrets live in the host's secret store (Vercel environment variables), never in the repository. `.env.example` has placeholders only.
- Separate credentials per environment. Rotate on staff change and at least yearly.
- Database user for the app has no DDL rights; migrations run with a separate role in CI.
- `activity_logs` and `client_document_versions` have INSERT and SELECT only for the app role.

## 9. Data protection and privacy

- Data classification: business-confidential (prices, suppliers, customers), personal (staff names, emails, contacts at customers and suppliers).
- Minimise personal data collected; staff IP addresses kept only in audit logs.
- Encryption in transit (TLS 1.2+) and at rest (Neon and bucket encryption).
- Backups encrypted, access-restricted, restore-tested quarterly.
- Confirm applicable data-protection obligations for the countries involved (UAE and any customer or supplier jurisdictions) with legal counsel before go-live; log retention and deletion processes follow that advice.

## 10. Audit and monitoring

- Immutable `activity_logs` for ticket, task, cost, document, user and configuration changes (actor, entity, before, after, time, IP).
- Alerts: repeated failed sign-ins, role changes, mass export, document sent, permission-denied spikes, cron failure, error-rate spike.
- Admin audit view with filters; export on request.
- Logs never contain passwords, tokens, or full document bodies.

## 11. Threat model (summary)

| Threat | Example | Mitigation |
|---|---|---|
| Spoofing | Credential stuffing | Lockout, rate limit, breach-list check, MFA for Admin |
| Tampering | User edits another department's ticket by changing an ID | Department-scoped queries, server RBAC, audit |
| Repudiation | "I never approved that" | Immutable log with actor and time |
| Information disclosure | Guessable file URLs | Private bucket, signed URLs, random keys |
| Information disclosure | Client document sent to the wrong party | Approval gate, confirmation step, recipient log, staging allow-list |
| Denial of service | Huge upload or report loop | Size limits, rate limits, pagination, timeouts |
| Elevation of privilege | Management edits tasks | Central permission map, tests for every denied path |
| Injection | Formula or markup in remarks | Escaping, text-only rendering, formula neutralisation |
| Supply chain | Malicious package | Audit, lockfile, review, minimal dependencies |

## 12. Security testing

- Unit tests on the permission map (every role × action × department).
- E2E tests that call server actions directly as the wrong role and expect denial.
- Automated: ESLint security rules, `pnpm audit`, secret scanning, container or dependency scan in CI, OWASP ZAP baseline against staging.
- Before launch: external penetration test or at minimum an internal review against the OWASP ASVS Level 2 checklist.

## 13. Incident response

1. Detect (alerts, user report) and open an incident with a timestamp.
2. Contain: disable the affected account or key, rotate secrets, switch `EMAIL_MODE` to sandbox if needed.
3. Assess scope from audit logs.
4. Notify affected parties and authorities as required.
5. Recover, then write a post-incident review with corrective actions.

Contact list, on-call owner and escalation path are filled in before launch.

## 14. Pre-launch checklist

- [ ] No demo users or seed data in production
- [ ] Admin MFA enabled (or compensating control documented)
- [ ] CSP, HSTS and headers verified
- [ ] File scanning active
- [ ] Email domain verified (SPF, DKIM, DMARC) and `EMAIL_MODE=live` approved
- [ ] Backups and restore tested
- [ ] Permission-matrix tests green
- [ ] Penetration test findings closed or accepted
