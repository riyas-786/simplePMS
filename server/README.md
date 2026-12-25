# simplePMS Backend

> This folder is the `server` part of the simplePMS Windows package (see `../README.md` and `../SETUP-WINDOWS.md`).
> On Windows, `setup.bat` creates `.env` for you and the `.bat` files in the parent folder run everything.

Express + PostgreSQL (`pg`) API for a single-company property management system.

## Run

```bash
npm install
cp .env.example .env      # set real JWT secrets and the DATABASE_URL (PostgreSQL password)
npm run init-db           # creates the database "simplepms" if missing, and the tables (db/schema.sql)
npm run seed:admin        # creates the first admin user
npm run dev               # http://localhost:3000/api/health
npm test                  # unit tests for the business rules (no database needed)
npm run selfcheck         # the full check against PostgreSQL, in a temporary database that is deleted again
```

Requires Node 20+ and PostgreSQL 13 or newer (17 recommended).

The database design is in `db/schema.sql`. Rules that must never be broken are kept by the database itself
(one active lease per unit, invoice totals that add up, unique numbers), not only by the code.

## Auth flow

- `POST /api/auth/login` returns `{ user, accessToken }` and sets an httpOnly `refreshToken` cookie (path `/api/auth`).
- Send `Authorization: Bearer <accessToken>` on every request (15 min lifetime).
- On a 401, call `POST /api/auth/refresh` (cookie is sent automatically; Angular needs `withCredentials: true`) to get a new access token. Refresh tokens rotate on every use, and reuse of an old one revokes all sessions.
- There is no public registration: admins create users via `POST /api/users`.

## Endpoints

| Method | Path | Roles |
|---|---|---|
| POST | /api/auth/login, /refresh, /logout | public |
| GET | /api/auth/me | any signed-in user |
| POST | /api/auth/change-password | any signed-in user |
| GET | /api/settings/public | any signed-in user (`companyName`, `currency`) |
| GET/POST/PATCH/DELETE | /api/users[/:id] | admin (DELETE = deactivate) |
| GET | /api/properties, /api/properties/:id | admin, manager, accountant, maintenance |
| POST/PATCH | /api/properties[/:id] | admin, manager |
| DELETE | /api/properties/:id | admin (blocked if it has units) |
| GET | /api/units, /api/units/:id | admin, manager, accountant, maintenance |
| POST/PATCH | /api/units[/:id] | admin, manager |
| DELETE | /api/units/:id | admin (blocked if it has any lease) |
| GET | /api/tenants, /api/tenants/:id | admin, manager, accountant (the list shows each tenant's current unit and whether they have a portal login) |
| POST/PATCH | /api/tenants[/:id] | admin, manager |
| DELETE | /api/tenants/:id | admin (blocked if it has lease history) |
| GET | /api/leases | admin, manager, accountant (`?status=`, `?unit=`, `?tenant=`, `?expiringInDays=60`) |
| GET | /api/leases/mine | tenant (own leases only) |
| GET | /api/leases/:id | admin, manager, accountant, tenant (own only) |
| POST/PATCH/DELETE | /api/leases[/:id] | admin, manager (DELETE = draft only) |
| POST | /api/leases/:id/activate, /terminate, /renew | admin, manager |
| GET | /api/invoices | admin, manager, accountant (`?status=`, `?overdue=true`, `?lease=`, `?tenant=`, `?unit=`, `?type=`, `?dueFrom=`, `?dueTo=`, `?search=`) |
| GET | /api/invoices/mine | tenant (own invoices) |
| GET | /api/invoices/:id | admin, manager, accountant, tenant (own only); includes payments |
| POST | /api/invoices | admin, manager, accountant (ad hoc invoice for a lease) |
| PATCH | /api/invoices/:id | admin, manager, accountant (due date, notes, line items) |
| POST | /api/invoices/:id/void | admin, accountant |
| POST | /api/invoices/generate | admin, accountant (`{ lease? }`, runs generation now) |
| GET | /api/payments | admin, manager, accountant (`?invoice=`, `?tenant=`, `?lease=`, `?method=`, `?status=`, `?from=`, `?to=`) |
| GET | /api/payments/mine | tenant (own completed payments) |
| GET | /api/payments/:id | admin, manager, accountant, tenant (own only) |
| POST | /api/payments | admin, manager, accountant (record a payment) |
| POST | /api/payments/:id/reverse | admin, accountant |
| GET | /api/settings | admin, manager, accountant |
| PATCH | /api/settings | admin |
| GET | /api/maintenance | admin, manager, accountant, maintenance (own assigned only). Filters: `status`, `priority`, `category`, `property`, `unit`, `tenant`, `assignedTo`, `open=true`, `unassigned=true`, `from`, `to`, `search`, `sort=newest\|oldest\|priority` |
| GET | /api/maintenance/assignees | admin, manager (active maintenance staff, for the "assign to" list) |
| GET | /api/maintenance/mine | tenant (own requests) |
| GET | /api/maintenance/:id | admin, manager, accountant, maintenance (assigned), tenant (own) |
| POST | /api/maintenance | admin, manager, tenant |
| PATCH | /api/maintenance/:id | admin, manager (all fields); maintenance (`actualCost`, `resolutionNotes`, `scheduledFor`) |
| POST | /api/maintenance/:id/assign | admin, manager |
| POST | /api/maintenance/:id/status | admin, manager, maintenance, tenant (limited, see rules) |
| POST | /api/maintenance/:id/comments | admin, manager, maintenance, tenant |
| POST | /api/maintenance/:id/charge-tenant | admin, manager |
| GET | /api/reports/dashboard | admin, manager, accountant |
| GET | /api/reports/occupancy | admin, manager, accountant (`?property=`) |
| GET | /api/reports/rent-roll | admin, manager, accountant (`?property=`, `?format=csv`) |
| GET | /api/reports/income | admin, manager, accountant (`?from=`, `?to=`, `?groupBy=month\|property\|method`, `?format=csv`) |
| GET | /api/reports/aging | admin, manager, accountant (`?limit=`, `?format=csv`) |
| GET | /api/reports/maintenance | admin, manager, accountant (`?from=`, `?to=`) |

The property list also returns `unitStats` (`total`, `vacant`, `occupied`, `maintenance`) for each property, and `PATCH` accepts `manager: null` to remove the manager.

List endpoints accept `page`, `limit` (max 100), `search` and module-specific filters, and return `{ data, meta: { page, limit, total, pages } }`.

## Lease lifecycle

```
draft --activate--> active --terminate--> terminated
                      |
                      +--(end date passes, daily job)--> expired
```

- **Create** makes a `draft`. Rent and deposit default to the unit's values. Dates may not overlap another draft/active lease on the same unit.
- **Activate** requires a `vacant` unit and sets it to `occupied`. A partial unique index guarantees one active lease per unit.
- **Terminate** ends an active lease early (optional `terminationDate`, `reason`) and frees the unit.
- **Renew** extends an active lease (`newEndDate`, optional `newRentAmount`). It keeps one lease record per tenancy and logs each extension in `renewals[]` with an `effectiveFrom` date, so invoicing can price each period correctly.
- **Expiry** runs daily at 00:10 (and on startup): active leases past their end date become `expired` and the unit becomes `vacant`. Set `APP_TIMEZONE` (e.g. `Asia/Dubai`) if the server timezone differs from yours.
- Draft leases are fully editable. Active leases only allow `dueDay`, `documents` and `notes` to change; everything else goes through renew/terminate.
- Unit status `occupied` is controlled by the lease workflow, not set by hand.
- Dates are sent as `YYYY-MM-DD` and stored as UTC midnight.

## Tenants and portal access

A tenant is a record (name, phone, ID details, emergency contact) and does not need a login. To give a tenant portal access, an admin creates a `User` with role `tenant` and links it by sending `user: <userId>` when creating or updating the tenant. That user can then call `GET /api/leases/mine`.

## Invoicing

**Monthly-rent assumption:** `rentAmount` on a lease is the **monthly** rent. A billing period is charged `rentAmount x months in period` (1, 3, 6 or 12 for monthly, quarterly, semiannual, annual). If you quote rent per period instead (e.g. annual rent), change `periodAmount()` in `src/modules/invoices/billing.js`; nothing else depends on it.

- **Generation:** when a lease is activated or renewed, and daily at 00:10, an invoice is created for every billing period that starts within `invoiceLeadDays` (default 15) from today. Periods are anchored to the lease start date. Generation is idempotent, so running it twice never duplicates an invoice.
- **No back-billing:** periods that ended before the lease was activated in the system are skipped. Use an ad hoc invoice for any back rent.
- **Due date:** the first occurrence of the lease's `dueDay` on or after the period start.
- **Proration:** a final period shorter than a full period is prorated by days.
- **Rent changes:** renewals with a new rent apply from the day after the old end date. A period uses the rent in force on its start date.
- **Deposit:** one `deposit` invoice is created per lease with a deposit amount (void it if the deposit was already collected before you started using the system). Refunding deposits is not built yet.
- **Late fees:** off by default. Enable in `PATCH /api/settings` (`billing.lateFee`: `enabled`, `mode` flat|percent, `value`, `graceDays`). A single fee is added once per rent invoice, after the grace period, if it is still unpaid. Percent is taken on the invoice's rent lines. Remove the late fee line from the invoice to waive it.
- **Statuses:** `open`, `partially_paid`, `paid`, `void`. "Overdue" is derived (`isOverdue` on each invoice, `?overdue=true` filter).
- **Line items:** types `rent`, `deposit`, `late_fee`, `utility`, `maintenance`, `discount`, `other`. Discounts are negative, everything else positive. Line items can be edited while the invoice is unpaid or partly paid, as long as the new total is not below what was already paid.
- **Numbering:** `INV-2026-00001` and receipts `REC-2026-00001`, restarting each year.
- **Terminating a lease** voids its untouched future rent invoices. The invoice for the period in which it ends is not prorated automatically; edit its line items if needed.

## Payments

- Record against one invoice, with `method` (`cash`, `bank_transfer`, `cheque`, `card`, `online`, `other`), optional `reference` (cheque number, transaction id) and `paidAt`.
- Part payments are fine. A payment larger than the outstanding balance is rejected (no credit/overpayment handling yet).
- Balance updates are atomic, so two simultaneous payments can never overspend an invoice.
- Payments are never deleted. A mistake is **reversed** (with a reason), which restores the invoice balance and keeps the audit trail. An invoice with payments can't be voided until they are reversed.
- Every payment gets a receipt number, and `GET /api/payments/:id` returns the data for a receipt.

## Maintenance

Requests are numbered `MNT-2026-00001` and have a category (`plumbing`, `electrical`, `hvac`, `appliance`, `structural`, `pest_control`, `cleaning`, `locks_keys`, `other`), a priority (`low` to `urgent`), and photo URLs (file upload comes later).

**Raising a request**
- A tenant raises a request for their own unit. The unit is picked automatically if they have one active lease; with several, they pass `unit`. They need an active lease.
- Staff raise one for a `unit` (the tenant is filled in from its active lease) or for a `property` only, which makes it a common-area request.

**Status flow**
```
open -> assigned -> in_progress -> resolved -> closed
          ^  |          |  ^
          |  v          v  |
         open        on_hold            any open state -> cancelled
resolved / closed / cancelled -> open   (reopen)
```
- **Admin and manager** can make any valid move.
- **Maintenance staff** can only see requests assigned to them, and can move them `assigned -> in_progress`, `in_progress <-> on_hold`, `in_progress -> resolved`. They can record `actualCost` and `resolutionNotes`.
- **Tenants** can cancel a request only while it is still `open`, and reopen one that was `resolved`.
- Moving a request back to `open` (unassign or reopen) clears the assignee, so a manager reassigns it.
- Assigning requires an active user with the `maintenance` role, and moves an `open` request to `assigned`.

**Privacy**
- Comments can be marked `internal`. Tenants never see internal comments, costs, resolution notes, or who changed a status. They see public comments, the status timeline, and the assignee's name.
- Staff see the tenant's phone number so they can arrange access.

**Charging a tenant:** `POST /api/maintenance/:id/charge-tenant` (after the work is resolved) creates an ad hoc `maintenance` invoice on the tenant's lease for `actualCost` (or the `amount` you pass) and links it. A request can only be charged once.

**Safeguards**
- Two people editing a request at the same moment get HTTP 409 instead of overwriting each other.
- A maintenance user with open assigned requests can't be deactivated or moved to another role until the work is reassigned.
- Units, properties and tenants with maintenance history can't be deleted.

## Reports and dashboard

All report endpoints are read-only and limited to admin, manager and accountant. Money is in the currency set in settings (returned as `currency` on the dashboard).

- **Dashboard** (`/reports/dashboard`): one call for the home screen.
  - `portfolio`: active properties and tenants, unit counts by status, and `occupancyRate`.
  - `rent`: `monthlyRentRoll` (current monthly rent on active leases), `potentialMonthlyRent` (listed rent of every unit) and `vacantMonthlyRent` (listed rent of vacant units).
  - `receivables`: total outstanding and the overdue part.
  - `collections`: payments received this month and last month, plus `rentDueThisMonth` (rent invoices falling due this month, how much has been paid, and the rate).
  - `leases`: active count and how many expire within 30, 60 and 90 days.
  - `maintenance`: open, urgent, unassigned and in-progress requests.
- **Occupancy rate** is occupied units divided by all units. Units under maintenance count as not occupied.
- **Occupancy report**: per property, units by status, occupancy rate, and the listed rent of vacant units.
- **Rent roll**: every active lease with its monthly rent, deposit and outstanding balance, plus totals.
- **Income**: payments actually received, grouped by month (default), property or payment method. The default window is the last 12 months. Monthly rows also show what fell due that month, how much of it has been paid, and a collection rate, with empty months included as zeros. `to` includes the whole day. Reversed payments are excluded.
- **Receivables ageing**: unpaid invoices bucketed as not yet due, 1-30, 31-60, 61-90 and 90+ days overdue, with the biggest debtors listed. The CSV has one row per invoice.
- **Maintenance report**: requests created in the period (default last 90 days) by status, category and priority; requests resolved in the period with average days to resolve, total actual cost and the amount charged to tenants; and the current open backlog.
- **CSV export:** add `?format=csv` to rent roll, income and ageing. Files open directly in Excel (UTF-8), and text that starts like a spreadsheet formula is neutralised.
- There is no profit and loss report yet, because operating expenses other than maintenance aren't tracked.

## Structure

```
src/
  config/       env + db
  middleware/   auth (authenticate/authorize), validate (zod), errorHandler
  models/       User, Property, Unit, Tenant, Lease, Invoice, Payment, MaintenanceRequest, Settings, Counter
  modules/      <name>.routes / controller / service / validation
  jobs/         daily job: lease expiry, invoice generation, late fees
  routes/       API router
  utils/        ApiError, asyncHandler, pagination, tokens
scripts/        seed-admin
```

Each new module (notifications, ...) follows the same four-file pattern and gets mounted in `src/routes/index.js`.

## Production notes

- Serve the API and Angular app from the same site (e.g. `app.example.com` and `api.example.com`) so the `lax` refresh cookie is sent. If they are on different sites, change `sameSite` to `none` (requires HTTPS).
- Use long random values for the JWT secrets.
