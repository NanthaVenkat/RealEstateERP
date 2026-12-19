# BBIT Real Estate Partner ERP — Architecture & Design

Bright Bridge InfoTech Pvt. Ltd. · Design baseline v1.0 · 17 Dec 2026

Sources: the master development prompt and `BBIT_Real_Estate_ERP_Detailed_Requirements.docx` (v1.0).
Where they differ, the master prompt wins for the initial release. One example is roles: the initial release ships with two roles, Super Admin and Admin, and the permission model is built so that the roles listed in the document (Project Manager, Marketing, CRM, Sales, Finance, Read-only) can be added later without code changes.

---

## 1. Architecture

```
Browser (React, Next.js App Router, Tailwind)
   │  HTTPS, httpOnly session cookie
   ▼
Next.js server (Node runtime)
   ├─ middleware.ts          → redirects unauthenticated requests to /login (convenience only)
   ├─ Server Components      → read data via lib/services/*, which call requirePermission()
   ├─ Server Actions         → all mutations: Zod validate → requirePermission() → service → audit()
   └─ Route handlers /api/*  → file download/upload, CSV/Excel export
   ▼
Service layer (lib/services/*)  ← the only code that touches Prisma
   ▼
Prisma ORM → PostgreSQL (17 locally, 16+ in production)
File storage → STORAGE_DIR on disk (outside /public), streamed only through authenticated route
```

**Key rules**

| Concern | Decision |
|---|---|
| Authorisation | Every service function takes the session user and calls `requirePermission(user, module, action)`. Hiding UI is cosmetic; the server check is the control. |
| Sessions | Random 256-bit token in an `httpOnly; Secure; SameSite=Lax` cookie. Only the SHA-256 hash is stored in the `Session` table. Sessions expire after 12 h idle and are revoked on logout, deactivation or password change. |
| Passwords | bcrypt (cost 12). Minimum 10 chars. The account locks for 15 minutes after 5 failed logins. |
| Password reset | Single-use token (hash stored), 30 min expiry. Super Admin can also issue a reset link for a user. Email delivery is pluggable; in development the link is written to the server log. |
| Validation | Zod schemas are shared by forms (client hints) and server actions (authoritative). |
| Audit | `audit()` writes actor, action, entity, entity id, before/after JSON and IP inside the same DB transaction as the change. |
| IDs | Internal `cuid` primary keys. Human-readable codes (`DEV-0001`, `PRJ-0001`, `CR-0001`, …) come from a transactional `Counter` table. |
| Money | `Decimal(14,2)`, INR. Never floats. |
| Time | Stored as UTC `timestamptz`. Displayed in `Asia/Kolkata` through one formatter (`lib/format.ts`). Date-range filters are computed at IST day boundaries. |
| Deletion | Business records are archived (`isArchived`), never hard-deleted. History tables are append-only. |
| KPIs | Computed by SQL aggregates in `lib/services/dashboard.ts`. No stored summary numbers. Each KPI carries a `href` to its filtered list. |
| Files | Type allow-list (pdf, png, jpg, webp, docx, xlsx), 15 MB max, random storage key, original name kept in DB, served with `Content-Disposition` after a permission check. |
| Backups | Nightly `pg_dump -Fc`, 14 daily + 8 weekly copies kept, STORAGE_DIR synced alongside. A restore drill is documented in `docs/OPERATIONS.md`. |

## 2. Roles & permissions

Permissions are `module × action`, where the actions are `view, create, edit, delete, export, approve`. Roles map to permission sets in `lib/rbac.ts`. Adding a role means adding one map entry.

| Module | Super Admin | Admin |
|---|---|---|
| Dashboard (organisation-wide, all KPIs) | all | all |
| Developers, Projects, Inventory, Commission rules | all | all |
| Marketing, Leads, Follow-ups, Matching, Site visits | all | all |
| Bookings, Commission tracking, Finance, Reports | all | all |
| User management | all (manages Admins and Super Admins) | view only |
| Audit logs | view, export | none |
| Settings | all | view |
| Policies | all (write, publish, review, withdraw) | view, export (published versions only) |
| Document register | view, export; edit details where they can edit the file's record | same |

Data scope: both roles are **organisation-wide**. No query is filtered by owner or assignee unless the user picks that filter.

Guardrails:
- The last active Super Admin cannot be deactivated or demoted.
- Users cannot change their own role or deactivate themselves.

## 3. Modules, phases and dependencies

```
Phase 1A  Auth ─► Users ─► Developers ─► Projects ─► Inventory (units)
                                     └─► Commission rules (per project, versioned)
          Dashboard foundation (portfolio + inventory KPIs)
Phase 1B  Campaigns (→ Projects) ─► Spend ─► Customers/Leads (→ Campaign, Project, User) ─► Activity timeline
Phase 2   Matching (Leads × Projects × Units) · Follow-ups (→ Lead) · Site visits (→ Lead, Project, Unit) · Comms log
Phase 3   Bookings (→ Lead, Unit, CommissionRule) ─► Commission invoices ─► Receipts · Expenses · Financial dashboard
Phase 4   Meta Ads (→ Campaigns, Spend, Leads) · Lead Ads webhook · Automation rules ─► Notifications · Advanced analytics
          (WhatsApp provider API deferred by BBIT)
Final     Policies (versions) · Document register over all Documents (→ every owning record) · expiry / review alerts
```

The dashboard shows only live figures. Phase 4 adds no placeholder numbers: synced spend flows into the existing marketing KPIs, and integration status lives under Marketing → Meta Ads and Settings.

## 4. Data model

Phase 1A, 1B and 2 tables are fully defined in `prisma/schema.prisma`. Later-phase entities are listed here so their relationships are fixed now. Each is added by its own migration.

### Phase 1A
| Entity | Key fields | Relations / rules |
|---|---|---|
| User | name, email (unique), passwordHash, role, isActive, lockedUntil | creates/owns most records |
| Session, PasswordResetToken | tokenHash, expiresAt | → User |
| AuditLog | at, actor, action, entity, entityId, before, after, ip | append-only |
| Counter | name, value | code generation |
| Developer | code, companyName, contact, mobile, email, address, city, GST/reg, relationshipOwner, status, agreement dates | 1–N Projects, Notes, Documents |
| DeveloperNote | kind, body, author, at | append-only history; status changes logged here automatically |
| Project | code, projectCode, developer, name, type, category, address, locality, city, PIN, **mapsUrl (required)**, lat/lng, landmarks, totalUnits, description, price range, amenities[], RERA, dates, projectManager, status, visibility, verificationStatus, lastVerifiedAt | → Developer; 1–N Units, CommissionRules, Documents |
| Unit | unitNumber (unique per project), propertyType, tower, floor, BHK, areas, dimensions, facing, roadWidth, configuration, price, status | → Project; 1–N UnitStatusHistory |
| UnitStatusHistory | from, to, reason, changedBy, changedAt | append-only |
| CommissionRule | code, version, type (PERCENT/FIXED), rate/amount, applicablePropertyType, trigger, paymentTerms, dueDays, effectiveFrom/To, status | → Project. Rules are never edited. A revision creates version n+1 and closes the old rule (`effectiveTo`, `SUPERSEDED`). No two rule periods (active, superseded or ended) may overlap for the same project and unit type, so a booking date always resolves to exactly one rule; a type-specific rule overrides an "all units" rule. Enforced by PostgreSQL exclusion constraints and an immutability trigger. |
| Document | kind, fileName, mime, size, storageKey | → Developer / Project / CommissionRule (later Booking, Invoice, Expense) |

### Phase 1B
| Entity | Key fields | Relations / rules |
|---|---|---|
| Campaign | code, name, platform (Facebook/Instagram), placement, objective, owner, dates, approved/allocated budget (allocated ≤ approved), status (Draft/Scheduled/Live/Paused/Completed/Cancelled), spendAllocation | N–N Projects via CampaignProject |
| CampaignProject | allocationPct | allocation is explicit: UNALLOCATED (shared, shown as unallocated spend), EQUAL (chosen by the user) or PERCENT (each share set, total ≤ 100%) |
| CampaignSpend | spendDate, amount, impressions, reach, clicks, source (MANUAL/IMPORT/SYNC), enteredBy | partial unique indexes: one entered row and one synced row per campaign-day; reports use the synced row when present, so spend is never double counted |
| Customer | code, name, mobile (normalised E.164, unique, CHECK), alt mobile, email, city | 1 customer → N Leads/enquiries; cannot be deleted |
| Lead | code, customer, receivedAt, source, campaign, developer, project, requirement fields, assignee, priority, status, stage stamps (contacted/qualified/visitScheduled/visited/booked), closeReason, legacyData, importBatch | one open enquiry per customer + project; rejecting one project never closes the customer's other enquiries; cannot be deleted |
| LeadAssignment | from, to, by, note, at | append-only ownership history |
| LeadActivity | type (calls, WhatsApp, email, meeting, note, project/brochure/price shared, negotiation, status change, assignment, lead created, legacy note), callOutcome, project, body, statusFrom/To, author, source, occurredAt | append-only timeline (trigger) |
| ImportBatch | code, file (original kept), sheet, mapping, rows, counts, status (PREVIEW/COMMITTED/CANCELLED), result | legacy workbook migration; nothing is inferred (no visit, booking or project guesses) |
| DuplicateCandidate | lead, otherLead, customer, reason, status (OPEN/CONFIRMED/DISMISSED), resolvedBy | flagged at capture or import; never merged automatically |

### Phase 2
| Entity | Key fields | Relations / rules |
|---|---|---|
| FollowUp | code (FU-), lead, assignee, dueAt, channel, action, status (PENDING/COMPLETED/MISSED/CANCELLED), postponeCount, outcome, closedAt/By, siteVisit | One pending follow-up per lead (partial unique index). Due today, upcoming, overdue and unassigned are derived on IST days, not stored. Completing one can create the next in the same transaction. Closing a lead cancels its pending follow-up and scheduled visits. Legacy "next follow-up" dates on open imported leads become pending follow-ups. |
| SiteVisit | code (SV-), lead, project, unit, scheduledAt, coordinator, status (SCHEDULED/COMPLETED/RESCHEDULED/CANCELLED/NO_SHOW), visitedAt, feedback, objections, preferredUnit, interestLevel, evidenceNote, closeReason, rescheduledFrom | One open visit per lead + project. A reschedule closes the old visit as RESCHEDULED and links the new one. Completing requires a next step (post-visit follow-up linked by siteVisitId). No-show only after the scheduled time. Lead status moves to Site Visit Scheduled/Completed; cancelling the last open visit releases it to Follow-up. Evidence uses Document (VISIT_EVIDENCE). |
| ProjectSuggestion | lead + project (unique), matchType (EXACT/CLOSE/NEARBY/OTHER), distanceKm, availableUnits, priceFrom, lastVerifiedAt, staleConfirmed, channel, shareCount, response (AWAITING/INTERESTED/NEEDS_INFO/VISIT_REQUESTED/NOT_INTERESTED), responseNote | Snapshot of what was shared and when. Only live-for-CRM projects can be shared; inventory older than 30 days needs explicit confirmation. Not interested needs a reason and never closes the lead. |
| WhatsAppTemplate | name (unique), category, language, body, isActive | Placeholders limited to a fixed list; inactive templates cannot be used. Messages are sent by hand through wa.me and recorded as a LeadActivity with templateId and messageOutcome. |

Matching scores each criterion (type, budget ±15%, location, configuration/size, availability) as match, close, miss or unknown. Any miss excludes the project; a location within the radius but outside the area is NEARBY; all matches is EXACT; otherwise CLOSE. Distance is straight-line (haversine) from a pin, or from the centroid of mapped projects in the preferred area.

### Phase 3
| Entity | Key fields | Relations / rules |
|---|---|---|
| Booking | code (BK-), lead, project, unit, bookingDate, saleValue, bookingAmount, paymentDate, developerRef, status (INITIATED/CONFIRMED/REGISTERED/CANCELLED), commissionRule, expectedCommission, triggerDate, agreementDate, registrationDate, cancelReason | Recording a booking holds the unit (ON_HOLD) in the same transaction. Confirming needs a developer reference or booking proof, resolves the project's rule in force on the booking date for the unit type, stores the expected commission, sets the unit to BOOKED and the lead to Booked. Registering sets the unit to SOLD. Cancelling releases the unit and reopens the lead, and is blocked while live invoices bill the booking. Only CONFIRMED and REGISTERED are sales and conversions; cancelled bookings stay in history. One live booking per unit (partial unique index); no deletes (trigger). The lead status Booked can only be set by a booking. |
| CommissionInvoice, CommissionInvoiceLine | code (CI-), invoiceNumber (unique, case-insensitive), project, developer, invoiceDate, dueDate (default: the rule's payment terms), amount, taxAmount, totalAmount, amountReceived, status (ISSUED/PARTIALLY_PAID/PAID/CANCELLED) / booking, amount | One project per invoice. A line can bill a booking only once its trigger date is reached and only up to what is left to invoice. Amounts are fixed (trigger); cancelling needs a reason and no receipts, and frees the bookings to be billed again. Overdue is derived from the due date, not stored. |
| CommissionReceipt | code (RC-), invoice, amount, receivedDate, mode, reference, reversedAt/By, reverseReason | Reverse-only (trigger); amountReceived and status are recalculated in the same transaction under a row lock. |
| ExpenseCategory | name (unique), isActive | Eight standard categories seeded; deactivated, never deleted. |
| ExpenseBudget | category, month (1st of month), amount | One per category per month. |
| Expense | code (EX-), expenseDate, category, amount, payee, description, paymentMode, reference, project, campaign, status (SUBMITTED/APPROVED/REJECTED/WITHDRAWN), submittedBy, decidedBy, decisionNote | Only APPROVED expenses count. The submitter can't decide their own expense. Editable only while SUBMITTED. No deletes. Bills use Document (EXPENSE_BILL). |

Documents gained bookingId, invoiceId, receiptId and expenseId, with kinds BOOKING_PROOF, INVOICE, PAYMENT_PROOF and EXPENSE_BILL.

Commission figures are kept apart and never merged into one "revenue" number: booking (sale) value, expected commission (confirmed sales), earned (trigger reached), invoiced (commission, with tax separate), received (cash) and outstanding (invoiced total − received). Ageing buckets outstanding by days past due: not due, 0–30, 31–60, 61–90, 90+.

The monthly financial report shows, per month: bookings and sales value, expected commission, commission invoiced and received, ad spend (synced spend preferred over entered), approved operating expenses, net cash (received − ad spend − expenses) and outstanding at month end.

### Phase 4
| Entity | Key fields | Relations / rules |
|---|---|---|
| Integration | kind (META_ADS), enabled, config (ad account, API version, page IDs, Lead Ads on/off, daily sync hour, days re-synced), secrets (AES-256-GCM, key INTEGRATION_SECRET_KEY), approvalNote / approvedAt / approvedBy, accountName, currency, timezone, last test result | One row per provider. Credentials are never sent to the browser (masked). Switching on needs a passing test, an INR account, the app secret if Lead Ads is on, and a written approval. Changing the account or token switches it off until it is tested again. Super Admin only. |
| SyncRun | kind (META_SPEND / META_LEADS), trigger (MANUAL / SCHEDULED), status (RUNNING / SUCCESS / PARTIAL / FAILED), range, rowsRead, rowsWritten, summary, error, startedBy | Append-only history (no deletes). |
| Campaign (Phase 4 fields) | externalId (Meta campaign id, unique), externalName, externalStatus, externalSyncedAt | Link set from Marketing → Meta Ads or the campaign form. |
| CampaignSpend (Phase 4 fields) | platformLeads, syncedAt | A SYNC row must carry syncedAt (CHECK). Every day of a linked campaign's run in the synced range gets a SYNC row, ₹0 when Meta reports nothing, so synced days fully replace manual entries. Leads, qualified and bookings always come from ERP records; Meta's lead count is stored for comparison only. |
| Lead (Phase 4 fields) | externalSource, externalId | Unique together; both or neither (CHECK). Set for leads captured from Meta Lead Ads. |
| WebhookEvent | provider, kind, externalId (unique together), payload, data (the fetched lead), status (RECEIVED / PROCESSED / IGNORED / FAILED), attempts, error, result, lead | Stored before processing so nothing is lost; never deleted. Failed events are retried by the safety-net rule (up to 5 attempts within 7 days) or by hand, or dismissed with a reason (audited). |
| Notification | user, kind, title, body, href, dedupeKey (unique per user), readAt | Raised by automation rules; each item once per user. Users see and mark only their own. Opening one goes only to an in-app path. |
| AutomationRule | key, enabled, params, state (e.g. round-robin position), enabledAt | Defaults live in code (`RULES` in `src/lib/services/automation.ts`); a row exists once a Super Admin saves the rule. Lead rules act only on leads created after enabledAt. |
| AutomationRun | rule, trigger (MANUAL / SCHEDULED / WEBHOOK = new lead), status, checked, actions, summary, error | Append-only. |
| JobLock | name, lockedUntil, holder | Lease lock: one automation sweep at a time across processes; a crashed holder's lease expires. Lead rules also take a per-rule lock shared with the instant new-lead path. |
| User (Phase 4 field) | isSystem | The built-in "BBIT Automation" account authors what automation and Lead Ads do. It is inactive with an unusable password (CHECK), hidden from user lists and cannot sign in. |

Lead Ads flow: Meta POSTs to `/api/webhooks/meta` → the X-Hub-Signature-256 HMAC is checked against the app secret (constant time) → each leadgen change is stored as a WebhookEvent → the lead is fetched from the Graph API with the token → mapped (name, phone, email, city; other answers into a note; source Instagram or Facebook from the platform; campaign by Meta id; project when the campaign promotes one project) → captured through the normal lead service with its duplicate checks. A person who already has an open enquiry for the same project gets a "repeat enquiry" note on that lead instead. The endpoint always answers 200 after storing, so Meta never disables the subscription.

Scheduling: the app runs the sweep itself every 15 minutes (`src/instrumentation.ts`, `AUTOMATION_INTERVAL_MINUTES`, off with `AUTOMATION_SCHEDULER=off`). An external cron can call `POST /api/cron/automations` with `Authorization: Bearer $CRON_SECRET` instead or as well; the lock makes overlapping calls harmless. New leads get the lead rules immediately after capture.

### Final phase
| Entity | Key fields | Relations / rules |
|---|---|---|
| Policy | code (POL-), title, category, description, owner, reviewIntervalMonths, isArchived | Never deleted. Archiving needs no version in force and no open draft. |
| PolicyVersion | policy, version, status (DRAFT / PUBLISHED / SUPERSEDED / WITHDRAWN / DISCARDED), body, changeNote, effectiveFrom, reviewDue, publishedAt/By, closedAt/By, closeReason | One published and one draft per policy (partial unique indexes). Publishing supersedes the previous version in the same transaction. A change note is required from v2. After publishing, the wording, number, dates and publisher are fixed by a trigger; only PUBLISHED → SUPERSEDED / WITHDRAWN moves are allowed and only the published version's review date can change ("record review"). Drafts and discarded versions are visible only to policy editors. |
| Document (Final fields) | policyVersion, title, reference, expiryDate, registerUpdatedAt/By | Kind POLICY if and only if the file is on a policy version (CHECK). Policy files can be added or removed only while the version is a draft. Register details need edit permission on the module that owns the file. |

The document register is a view over the existing Document table, not a second store: each file still belongs to one record, and the register lists only files whose record's module the user can view. Expiry dates are entered per file; for developer agreements the developer's agreement expiry is shown as a hint but not copied, because a file is not necessarily the current agreement.

Open decisions:
- Policy acknowledgements (read-and-confirm per user) and who may publish (now Super Admin only) were left open by BBIT.
- WhatsApp provider API: deferred by BBIT. Manual wa.me sending and the communication log stay.
- Revenue recognition and tax (GST) treatment belong to BBIT Finance. Until they decide, the system records tax on invoices separately and reports cash, not accounting profit.
- The team message inbox (requirement §17) is not scheduled in any phase.

## 5. Navigation

Sidebar order, as specified:

1. Dashboard · 2. Real Estate Developers · 3. Projects · 4. Marketing & Campaigns · 5. Leads (CRM) · 6. Follow-ups · 7. Project Matching · 8. Site Visits · 9. Bookings & Sales · 10. Commission · 11. Finance & Expenses · 12. Reports · 13. Users · 14. Audit Logs · 15. Settings · 16. Policy & Documents · 17. Inventory

Items the user's role cannot view are hidden, and their routes also return 403. Every module is built; there are no placeholder screens.

## 6. Dashboard

The global filter bar (date presets, custom range, developer, project, location, campaign, source, employee, lead status) is stored in the URL query string, so every view is shareable and every KPI link carries the filters through.

Phase 1B adds lead KPIs (received, today, fresh, unassigned open, contacted, qualified, booked, dropped, conversion), a lead funnel by stage, leads by source, current status, team performance per employee, and marketing KPIs (live/paused/ended campaigns, approved and remaining budget, spend in period, campaign leads, CPL, cost per qualified lead, cost per site visit) with a campaign performance table. A stage counts when its timestamp is set or the lead's current status is at or beyond it.

Phase 3 adds a sales overview (confirmed sales, sales value, expected commission, awaiting confirmation, cancelled, conversion; sales value by project and by developer) and a financial overview (commission received, invoiced, outstanding, overdue, earned not invoiced, ad spend, approved expenses, net cash; ageing chips). Every KPI links to the records behind it. Team performance counts confirmed sales by booking date and adds sales value.

Phase 2 adds follow-ups due today, overdue and unassigned (as of now), follow-ups completed and missed, site visits scheduled, completed, cancelled/no-show and upcoming, visit→booking conversion and pending post-visit follow-ups. Team performance gains follow-ups done and visits completed. The employee filter means the follow-up owner or visit coordinator.

Phase 1A KPIs: total and active developers, total and active projects, and units total/available/on hold/booked/sold/withdrawn. Charts show inventory by project, inventory by property type, projects by city, and developers by onboarding status.

### Reports & Analytics

The 17 reports are defined in `src/lib/reports/registry.ts`. Each one lists its columns, filters, totals and drill-down links, and builds its rows from the same services as the module screens, so its figures match theirs. The reports are: Developer portfolio, Project performance, Inventory availability, Campaign performance, Advertising spend, Lead funnel, Lead source performance, Employee lead performance, Follow-up performance, Site visit performance, Booking & sales, Commission receivables, Expenses, Monthly financial report, and (Phase 4, "Advanced analytics") Lead cohorts by month, Speed to lead and Campaign return.

Phase 4 analytics definitions: a **cohort** is the leads received in an IST month, followed to today (contacted, qualified, visited, sold = has a confirmed or registered booking; median days from enquiry to first sale). **Speed to lead** is the time from receipt to the first call, WhatsApp, email or meeting recorded by a person (system notes and legacy-imported leads excluded). **Campaign return** compares spend in the period (synced preferred over entered) with the confirmed sales, sales value and expected commission of the campaign's leads received in the period; the analytics overview (`/reports/analytics`) summarises all three.

On screen, a report sorts by any column (in the URL), shows 25 rows a page with a totals row for the whole result, and links each row to its records. Excel (`/api/reports/[key]?format=xlsx`) has every row, with numbers stored as numbers. PDF (A4 landscape) repeats the header row on each page, adds page numbers and stops at 5,000 rows. Both carry the applied filters and are permission-checked (reports.export) and audited (EXPORT).

## 7. Code layout

```
bbit-erp/
  prisma/schema.prisma, migrations/, seed.ts (dev-only demo data, guarded by NODE_ENV and flag)
  src/app/(auth)/login, forgot-password, reset-password
  src/app/(app)/layout.tsx (sidebar shell) and one folder per module
  src/app/api/files/[id], api/export/[report] (list exports), api/reports/[key] (report Excel/PDF)
  src/app/api/webhooks/meta (Lead Ads, public but signed), api/cron/automations (public, bearer secret)
  src/instrumentation.ts, src/lib/scheduler.ts   built-in automation scheduler
  src/lib/integrations/graph.ts, secrets.ts, system-actor.ts
  src/lib/reports/registry.ts  the 17 reports: columns, filters, data, totals, drill-down links
  src/components/ui/*        reusable primitives (Button, Input, Select, Dialog, Table, Badge, Card…)
  src/components/*           DataTable, KpiCard, FilterBar, ConfirmDialog, EmptyState, PageHeader
  src/lib/auth.ts, rbac.ts, audit.ts, db.ts, format.ts, codes.ts, storage.ts, validation/*
  src/lib/services/*         users, developers, projects, units, commission, dashboard, bookings, receivables, expenses, finance, integrations, meta-ads, automation, notifications, analytics, policies, document-register
  docs/ARCHITECTURE.md, OPERATIONS.md
```

**No shared `loading.tsx` under `(app)`.** In the production build, a route-group loading boundary stopped React from committing in-place updates: after a server action or `router.refresh()` the data was saved but the page kept showing the old content. Pages render without a segment loading skeleton; forms show their own pending state (`ActionForm`). Re-test refresh after a save before adding a loading boundary back.

## 8. Definition of done per phase

- Every form validates on the server.
- Every mutation is audited.
- Every list paginates and searches.
- An automated test script exercises permissions (Admin blocked from Super-Admin-only actions), relational integrity (FKs, unique constraints) and the key business rules. For Phase 1A those rules are: unit status history, booked units never counted as available, and commission versioning with no overlaps.
