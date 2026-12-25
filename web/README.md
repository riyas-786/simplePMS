# simplePMS website (Angular 22 + Angular Material)

This is the `web` part of the simplePMS Windows package. `setup.bat` in the parent folder installs it and builds it
into `dist\simplepms-web\browser`, and the server (`../server`) serves that folder, so on the office computer there is
only one program to start.

## Developing the website

```bash
# terminal 1: the API
cd ../server && npm run dev

# terminal 2: the website with live reload (http://localhost:4200, /api is forwarded to port 3000)
npm start
```

`npm run build` makes the production build. `npm test` runs the unit tests for the pure logic (menus per role,
safe redirects, error messages, chart scaling); it needs Node 22.18 or newer.

## What is built

Sign in, the app shell with a role-based menu, the Dashboard, **Properties**, **Units**, **Tenants**, **Leases**, **Invoices** and **Payments** (lists with search and filters, paging,
add/edit dialogs, delete; properties can be switched off, units marked under maintenance; each property has a
"View units" link). Every other menu entry opens a placeholder page.

To build the next section, copy the pattern in `src/app/features/properties/` (or `units/`, which also shows a numeric form and a filter
fed by another list):

- `<name>.service.ts`: the API calls
- `<name>-form.ts` (+ `.spec.ts`): pure helpers that turn form values into API payloads (easy to test)
- `<name>.ts/.html/.scss`: the list page (search, filters, table, paging, row menu)
- `<name>-dialog.*`: the add/edit form
- `src/app/shared/confirm-dialog.ts`: reusable "are you sure?" dialog

Then add the path to `BUILT` and a route in `src/app/app.routes.ts`. The menu entry and role guard already exist
(`src/app/core/nav.ts`).

## Notes

- The access token is kept in memory only; the refresh token is an httpOnly cookie. See `src/app/core/auth.service.ts`.
- Fonts and icons come from npm packages (not Google), so nothing is loaded from the internet at run time.
- The production build is set to `inlineCritical: false` in `angular.json` on purpose: the server's security
  policy does not allow the inline script that option would add.
