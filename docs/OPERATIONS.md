# Operations

## Environments
| | Local (this Mac) | Production (recommended) |
|---|---|---|
| Database | `npm run db:start` (embedded PostgreSQL 17, data in `.pgdata/`) | Managed PostgreSQL 16+ (AWS RDS / Azure / GCP / Neon) with automated backups and point-in-time recovery |
| Files | `STORAGE_DIR=./storage` | Encrypted volume or S3-compatible bucket (swap `src/lib/storage.ts`) |
| App | `npm run dev` / `npm start` | `npm run build && npm start` behind HTTPS (cookies are `Secure` when `NODE_ENV=production`) |

Required environment variables are `DATABASE_URL`, `STORAGE_DIR` and `APP_URL`, which is used in password-reset links and the Meta webhook address.

Phase 4 adds:

| Variable | Purpose |
|---|---|
| `INTEGRATION_SECRET_KEY` | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts integration credentials. **Back it up with the database backups, but stored separately.** If it is lost, the credentials must be entered again; if it leaks, rotate it and re-enter them. |
| `CRON_SECRET` | Optional, at least 32 characters. Enables `POST /api/cron/automations` for an external scheduler; without it the endpoint returns 404. |
| `AUTOMATION_SCHEDULER` | `off` disables the built-in 15-minute scheduler (for example when an external cron is used, or on extra app instances). |
| `AUTOMATION_INTERVAL_MINUTES` | Built-in scheduler interval, 1–60 (default 15). |
| `META_GRAPH_BASE_URL` | Tests only. Leave unset in production. |

## Meta Ads setup (one-time, BBIT)
Connecting the real account is a business decision recorded in the app; nothing is read from Meta until a Super Admin switches it on.
1. In Meta Business Manager, create (or use) a Meta app of type Business and a **system user** with access to the ad account and the Facebook Page(s) that own the lead forms.
2. Generate a long-lived system-user token with **ads_read**, and for Lead Ads also **leads_retrieval**, **pages_show_list**, **pages_read_engagement**, **pages_manage_ads** and **pages_manage_metadata**. Use a token that does not depend on one person's login.
3. In **Settings → Integrations**, enter the ad account ID, the token, the Page IDs and (for Lead Ads) the app secret from the app's Settings → Basic. Save, then **Test connection**. The account must bill in INR.
4. **Switch on** and record who approved the access and any cost.
5. Lead Ads: in the Meta app add **Webhooks → Page**, callback URL `https://<APP_URL>/api/webhooks/meta`, the verify token shown on the Integrations page, and subscribe to the **leadgen** field. Then subscribe each Page to the app (`POST /{page-id}/subscribed_apps?subscribed_fields=leadgen` with a page token). The app must be in Live mode to receive real leads.
6. In **Marketing → Meta Ads**, link each ERP campaign to its Meta campaign, then **Sync spend now** once for the history you want (up to 93 days at a time).

If the token is revoked or expires, the daily sync fails, the run shows the Meta error and the automation recipients are notified. Lead notifications that fail are kept and retried; they never block the webhook.

## Automation
Rules are switched on in **Settings → Automation** (Super Admin). They run every 15 minutes in the app process and act as "BBIT Automation". With several app instances, either leave the scheduler on everywhere (the database lock lets one run at a time) or set `AUTOMATION_SCHEDULER=off` and call the cron endpoint:
```
*/15 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://<APP_URL>/api/cron/automations
```

## Deploying a new version
1. `npx prisma migrate deploy` (never `migrate dev` or `reset` against production)
2. `npm run build && npm start`

## Backups
- **Database:** nightly `pg_dump -Fc "$DATABASE_URL" > bbit-$(date +%F).dump`. Keep 14 daily and 8 weekly copies in a separate account or region, or rely on the managed service's snapshots plus point-in-time recovery.
- **Files:** sync `STORAGE_DIR` to the same backup location after each dump.
- **Restore drill (quarterly):**
  1. `createdb bbit_restore && pg_restore -d bbit_restore bbit-YYYY-MM-DD.dump`
  2. Point a staging copy of the app at it.
  3. Spot-check the dashboard KPIs and a few documents.

The embedded local database ships without `pg_dump`. To back up the local `.pgdata/` folder, stop `npm run db:start` first, then copy the folder.

## Email
Password-reset links are written to the server log until SMTP is configured: see `forgotPasswordAction` in `src/app/(auth)/actions.ts`. In the meantime, a Super Admin can issue a one-time reset link from the user's page.

## Go-live checklist
Data
1. Take a backup of the development database before cleaning it.
2. Archive the DEMO developer, projects and campaign; mark the DEMO leads Invalid; cancel booking BK-00001 with the reason "demo"; cancel invoice CI-0001 after reversing receipt RC-00001; withdraw or reject expense EX-00001; deactivate the Demo Admin user. Records are never deleted by design, so these steps leave a clear trail.
3. Import the legacy workbook from **Leads → Import** and review the duplicates it flags.
4. Enter the real developers, projects, commission rules and inventory, then verify each project's inventory.
5. Publish BBIT's policies in **Policy & Documents**, and set expiry dates on agreements and approvals in the document register.
6. Switch on the automation rules BBIT wants (Settings → Automation) and choose the alert recipients.

## Security checklist before go-live
- HTTPS only.
- Rotate the bootstrap password.
- Restrict database network access.
- Set `APP_URL`.
- Review the Super Admin list.
- Archive the DEMO records.
- Set `INTEGRATION_SECRET_KEY` (and back it up separately); set or leave unset `CRON_SECRET` deliberately.
- Confirm `/api/webhooks/meta` and `/api/cron/automations` are the only public API routes, and that the server clock is synchronised (webhook and lock timing).
