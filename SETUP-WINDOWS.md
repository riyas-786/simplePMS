# simplePMS: setting up on a Windows computer

Follow the steps in order. Steps 1 to 6 are done once.

## What you can do today

You can sign in, see the **Dashboard** (occupancy, rent, money owed, collections, leases ending, maintenance,
and a 12-month chart), and manage **Properties**, **Units**, **Tenants**, **Leases**, **Invoices**, **Payments**, **Reports**, **Maintenance**, **Users** and **Settings**: search, filter, add, edit, and
delete. A property can be switched off,
and a unit can be marked "under maintenance". Something can only be deleted while it has no history (a property
with units, a unit with a lease or maintenance request); otherwise switch it off. A unit becomes "occupied" by
itself when a lease for it is activated.
A tenant can be marked as a former tenant (this keeps their history), and an admin can create a portal login for
a tenant from the row menu. The rent of a unit can be per **day**, **month** or **year** (choose it next to the amount); a lease takes the unit's rent and you can change it before the lease starts. A lease starts as a **draft**. When the tenant moves in, choose **Activate**: the unit becomes occupied and the
deposit and first rent invoices are created. Later you can **Renew** it (more time, and a new rent if you like)
or **End early**. Rent invoices are created automatically; on the Invoices screen you can see what is overdue,
open an invoice to see its payments, add a one-off charge (a utility bill, a repair, a fee), edit or cancel an
unpaid invoice. To take a payment, use **Record payment** on the Payments screen, or on an invoice's row menu
(the amount is filled in with what is owed). Every payment gets a receipt you can print. A payment entered by
mistake, or a cheque that bounced, is **reversed** (it stays in the records and the amount is owed again).
On **Reports** (admin, manager and accountant) there are five tabs: **Occupancy** (how full each property is and
the rent lost to empty units), **Rent roll** (every active lease with what is unpaid), **Income** (money received,
by month, property or payment method, for any dates), **Overdue rent** (unpaid invoices by age, and who owes the
most) and **Maintenance** (how many requests, how fast they are fixed, the cost). Rent roll, Income and Overdue
rent have a **Download for Excel** button.
On **Maintenance**, a manager or admin logs a repair request (for a unit or a common area), assigns it to a
maintenance person, and follows it from Open to Resolved and Closed. The maintenance person sees only the work
assigned to them and can start it, put it on hold, add comments and mark it resolved with the real cost. When the
tenant should pay for a repair, **Charge tenant** creates the invoice. Maintenance staff need a login with the
"maintenance" role.
On **Users** (admins only), add a login for each member of staff, choose what they can do, set a new password for
someone who forgot theirs (**Suggest one** makes a random password), and switch a login off when someone leaves
(it can be switched back on). You cannot switch off or demote yourself. Logins for tenants are made from the
Tenants screen.
On **Settings** (admins only), set your company name (shown on receipts), your currency, how many days before a
rent period the invoice is created, and whether overdue rent gets a late fee (a fixed amount or a percentage of the
rent, after a grace period). A sentence under the late-fee boxes says what the rule will do. Changing the currency
only changes how amounts are shown; it does not convert old amounts.
Tenants sign in at the same address and see **My home**: how much they owe, their lease, their bills (with a
note that payment is given to the office, who record it), their payments with printable receipts, and their
repair requests. A tenant can report a problem, add messages, withdraw a request before it is assigned, or say a
"fixed" request is not fixed. Create a tenant's login from the Tenants screen.

## 1. Install two programs

1. **Node.js**: choose the **LTS** version from https://nodejs.org and click Next until it finishes.
   (The website needs Node 22.22 or newer, or 24.13 or newer. The current LTS is fine.)
2. **PostgreSQL** (the database): https://www.postgresql.org/download/windows/ , the installer from EDB. Version 17 is
   recommended (13 or newer works).
   - Leave the components ticked and keep the port at **5432**.
   - When it asks for a **password for the database superuser (postgres)**, choose one and **write it down**.
     setup.bat will ask you for it. PostgreSQL starts with Windows by itself.
3. Restart the computer once.

## 2. Put the program in a folder

Unzip `simplePMS.zip` to a simple place such as `C:\simplePMS` (not on the Desktop, not inside Downloads).

## 3. Install and build

Double-click **setup.bat**. It needs internet, and takes a few minutes the first time. It also creates your
settings file `server\.env` with fresh secret keys, asks you for the PostgreSQL password (typed letters show as `*`),
and creates the database `simplepms` with its tables, so there is nothing to edit. You do **not** need to copy
`.env.example` yourself. If you did, setup.bat replaces the example secret keys and keeps your other settings.
When it says "Setup finished", press any key.

## 4. Check that everything works (important)

Double-click **selfcheck.bat**. It tests the program with the real PostgreSQL on this computer, using a temporary
database that is deleted at the end. Your office data is never touched.
- You should see **ALL ... CHECKS PASSED** in each part.
- If something says FAIL, take a photo of the window and send it to your developer. Do not start using it for real
  work until it passes.

## 5. Create the first administrator

Double-click **create-admin.bat** and answer the questions: your name, your email (this is your login) and a
password. Choose a strong password and write it somewhere safe.

## 6. Start simplePMS

Double-click **start-simplePMS.bat** and keep the black window open while you work.
- On this computer open Chrome or Edge and go to `http://localhost:3000`, then sign in.

### Phones and other computers on the office Wi-Fi

The black window prints an address like `http://192.168.1.20:3000`. Type that address on the phone (same Wi-Fi).
When Windows asks about the firewall, tick **Private networks** and click Allow.
- In your Wi-Fi router, give this computer a **fixed IP** so the address never changes (look for "DHCP reservation").
- Never open this port to the internet.

## Start automatically when Windows starts

1. Press `Win + R`, type `shell:startup`, press Enter.
2. Right-click `start-simplePMS.bat`, choose **Create shortcut**, and move the shortcut into that Startup folder.
3. Windows Settings, System, Power: set "Sleep" to **Never** while the office is open.

## Moving your existing data in (Import)

1. Make a backup first (Settings, Backups, Back up now).
2. Open **Import** in the menu (admin or manager). Do the four kinds in this order: **Properties, Units, Tenants,
   Leases**.
3. For each: press **Download the template**, open it in Excel, replace the example row with your rows, and save as
   **CSV (Comma delimited)**. Choose the file. simplePMS checks it and lists every problem by row number. Nothing is
   saved until there are no problems and you press **Import**. Importing the same file again does no harm: rows already
   there are skipped.
4. Leases that are running now are imported as active. Their current period is taken as already invoiced and paid, so
   new invoices start from the next period, and the deposit is taken as already paid. If a tenant owes money from
   before, add it on the Invoices screen as a charge.
5. Press **Check my data** at the bottom of the Import screen to see anything that does not add up.

## Email reminders (optional)

simplePMS can email tenants a reminder before rent is due and while it is late. It needs an email account to send
from. Open `server\.env` in Notepad and add these lines (example for Gmail):

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=yourname@gmail.com
SMTP_PASS=your-app-password
MAIL_FROM=Your Company <yourname@gmail.com>
```

- Gmail does not accept your normal password here. In your Google account, turn on 2-step verification, then
  create an **App password** and use it as `SMTP_PASS`. Other providers: use the SMTP details they give you (port 465
  needs `SMTP_SECURE=true`).
- Close the black window and start simplePMS again.
- Sign in as admin, open **Settings, Email reminders**, press **Send me a test email**, then switch reminders on and
  choose how many days before the due date. Tenants need an email address on their record to get reminders.
- Keep `server\.env` private: it now contains the email password.

## Backups (do not skip)

- **Easiest:** sign in as admin, open **Settings**, and use the **Backups** card. simplePMS saves a full copy by
  itself every night at 02:30 (it keeps the newest 60, about two months) and you can press **Back up now** any time. Use
  **Download** now and then and keep the zip on a **USB drive** or a cloud drive.
- Each backup is a full copy (including photos and documents), so 60 of them take space. Check the sizes in
  Settings, Backups. If the disk gets tight, add `BACKUP_KEEP=30` to `server\.env` to keep fewer.
- **To put a backup back:** close the black window, double-click **restore-backup.bat**, pick a backup from the
  list and type RESTORE. It first saves today's data as another backup, in case you change your mind. A zip you
  downloaded can be unzipped into the `backups` folder first (the folder inside is named `app-...`).
- **backup.bat** makes the same kind of backup by hand (it needs nothing extra), if you prefer double-clicking
  something. You can run it from Windows Task Scheduler as well.
- A copy on the same computer does not help if the computer breaks or is stolen. Copy the `backups` folder to a
  **USB drive** or a cloud drive regularly.
- **A new computer:** do steps 1 to 3 (setup.bat creates an empty database), unzip your latest backup zip into the
  `backups` folder, then run **restore-backup.bat**. Photos and documents come back with it.
- A restore is all or nothing: if anything is wrong with the backup, your data is left exactly as it was. After a
  restore everybody has to sign in again.
- Backups made by the older MongoDB version of simplePMS are listed but cannot be restored into this version.

## Updating to a new version

1. Close the black window (stop the program).
2. Make a backup (backup.bat, or Settings, Backups).
3. Unzip the new `simplePMS.zip` **over** the old folder and choose "Replace". Your `server\.env`, your `uploads` folder and your
   `backups` folder are not in the zip, and your data is in PostgreSQL, so they are safe.
4. Double-click **setup.bat**, then **selfcheck.bat**, then **start-simplePMS.bat**.

## If something is wrong

| What you see | What to do |
|---|---|
| "Node.js is not installed" | Install Node.js LTS (step 1), restart the computer. |
| "Cannot reach PostgreSQL" | Press `Win + R`, type `services.msc`, find **postgresql-x64-17** (the number may differ), right-click, **Start**. |
| "PostgreSQL refused the password" | Open `server\.env` in Notepad and fix the password in the `DATABASE_URL` line. Symbols must be written as codes: `@` is `%40`, `#` is `%23`, `/` is `%2F`. |
| "Port 3000 is already in use" | simplePMS is already running in another black window. Close that one. |
| "The website is not built yet" | Run **setup.bat**. |
| The page does not open on the phone | Same Wi-Fi? Use the address printed in the black window. Allow the firewall on Private networks. |
| It signs you out every few minutes, or on every page reload | In `server\.env`, `COOKIE_SECURE` must be `false` unless you use HTTPS. Restart start-simplePMS.bat after changing it. |
| Forgot a password | Double-click **reset-password.bat**. |
| The window says the secret keys are "the example text" | Run **setup.bat** again. It replaces them and keeps your other settings. |
| The computer shut down suddenly | Make sure the PostgreSQL service is running, then start-simplePMS.bat. PostgreSQL protects your data against power cuts. |
| `selfcheck.bat` shows FAIL | Photo of the window to your developer. |
| setup.bat fails while installing | Check the internet connection and run it again. If it still fails, send a photo of the window. |
