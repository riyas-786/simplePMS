# simplePMS: Property Management System

One program for a single property-management company: properties and units, tenants and leases, invoicing and
payments, maintenance requests, and a reporting dashboard. Angular 22 + Angular Material, Node.js (Express),
PostgreSQL.

**To install on a Windows computer, follow `SETUP-WINDOWS.md`.**

## What is in this folder

| File or folder | What it is |
|---|---|
| `setup.bat` | One-time install and build (run again after every update). Creates `server\.env` with random secrets. |
| `selfcheck.bat` | Tests everything, including a full run against the real PostgreSQL in a temporary database (which is deleted again). |
| `init-db.bat` | Creates the database and its tables if they are missing (`setup.bat` does this too). Safe to run again. |
| `create-admin.bat` | Creates an administrator login (asks questions; the password is hidden). |
| `start-simplePMS.bat` | Starts simplePMS. Keep its window open. |
| `create-shortcut.bat` | Puts a simplePMS shortcut with its own icon (`simplePMS.ico`) on the Desktop. Run once. |
| `restore-backup.bat` | Puts one of the backups made by simplePMS back (close the program first). |
| `backup.bat` | Saves a copy of the database and the uploaded files in `backups\` (no extra tools needed). |
| `reset-password.bat` | Sets a new password for someone who forgot theirs. |
| `server\` | The API (Express + PostgreSQL). Also serves the built website, so only one program runs. |
| `web\` | The website (Angular 22 + Angular Material). |
| `backups\` | Where backup.bat puts its copies. |
| `uploads\` | Photos and documents people attach (made when the first one is added; set `UPLOAD_DIR` in `server\.env` to move it). |

## Status

- **Server: complete.** Auth, users and roles, properties, units, tenants, leases, invoices, payments, maintenance,
  reports and CSV export, settings. Business rules have unit tests (`npm test`), and `selfcheck.bat` exercises the
  whole thing against a real database.
- **Website: in progress, one screen at a time.** Built: sign in, role-based menu, Dashboard, **Properties**,
  **Units**, **Tenants**, **Leases**, **Invoices**, **Payments**, **Reports**, **Maintenance**, **Users** and **Settings** (search, filter, add, edit, delete; properties can be switched off, units
  marked under maintenance, tenants marked as former, admins can create a portal login for a tenant, and a lease
  can be drafted, activated, renewed or ended early, and invoices can be searched, filtered by overdue or date,
  opened with their payments, given one-off charges, edited or cancelled; payments can be recorded, reversed and
  printed as receipts; repair requests can be logged, assigned to maintenance staff, moved through their stages,
  commented on, and billed to the tenant; admins can add staff logins, change roles, set new passwords and switch
  logins off or back on, and set the company name, currency, how early rent invoices go out, and late fees).
  **Rent can be per day, per month or per year**: set it on the unit (a lease copies it, and you can change it on a
  draft lease). A yearly rent is charged a twelfth per month (or a quarter, half or the whole year when billed that
  way); a daily rent is charged for the days in each billing period. Reports add every rent up as a rent per month.
  Tenants who sign in get **My home**: what they owe, their lease, bills, payments with printable receipts, and
  repair requests they can report, follow, comment on, withdraw or reopen.
  **Photos and documents** can be attached to repair requests (staff and tenants), leases (staff; tenants can
  read them) and tenants (admins and managers). Only JPG, PNG, WebP and PDF files up to 10 MB are accepted,
  20 per item; the file's real content is checked, not its name. Files stay on this computer in `uploads\`.
  **Email reminders** (Settings, administrators): once email is set up in `server\.env`, tenants get one email a few
  days before rent is due and repeat emails while it is overdue (at most 8), each sent only once; there are buttons to
  send a test email and to send the due reminders now, and any unpaid invoice has **Send email reminder** and **WhatsApp reminder** actions. The WhatsApp one opens WhatsApp
  with the message already written and the tenant's number filled in; staff press Send (nothing is sent automatically,
  and no WhatsApp account or fee is involved). Set a default country code in Settings for numbers written like 050... Tenants without an email address are skipped.
  **Import** (admin and manager): bring in existing properties, units, tenants and leases from Excel (saved as CSV)
  with a template for each. Every file is checked first, with plain messages by row number, and nothing is saved until
  it is clean. **Check my data** looks for things that do not add up. Imported running leases are billed from the next
  period on and their deposit is treated as already paid; open balances are entered as charges afterwards.
  **Backups** (Settings, administrators): a full copy of the data and files is saved every night at 02:30 (the newest
  60 are kept, about two months), or at the press of a button, and any copy can be downloaded as a zip for a USB drive.
  **Reports** has five tabs: occupancy, rent roll, income (by month, property or payment method), overdue rent
  by age, and maintenance. Three of them download as a CSV file that opens in Excel.
- **Not built yet:** automatic SMS/WhatsApp sending, online card payments, and restoring from the
  website (use `restore-backup.bat`, which is deliberately outside the website).

Full API reference: `server\README.md`.

## How it fits together

`start-simplePMS.bat` runs `server\src\server.js`. It answers `/api/...` with data and serves the built website
(`web\dist\simplepms-web\browser`) for every other address. The website keeps its access token in memory and uses an
httpOnly cookie for the refresh token. Nightly jobs (lease expiry, invoice generation, late fees) run inside the
same program at 00:10.

## Security notes

- This is meant for your own office network. **Do not open port 3000 to the internet.** If you ever need to,
  put HTTPS in front of it and set `COOKIE_SECURE=true` in `server\.env`.
- `setup.bat` generates the secret keys. Never share `server\.env`.
- Give every person their own login, and use the narrowest role that fits (admin, manager, accountant,
  maintenance, tenant).

## For developers

```bash
npm run install-all     # install server and web
npm run build-web       # build the website
npm start               # start the server (serves the built website)
npm test                # server and web unit tests
```

Live-reload development: `npm run dev` in `server`, `npm start` in `web` (http://localhost:4200).
