# BBIT Real Estate Partner ERP

Bright Bridge InfoTech Pvt. Ltd. Next.js 15 (App Router, TypeScript) · Tailwind · Prisma · PostgreSQL.
The design, schema and permission model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); operations and backups are in [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Status: All phases signed off (Final phase signed off 18 Dec 2026). Next: go-live checklist in docs/OPERATIONS.md

| Module | State |
|---|---|
| Authentication (sessions, lockout, password reset), Super Admin / Admin RBAC | ✅ |
| User Management | ✅ |
| Real Estate Developer Management (agreements, notes history, documents) | ✅ |
| Project Management (mandatory Maps location, verification, documents) | ✅ |
| Commission configuration (per project, versioned, immutable terms) | ✅ |
| Inventory (unit register, bulk series, bulk status, status history) | ✅ |
| Management dashboard foundation (live KPIs, filters, drill-down, charts) | ✅ |
| Audit Logs, Settings, Excel export | ✅ |
| Marketing & Campaigns (multi-project allocation, daily spend entry/import, CPL / cost per qualified / cost per visit) | ✅ 1B |
| Leads (CRM): one customer profile with many enquiries, capture with duplicate check, assignment, status workflow, append-only case history | ✅ 1B |
| Legacy workbook import (preview → commit, nothing inferred, duplicates flagged for review) and duplicate review | ✅ 1B |
| Dashboard: lead funnel, sources, team performance, marketing KPIs and campaign table | ✅ 1B |
| Follow-ups: daily worklist (due today, overdue, upcoming, unassigned, completed, missed), complete / postpone / missed / cancel / bulk reassign, next step after every interaction, reminders bell, employee report | ✅ 2 |
| Project matching: exact, close and nearby (distance) matches with starting price, developer, available units and last verification; share several projects, record each response; stale inventory needs explicit confirmation | ✅ 2 |
| Site visits: schedule (project, unit, coordinator), reschedule (linked history), outcome with interest, objections, preferred unit and a required next step, no-show / cancel, evidence upload; visit report (scheduled vs completed, project-wise, coordinator-wise, visit→booking, pending post-visit follow-ups) | ✅ 2 |
| Communication log and manual WhatsApp: template library (category, language, body, active), placeholders filled from the lead, wa.me link, outcome recorded in history; no WhatsApp API | ✅ 2 |
| Dashboard: follow-up and site-visit KPIs; follow-ups done and visits completed per employee | ✅ 2 |
| Bookings & sales: booking against an inventory unit (held as soon as it is recorded), developer confirmation, registration, cancellation with reason; commission from the project's rule in force on the booking date; only confirmed/registered bookings are sales and conversions | ✅ 3 |
| Commission receivables: expected, earned (trigger reached), invoiced, received and outstanding; invoices billing one or more bookings, receipts with reversal, ageing (not due / 0–30 / 31–60 / 61–90 / 90+), developer-wise and project-wise pending | ✅ 3 |
| Finance: operating expenses (category, payee, project/campaign allocation, bill, approval by someone other than the submitter), monthly category budgets vs actual, advertising budget vs spend, monthly financial report | ✅ 3 |
| Dashboard: sales overview and financial overview (every KPI links to its records), confirmed sales and sales value per employee | ✅ 3 |
| Reports & Analytics: 14 reports with filters, sorting, pagination, drill-down and Excel + PDF export | ✅ 3 |
| Meta Ads integration: encrypted credentials, switched on only by a Super Admin with a recorded approval after a passing connection test; link ERP campaigns to Meta campaigns; daily spend, impressions, reach, clicks and delivery status synced (synced days replace manual entries); sync history | ✅ 4 |
| Meta Lead Ads: signed webhook turns form submissions into enquiries (duplicate checks, repeat enquiries noted on the open lead), retry / dismiss queue, backfill of missed submissions | ✅ 4 |
| Automation (in the ERP, no paid messaging): auto-assign round robin, first-call follow-up, alerts for uncontacted leads, overdue follow-ups, agreement expiry, stale inventory and overdue invoices; daily Meta sync and Lead Ads safety net; in-app notifications and bell; run history | ✅ 4 |
| Advanced analytics: lead cohorts by month, speed to lead, campaign return (reports 15–17) and an analytics overview | ✅ 4 |
| WhatsApp provider API | Deferred (BBIT decision, Phase 4): manual wa.me sending and the communication log remain |
| Policy & Document Management: policies with drafts, published versions (wording fixed once published, one in force at a time), review dates, withdrawal and archive, attachments; a document register of every file in the ERP with title, reference and expiry date, filters and Excel export; document-expiry and policy-review alerts | ✅ Final |

### Open items (not in any phase yet)

- **Team message inbox** (requirement §17): no phase delivers it yet. It needs a scope decision.
- **WhatsApp provider API**: deferred by BBIT in Phase 4. Messages are still sent by hand through wa.me and recorded in the communication log.
- **Policy acknowledgements** (each user confirming they have read a version) are not built: the question was left open. Publishing is Super Admin only and Admins read; both can be changed in `src/lib/rbac.ts` if BBIT decides otherwise.
- **Connecting the real Meta account** needs BBIT's Meta app, a system-user token and the approval to be recorded in **Settings → Integrations** (see [docs/OPERATIONS.md](docs/OPERATIONS.md)). Until then the integration stays off and nothing is sent to or read from Meta.
- **Revenue and tax treatment** is a BBIT Finance decision. The system keeps booking value, expected commission, earned commission, invoiced (commission and tax shown separately) and cash received as separate figures. The monthly report's net figure is cash-based: commission received − ad spend − approved expenses. It is not an accounting P&L.

## Running locally (this Mac)

Node 22 is installed at `~/.local/node`. Add it to your PATH for the session:

```bash
export PATH=~/.local/node/bin:$PATH
```

1. Start the local PostgreSQL in its own terminal. It keeps running, and its data lives in `.pgdata/`.
   ```bash
   npm run db:start
   ```
2. Apply migrations (first run, or after pulling new ones):
   ```bash
   npx prisma migrate deploy
   ```
3. Build and start the app:
   ```bash
   npm run build && npm start
   ```
   Then open http://localhost:3000. For development with hot reload, use `npm run dev` instead.

The first Super Admin already exists. Its login is in `.local-credentials.txt`, which is git-ignored; change that password in **Settings** after signing in. On a fresh database, create the first Super Admin like this:

```bash
BOOTSTRAP_EMAIL=you@company.com BOOTSTRAP_NAME="Your Name" npx tsx --env-file=.env scripts/bootstrap-superadmin.ts
```

## Tests

```bash
npm test   # runs test:phase1a (40 checks), test:phase1b (39 checks), test:phase2 (37 checks), test:phase3 (26 checks), test:phase4 (33 checks) and test:final (18 checks)
```

The Phase 1A suite runs 40 checks against the real service layer and a scratch `bbit_erp_test` database, which it recreates on each run and never touches `bbit_erp`. It covers:

- authentication and lockout
- password reset
- role enforcement and last-Super-Admin guards
- validation
- duplicates
- inventory counts and status history
- commission versioning and booking-date resolution
- database-level immutability
- dashboard KPI accuracy
- IST date boundaries

The Phase 1B suite (39 checks) covers campaign validation and allocation, spend entry and import (no duplicate days, synced spend overriding manual), lead capture and dedupe, status and activity rules, append-only history, assignment, search, duplicate review, campaign metrics, the legacy import (preview, commit, nothing inferred) and the dashboard lead/marketing KPIs.

The Phase 2 suite (37 checks) covers follow-up scheduling and the one-pending-per-lead rule, complete/postpone/missed/cancel with next steps, IST day views, the employee report, closing a lead cancelling its open work, site visit schedule/reschedule/complete/no-show/cancel and the lead status moves they make, the visit report, size parsing, distance and match categories, sharing (live-for-CRM only, stale confirmation), responses never closing the lead, templates and placeholders, recording WhatsApp messages, the communication log, the dashboard follow-up/visit KPIs, legacy "next follow-up" dates becoming pending follow-ups, and the audit trail.

The Phase 3 suite (26 checks) covers booking permissions, the manual "Booked" status being blocked, create → confirm → register → cancel and what each does to the unit and lead, the commission rule chosen by booking date (versions never rewritten), the inventory guard, invoices (limits per booking, duplicate numbers, fixed amounts), receipts and reversal, ageing, cancelling an invoice releasing its bookings, expenses (no self-approval) and budgets, the monthly report, the dashboard sales/finance KPIs, all reports (sorting and totals; 17 since Phase 4), the Excel and PDF exports and the audit trail.

The Phase 4 suite (33 checks) runs against a local stand-in for the Meta Graph API (`META_GRAPH_BASE_URL`), so it never calls Meta. It covers credential encryption (tampering and a wrong key rejected), the automation account (cannot sign in, hidden, cannot be activated), Super-Admin-only settings, secrets never reaching the page, the test-then-approve gate, spend sync (pagination, ₹0 days, synced spend replacing manual, re-sync in place, PARTIAL when a link is missing, range checks, refused while off), sync history being undeletable, webhook signatures and the verify handshake, lead capture (source, campaign, project, extra answers, authored by BBIT Automation), duplicate deliveries, repeat enquiries, failed events with retry and dismiss, the backfill, every automation rule's permissions, round robin limited to new leads, first-call follow-ups without duplicates, notification dedupe and ownership, the run lock and lease takeover, the cron endpoint, and the three analytics reports.

The Final phase suite (18 checks) covers who may write, publish and read policies (drafts hidden from readers, including their attachments), draft v1 and codes, publishing with the default review date, the database fixing published wording (no edits, no going back to draft, one published and one draft per policy, no deletes), new versions copied from the wording in force with a required change note, superseding, discarding, review records, withdrawal and archiving, list counts and filters, the document register (what is listed, removed files, draft policy files hidden from readers, expiry views, developer/type/reference filters, summary counts), register details needing the record's edit right and being audited, the two alert rules with their dedupe, and the Excel exports.

## Demo records

The records whose names start with `DEMO` were created through the UI to verify the forms: one developer, three projects, 20 plots and one commission rule. A `Demo Admin` user was created the same way to check permissions. Phase 1B added the same way: campaign `CMP-0001`, two spend days, customers `CUS-00001` to `CUS-00004` and leads `LD-00001` to `LD-00007` (five of them from a synthetic DEMO workbook, import `IMP-0001`). `LD-00001`'s case history also holds repeated status changes made while testing. Phase 3 verification added booking `BK-00001` (LD-00003, plot P-04, confirmed), invoice `CI-0001` (number DEMO/BBIT/0001) with receipt `RC-00001`, and expense `EX-00001`, which is left awaiting approval by the other admin. Phase 2 verification added follow-up `FU-00001`, visits `SV-00001` (rescheduled) and `SV-00002`, WhatsApp template "DEMO Site visit reminder", and set DEMO Meadows Plots to Live for CRM. They are not production data. Archive the developer, projects and campaign, mark the DEMO leads Invalid, and deactivate the user before go-live. Leads and customers cannot be deleted by design.

The real legacy workbook (`Consolidated_Leads.xlsx`) has not been imported. Do it from **Leads → Import**: the preview shows the mapping, warnings and skipped rows before anything is saved.

## Key rules enforced by the database (not just the UI)

- Commission terms can't be updated or deleted. Revisions create new versions, and no two rule periods for the same project and unit type can overlap.
- Unit status history, developer notes and the audit log are append-only.
- CHECK constraints cover money, date order and the mandatory map location.
- Lead activities and assignments are append-only; leads and customers cannot be deleted. Customer mobiles are stored normalised (+country code) and unique.
- Follow-ups: at most one pending follow-up per lead (partial unique index); a closed follow-up always has a closing time; postpone counts are kept. Site visits: one open visit per lead and project; a completed visit must have its visit time; a reschedule links the old and new visits. Follow-ups, visits, project suggestions and templates cannot be deleted (triggers): they are cancelled, closed or deactivated instead.
- Bookings: one live (initiated, confirmed or registered) booking per unit; bookings are never deleted, only cancelled with a reason. The unit is held while the booking is live and released when it is cancelled.
- Commission invoices: amounts are fixed once saved; invoice numbers are unique (ignoring case); an invoice can't bill more than a booking's expected commission left to invoice. Receipts are never edited or deleted, only reversed with a reason; receipts can't exceed the invoice total.
- Expenses and budgets are never deleted; budget months are always the 1st of the month. An expense can't be approved by the person who submitted it.
- Spend: at most one entered (manual/import) row and one synced row per campaign per day; reports count the synced row when both exist, so spend is never double counted. A synced row always has its sync time.
- Integrations: a Meta campaign links to at most one ERP campaign; a Meta lead becomes at most one ERP lead (unique source + lead id); each webhook notification is stored once. Sync runs, automation runs and webhook events cannot be deleted. The automation account can never be active.
- Policies: policies and versions are never deleted; once a version is published its wording, number, dates and publisher are fixed (trigger), it can only be superseded or withdrawn, and only its review date can move. At most one published and one draft version per policy. Policy files exist only on a policy version.
