// Tests the program with the REAL PostgreSQL on this computer, through the same web API the website uses.
// It works in a temporary database that is deleted at the end: your own data is not touched.
// Covers: sign-in, users, settings, properties, units, tenants, the database rules (phase 2),
// leases, invoices, payments, late fees (phase 3),
// repair requests, files, reports, reminders, import and the daily jobs,
// rent per day / month / year, and backup and restore.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

process.env.NODE_ENV = 'test'; // keeps the request log out of the check's output
const baseUrl = process.env.DATABASE_URL;
if (!baseUrl || /YOUR_PASSWORD/.test(baseUrl)) {
  console.error('server\\.env is missing DATABASE_URL, or it still says YOUR_PASSWORD. Fix that first.');
  process.exit(1);
}
const tempName = `simplepms_selfcheck_${Date.now()}`;
const tempUrl = (() => {
  const u = new URL(baseUrl);
  u.pathname = `/${tempName}`;
  return u.toString();
})();

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const { Client } = require('pg');

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok    ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`  FAIL  ${name}\n          ${String(err.message).split('\n').join('\n          ')}`);
  }
}
const section = (title) => console.log(`\n${title}`);

async function main() {
  // ---- a temporary database --------------------------------------------------------------------------
  const admin = new Client({ connectionString: baseUrl });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${tempName}"`);
  } catch (err) {
    console.error('Could not create a temporary database:', err.message);
    console.error('Is PostgreSQL running, and is the password in DATABASE_URL (server\\.env) right?');
    process.exitCode = 1;
    await admin.end().catch(() => {});
    return;
  }

  let server;
  let pool;
  let uploadDir;
  let backupDir;
  try {
    process.env.DATABASE_URL = tempUrl; // must happen before the program loads its settings
    // Uploaded files go to a temporary folder, and no real email can ever be sent from this check.
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simplepms-selfcheck-'));
    process.env.UPLOAD_DIR = uploadDir;
    backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simplepms-selfcheck-backups-'));
    process.env.BACKUP_DIR = backupDir;
    process.env.BACKUP_KEEP = '2';
    process.env.SMTP_HOST = '';
    process.env.SMTP_USER = '';
    process.env.MAIL_FROM = '';
    ({ pool } = require('./src/db'));
    await pool.query(fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8'));
    const { app } = require('./src/app');
    const users = require('./src/modules/users/users.store');
    const { nextNumber } = require('./src/utils/sequence');
    const invoicesService = require('./src/modules/invoices/invoices.service');
    const leasesService = require('./src/modules/leases/leases.service');
    const { signAccessToken } = require('./src/utils/tokens');
    const mailer = require('./src/utils/mailer');
    const backupCore = require('./src/modules/backups/backup-core');
    server = app.listen(0);
    const origin = `http://127.0.0.1:${server.address().port}/api`;

    // ---- helpers ---------------------------------------------------------------------------------------
    async function call(method, url, { body, token, cookie } = {}) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      if (cookie) headers.Cookie = cookie;
      const res = await fetch(origin + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      const setCookie = (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')]).filter(Boolean);
      const refreshCookie = (setCookie.find((c) => c.startsWith('refreshToken=')) || '').split(';')[0] || null;
      return { status: res.status, body: json, refreshCookie };
    }
    const is = (res, status) => assert.strictEqual(res.status, status, `expected HTTP ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
    const sqlError = async (promise) => {
      try {
        await promise;
      } catch (err) {
        return err.code;
      }
      return null;
    };
    const NOBODY = '00000000-0000-4000-8000-000000000000';
    const PASSWORD = 'Sup3r-secret!';

    await pool.query("DELETE FROM users"); // nothing should exist, but be sure
    await users.hashPassword(PASSWORD).then((hash) =>
      pool.query("INSERT INTO users (name, email, role, password_hash) VALUES ('Check Admin', 'admin@check.test', 'admin', $1)", [hash])
    );

    // ---- sign-in ---------------------------------------------------------------------------------------
    section('Signing in');
    let adminToken;
    let adminCookie;
    let adminId;
    await check('a wrong password is refused', async () => {
      is(await call('POST', '/auth/login', { body: { email: 'admin@check.test', password: 'nope-nope' } }), 401);
    });
    await check('the right password signs in and the answer never contains the password', async () => {
      const r = await call('POST', '/auth/login', { body: { email: 'Admin@Check.test', password: PASSWORD } });
      is(r, 200);
      assert.strictEqual(r.body.user.role, 'admin');
      assert.ok(r.body.accessToken && r.refreshCookie, 'missing tokens');
      assert.ok(!JSON.stringify(r.body).includes('password'), 'the answer mentions a password');
      assert.ok(!JSON.stringify(r.body).includes('refreshTokens'));
      adminToken = r.body.accessToken;
      adminCookie = r.refreshCookie;
      adminId = r.body.user.id;
    });
    await check('"me" works with the token and is refused without it', async () => {
      const r = await call('GET', '/auth/me', { token: adminToken });
      is(r, 200);
      assert.strictEqual(r.body.user.email, 'admin@check.test');
      is(await call('GET', '/auth/me'), 401);
      is(await call('GET', '/auth/me', { token: 'garbage' }), 401);
    });
    await check('refreshing gives a new token, and the old refresh cookie then stops working', async () => {
      const r = await call('POST', '/auth/refresh', { cookie: adminCookie });
      is(r, 200);
      assert.ok(r.body.accessToken);
      assert.ok(r.refreshCookie && r.refreshCookie !== adminCookie, 'the refresh cookie should change every time');
      const again = await call('POST', '/auth/refresh', { cookie: adminCookie }); // the old one, used a second time
      is(again, 401);
      const afterTheft = await call('POST', '/auth/refresh', { cookie: r.refreshCookie }); // reuse signs everyone out
      is(afterTheft, 401);
    });
    await check('changing the password: wrong current is refused, right one works, old password stops working', async () => {
      const login = await call('POST', '/auth/login', { body: { email: 'admin@check.test', password: PASSWORD } });
      is(login, 200);
      adminToken = login.body.accessToken;
      is(await call('POST', '/auth/change-password', { token: adminToken, body: { currentPassword: 'wrong-wrong', newPassword: 'Another-pass-1' } }), 400);
      const ok = await call('POST', '/auth/change-password', { token: adminToken, body: { currentPassword: PASSWORD, newPassword: 'Another-pass-1' } });
      is(ok, 200);
      adminToken = ok.body.accessToken;
      is(await call('POST', '/auth/login', { body: { email: 'admin@check.test', password: PASSWORD } }), 401);
    });
    await check('signing out ends the session', async () => {
      const login = await call('POST', '/auth/login', { body: { email: 'admin@check.test', password: 'Another-pass-1' } });
      is(login, 200);
      adminToken = login.body.accessToken;
      is(await call('POST', '/auth/logout', { cookie: login.refreshCookie }), 204);
      is(await call('POST', '/auth/refresh', { cookie: login.refreshCookie }), 401);
    });

    // ---- users -----------------------------------------------------------------------------------------
    section('Users');
    let managerId;
    let tenantUserId;
    let tenantUser2Id;
    let managerToken;
    let tenantToken;
    await check('the admin creates a manager, a tenant login, a second tenant login and an accountant', async () => {
      const mk = (name, email, role) => call('POST', '/users', { token: adminToken, body: { name, email, role, password: 'Passw0rd!x' } });
      const m = await mk('Mary Manager', 'mary@check.test', 'manager');
      is(m, 201);
      managerId = m.body.id;
      assert.ok(!('passwordHash' in m.body) && !('password_hash' in m.body));
      const t = await mk('Tom Tenant', 'tom@check.test', 'tenant');
      is(t, 201);
      tenantUserId = t.body.id;
      const t2 = await mk('Tina Tenant', 'tina@check.test', 'tenant');
      is(t2, 201);
      tenantUser2Id = t2.body.id;
      is(await mk('Alan Accountant', 'alan@check.test', 'accountant'), 201);
    });
    await check('the same email twice is refused (any capital letters)', async () => {
      const r = await call('POST', '/users', { token: adminToken, body: { name: 'X', email: 'MARY@check.test', role: 'manager', password: 'Passw0rd!x' } });
      is(r, 409);
    });
    await check('the list can be searched, filtered and paged', async () => {
      const r = await call('GET', '/users?role=tenant&limit=1&page=2', { token: adminToken });
      is(r, 200);
      assert.strictEqual(r.body.meta.total, 2);
      assert.strictEqual(r.body.meta.pages, 2);
      assert.strictEqual(r.body.data.length, 1);
      const s = await call('GET', '/users?search=ALAN', { token: adminToken });
      assert.deepStrictEqual(s.body.data.map((u) => u.email), ['alan@check.test']);
      const pct = await call('GET', '/users?search=%25', { token: adminToken }); // a typed % is just a letter
      assert.strictEqual(pct.body.data.length, 0);
    });
    await check('a manager and a tenant can sign in; neither may list users', async () => {
      const m = await call('POST', '/auth/login', { body: { email: 'mary@check.test', password: 'Passw0rd!x' } });
      is(m, 200);
      managerToken = m.body.accessToken;
      const t = await call('POST', '/auth/login', { body: { email: 'tom@check.test', password: 'Passw0rd!x' } });
      is(t, 200);
      tenantToken = t.body.accessToken;
      is(await call('GET', '/users', { token: managerToken }), 403);
      is(await call('GET', '/users', { token: tenantToken }), 403);
    });
    await check('an admin cannot demote or switch off themselves', async () => {
      is(await call('PATCH', `/users/${adminId}`, { token: adminToken, body: { role: 'manager' } }), 400);
      is(await call('DELETE', `/users/${adminId}`, { token: adminToken }), 400);
    });
    await check('switching a user off signs them out and blocks sign-in', async () => {
      const t = await call('POST', '/auth/login', { body: { email: 'tina@check.test', password: 'Passw0rd!x' } });
      is(t, 200);
      is(await call('DELETE', `/users/${tenantUser2Id}`, { token: adminToken }), 204);
      is(await call('GET', '/auth/me', { token: t.body.accessToken }), 401);
      is(await call('POST', '/auth/refresh', { cookie: t.refreshCookie }), 401);
      is(await call('POST', '/auth/login', { body: { email: 'tina@check.test', password: 'Passw0rd!x' } }), 403);
      is(await call('PATCH', `/users/${tenantUser2Id}`, { token: adminToken, body: { isActive: true } }), 200);
    });
    await check('a bad or unknown id is handled', async () => {
      is(await call('GET', '/users/not-an-id', { token: adminToken }), 400);
      is(await call('GET', `/users/${NOBODY}`, { token: adminToken }), 404);
    });

    // ---- settings --------------------------------------------------------------------------------------
    section('Settings');
    await check('every signed-in role can read the public settings; the full settings are for staff', async () => {
      const p = await call('GET', '/settings/public', { token: tenantToken });
      is(p, 200);
      assert.deepStrictEqual(Object.keys(p.body).sort(), ['companyName', 'currency']);
      is(await call('GET', '/settings', { token: tenantToken }), 403);
      const full = await call('GET', '/settings', { token: adminToken });
      is(full, 200);
      assert.strictEqual(full.body.billing.lateFee.graceDays, 5);
      assert.strictEqual(full.body.reminders.daysBefore, 3);
    });
    await check('changing one nested setting keeps the others', async () => {
      const r = await call('PATCH', '/settings', { token: adminToken, body: { currency: 'aed', billing: { lateFee: { enabled: true, value: 50 } } } });
      is(r, 200);
      assert.strictEqual(r.body.currency, 'AED');
      assert.strictEqual(r.body.billing.lateFee.enabled, true);
      assert.strictEqual(r.body.billing.lateFee.value, 50);
      assert.strictEqual(r.body.billing.lateFee.graceDays, 5);
      assert.strictEqual(r.body.billing.invoiceLeadDays, 15);
      const again = await call('GET', '/settings', { token: adminToken });
      assert.strictEqual(again.body.billing.lateFee.value, 50);
    });
    await check('a percentage late fee above 100 is refused; only the admin can change settings', async () => {
      is(await call('PATCH', '/settings', { token: adminToken, body: { billing: { lateFee: { mode: 'percent', value: 150 } } } }), 400);
      is(await call('PATCH', '/settings', { token: managerToken, body: { companyName: 'Hacked' } }), 403);
    });

    // ---- properties ------------------------------------------------------------------------------------
    section('Properties');
    let propertyId;
    await check('a manager creates a property with a manager of its own', async () => {
      const r = await call('POST', '/properties', {
        token: managerToken,
        body: { name: 'Marina Tower', address: { line1: '1 Marina Walk', city: 'Dubai', country: 'UAE' }, amenities: ['Pool'], manager: managerId },
      });
      is(r, 201);
      propertyId = r.body.id;
      assert.strictEqual(r.body.type, 'residential');
      assert.strictEqual(r.body.address.city, 'Dubai');
      assert.ok(!('line2' in r.body.address), 'an address part that was never set should be left out');
      assert.strictEqual(r.body.manager, managerId);
    });
    await check('a tenant login cannot be a property manager; a tenant cannot see properties', async () => {
      const bad = await call('POST', '/properties', {
        token: managerToken,
        body: { name: 'X', address: { line1: '1', city: 'C', country: 'UAE' }, manager: tenantUserId },
      });
      is(bad, 400);
      is(await call('GET', '/properties', { token: tenantToken }), 403);
    });
    await check('the list shows the manager and the unit counts; search finds by city', async () => {
      const r = await call('GET', '/properties?search=dub', { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.meta.total, 1);
      const p = r.body.data[0];
      assert.strictEqual(p.manager.name, 'Mary Manager');
      assert.deepStrictEqual(p.unitStats, { total: 0, vacant: 0, occupied: 0, maintenance: 0 });
      assert.strictEqual((await call('GET', '/properties?search=nowhere', { token: managerToken })).body.data.length, 0);
    });
    await check('editing replaces the address as a whole; the manager can be removed', async () => {
      const r = await call('PATCH', `/properties/${propertyId}`, {
        token: managerToken,
        body: { address: { line1: '2 Marina Walk', line2: 'Tower B', city: 'Dubai', country: 'UAE' }, manager: null },
      });
      is(r, 200);
      assert.strictEqual(r.body.address.line2, 'Tower B');
      assert.ok(!r.body.manager);
      const got = await call('GET', `/properties/${propertyId}`, { token: managerToken });
      assert.strictEqual(got.body.address.line1, '2 Marina Walk');
      assert.ok(!got.body.manager);
    });

    // ---- units -----------------------------------------------------------------------------------------
    section('Units');
    const unitIds = {};
    await check('units are created; a number can not be used twice in one property', async () => {
      for (const [num, rent] of [['A10', 5000], ['A2', 3500], ['A1', 3000]]) {
        const r = await call('POST', '/units', { token: managerToken, body: { property: propertyId, unitNumber: num, rentAmount: rent, bedrooms: 1, floor: 1 } });
        is(r, 201);
        assert.strictEqual(r.body.status, 'vacant');
        assert.strictEqual(r.body.property, propertyId);
        unitIds[num] = r.body.id;
      }
      is(await call('POST', '/units', { token: managerToken, body: { property: propertyId, unitNumber: 'A2', rentAmount: 1 } }), 409);
    });
    await check('a unit cannot be created as occupied, or in a property that does not exist', async () => {
      is(await call('POST', '/units', { token: managerToken, body: { property: propertyId, unitNumber: 'Z1', rentAmount: 1, status: 'occupied' } }), 400);
      is(await call('POST', '/units', { token: managerToken, body: { property: NOBODY, unitNumber: 'Z1', rentAmount: 1 } }), 400);
    });
    await check('units are sorted the natural way: A1, A2, A10', async () => {
      const r = await call('GET', `/units?property=${propertyId}`, { token: managerToken });
      is(r, 200);
      assert.deepStrictEqual(r.body.data.map((u) => u.unitNumber), ['A1', 'A2', 'A10']);
      assert.strictEqual(r.body.data[0].property.name, 'Marina Tower');
      assert.strictEqual(r.body.data[0].property.address.city, 'Dubai');
    });
    await check('units can be filtered by rent, bedrooms and number', async () => {
      const rent = await call('GET', '/units?minRent=3200&maxRent=4000', { token: managerToken });
      assert.deepStrictEqual(rent.body.data.map((u) => u.unitNumber), ['A2']);
      assert.strictEqual((await call('GET', '/units?bedrooms=1', { token: managerToken })).body.meta.total, 3);
      assert.strictEqual((await call('GET', '/units?bedrooms=2', { token: managerToken })).body.meta.total, 0);
      assert.deepStrictEqual((await call('GET', '/units?search=a1', { token: managerToken })).body.data.map((u) => u.unitNumber).sort(), ['A1', 'A10']);
    });
    await check('the property now counts its units', async () => {
      const r = await call('GET', `/properties/${propertyId}`, { token: managerToken });
      assert.deepStrictEqual(r.body.unitStats, { total: 3, vacant: 3, occupied: 0, maintenance: 0 });
    });
    await check('a unit can be put in maintenance, but not made occupied by hand', async () => {
      const r = await call('PATCH', `/units/${unitIds.A10}`, { token: managerToken, body: { status: 'maintenance', rentAmount: 5100 } });
      is(r, 200);
      assert.strictEqual(r.body.status, 'maintenance');
      assert.strictEqual(r.body.rentAmount, 5100);
      is(await call('PATCH', `/units/${unitIds.A10}`, { token: managerToken, body: { status: 'occupied' } }), 400);
      await call('PATCH', `/units/${unitIds.A10}`, { token: managerToken, body: { status: 'vacant' } });
    });

    // ---- tenants ---------------------------------------------------------------------------------------
    section('Tenants');
    let tenantId;
    let tenant2Id;
    await check('a tenant is created with a portal login; the email is saved in lower case', async () => {
      const r = await call('POST', '/tenants', {
        token: managerToken,
        body: { name: 'Tom Tenant', phone: '0501234567', email: 'Tom@Rent.TEST', user: tenantUserId, emergencyContact: { name: 'Mum', phone: '0509999999' } },
      });
      is(r, 201);
      tenantId = r.body.id;
      assert.strictEqual(r.body.email, 'tom@rent.test');
      assert.strictEqual(r.body.user, tenantUserId);
      assert.strictEqual(r.body.emergencyContact.name, 'Mum');
      assert.ok(!('dateOfBirth' in r.body));
    });
    await check('the same email (any capitals), the same login, or a login of the wrong kind is refused', async () => {
      const base = { name: 'Other', phone: '0501111111' };
      is(await call('POST', '/tenants', { token: managerToken, body: { ...base, email: 'TOM@rent.test' } }), 409);
      is(await call('POST', '/tenants', { token: managerToken, body: { ...base, user: tenantUserId } }), 409);
      is(await call('POST', '/tenants', { token: managerToken, body: { ...base, user: managerId } }), 400);
    });
    await check('two tenants without an email are fine', async () => {
      const a = await call('POST', '/tenants', { token: managerToken, body: { name: 'Zed Zulu', phone: '0502222222' } });
      const b = await call('POST', '/tenants', { token: managerToken, body: { name: 'amy Adams', phone: '0503333333' } });
      is(a, 201);
      is(b, 201);
      tenant2Id = b.body.id;
    });
    await check('the list sorts names without minding capitals, and searches phone numbers', async () => {
      const r = await call('GET', '/tenants', { token: managerToken });
      is(r, 200);
      assert.deepStrictEqual(r.body.data.map((t) => t.name), ['amy Adams', 'Tom Tenant', 'Zed Zulu']);
      assert.strictEqual(r.body.data[1].hasPortalLogin, true);
      assert.strictEqual(r.body.data[0].hasPortalLogin, false);
      assert.strictEqual(r.body.data[0].activeLease, null);
      assert.deepStrictEqual((await call('GET', '/tenants?search=0503333', { token: managerToken })).body.data.map((t) => t.name), ['amy Adams']);
    });
    await check('a tenant record shows the login and lease history; a tenant login cannot read tenants', async () => {
      const r = await call('GET', `/tenants/${tenantId}`, { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.user.email, 'tom@check.test');
      assert.strictEqual(r.body.user.isActive, true);
      assert.deepStrictEqual(r.body.leases, []);
      is(await call('GET', `/tenants/${tenantId}`, { token: tenantToken }), 403);
    });
    await check('details can be cleared with null and the emergency contact replaced', async () => {
      const r = await call('PATCH', `/tenants/${tenant2Id}`, { token: managerToken, body: { email: 'amy@rent.test', nationality: 'UK' } });
      is(r, 200);
      assert.strictEqual(r.body.nationality, 'UK');
      const cleared = await call('PATCH', `/tenants/${tenant2Id}`, { token: managerToken, body: { email: null, emergencyContact: { name: 'Dad' } } });
      is(cleared, 200);
      assert.ok(!('email' in cleared.body));
      assert.deepStrictEqual(cleared.body.emergencyContact, { name: 'Dad' });
    });

    // ---- links between records (leases arrive in the next phase, so one is added directly) ----------------
    section('Records that depend on each other');
    let leaseId;
    await check('a unit can have only one active lease (the database refuses a second)', async () => {
      const lease = await pool.query(
        `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_amount, status, activated_at)
         VALUES ($1, $2, '2026-01-01', '2026-12-31', 3500, 'active', now()) RETURNING id`,
        [unitIds.A2, tenantId]
      );
      leaseId = lease.rows[0].id;
      const code = await sqlError(
        pool.query("INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_amount, status) VALUES ($1, $2, '2026-01-01', '2026-12-31', 1, 'active')", [unitIds.A2, tenant2Id])
      );
      assert.strictEqual(code, '23505');
      const badDates = await sqlError(
        pool.query("INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_amount) VALUES ($1, $2, '2026-06-01', '2026-01-01', 1)", [unitIds.A1, tenantId])
      );
      assert.strictEqual(badDates, '23514', 'a lease must end after it starts');
    });
    await check('the unit and the tenant both show the active lease', async () => {
      const u = await call('GET', `/units/${unitIds.A2}`, { token: managerToken });
      is(u, 200);
      assert.strictEqual(u.body.activeLease.tenant.name, 'Tom Tenant');
      assert.strictEqual(u.body.property.address.line1, '2 Marina Walk');
      const none = await call('GET', `/units/${unitIds.A1}`, { token: managerToken });
      assert.strictEqual(none.body.activeLease, null);
      const t = await call('GET', '/tenants?search=tom', { token: managerToken });
      assert.strictEqual(t.body.data[0].activeLease.unit.unitNumber, 'A2');
      assert.strictEqual(t.body.data[0].activeLease.unit.property.name, 'Marina Tower');
      const one = await call('GET', `/tenants/${tenantId}`, { token: managerToken });
      assert.strictEqual(one.body.leases.length, 1);
      assert.strictEqual(one.body.leases[0].unit.unitNumber, 'A2');
    });
    await check('things that still have a lease cannot be switched off or deleted', async () => {
      is(await call('PATCH', `/tenants/${tenantId}`, { token: managerToken, body: { isActive: false } }), 409);
      is(await call('PATCH', `/units/${unitIds.A2}`, { token: managerToken, body: { status: 'vacant' } }), 409);
      is(await call('DELETE', `/tenants/${tenantId}`, { token: adminToken }), 409);
      is(await call('DELETE', `/units/${unitIds.A2}`, { token: adminToken }), 409);
      is(await call('DELETE', `/properties/${propertyId}`, { token: adminToken }), 409);
    });
    await check('only an admin can delete', async () => {
      is(await call('DELETE', `/units/${unitIds.A1}`, { token: managerToken }), 403);
      is(await call('DELETE', `/tenants/${tenant2Id}`, { token: managerToken }), 403);
    });

    // ---- database rules --------------------------------------------------------------------------------
    section('Rules kept by the database itself');
    await check('invoice totals can not drift: a wrong balance or status is refused', async () => {
      const insert = (total, paid, balance, status) =>
        pool.query(
          `INSERT INTO invoices (invoice_number, lease_id, unit_id, tenant_id, type, issue_date, due_date, line_items, total, amount_paid, balance, status)
           VALUES ($1, $2, $3, $4, 'rent', now(), now(), '[{"description":"Rent","type":"rent","amount":100}]'::jsonb, $5, $6, $7, $8)`,
          [`CHK-${Math.random()}`, leaseId, unitIds.A2, tenantId, total, paid, balance, status]
        );
      assert.strictEqual(await sqlError(insert(100, 0, 100, 'open')), null);
      assert.strictEqual(await sqlError(insert(100, 40, 60, 'partially_paid')), null);
      assert.strictEqual(await sqlError(insert(100, 100, 0, 'paid')), null);
      assert.strictEqual(await sqlError(insert(100, 0, 50, 'open')), '23514', 'wrong balance');
      assert.strictEqual(await sqlError(insert(100, 100, 0, 'open')), '23514', 'wrong status');
      assert.strictEqual(await sqlError(insert(100, 150, -50, 'paid')), '23514', 'paid more than the total');
    });
    await check('a payment of zero is refused; a repeated receipt number is refused', async () => {
      const inv = (await pool.query('SELECT id FROM invoices LIMIT 1')).rows[0].id;
      const pay = (n, amount) =>
        pool.query("INSERT INTO payments (receipt_number, invoice_id, amount, method) VALUES ($1, $2, $3, 'cash')", [n, inv, amount]);
      assert.strictEqual(await sqlError(pay('R-1', 0)), '23514');
      assert.strictEqual(await sqlError(pay('R-1', 10)), null);
      assert.strictEqual(await sqlError(pay('R-1', 10)), '23505');
    });
    await check('repair priority ranks itself, and "updated" fills itself', async () => {
      const m = await pool.query(
        "INSERT INTO maintenance_requests (request_number, property_id, title, description, priority) VALUES ('MR-1', $1, 'Leak', 'Water everywhere', 'urgent') RETURNING id, priority_rank, created_at, updated_at",
        [propertyId]
      );
      assert.strictEqual(m.rows[0].priority_rank, 4);
      await pool.query("UPDATE maintenance_requests SET title = 'Big leak' WHERE id = $1", [m.rows[0].id]);
      const after = (await pool.query('SELECT created_at, updated_at FROM maintenance_requests WHERE id = $1', [m.rows[0].id])).rows[0];
      assert.ok(after.updated_at > after.created_at, 'updated_at did not move');
    });
    await check('numbers for invoices and receipts are never repeated, even at the same moment', async () => {
      assert.match(await nextNumber('CHK'), /^CHK-\d{4}-00001$/);
      const many = await Promise.all([1, 2, 3, 4, 5].map(() => nextNumber('CHK')));
      assert.strictEqual(new Set(many).size, 5);
      assert.deepStrictEqual(many.map((n) => Number(n.slice(-5))).sort(), [2, 3, 4, 5, 6]);
    });

    // ---- tidy up through the website's own routes ------------------------------------------------------------
    section('Deleting');
    await check('after the lease is gone, tenants, units and the property can be deleted', async () => {
      await pool.query('DELETE FROM payments');
      await pool.query('DELETE FROM invoices');
      await pool.query('DELETE FROM maintenance_requests');
      await pool.query('DELETE FROM leases WHERE id = $1', [leaseId]);
      is(await call('DELETE', `/tenants/${tenantId}`, { token: adminToken }), 204);
      is(await call('DELETE', `/tenants/${tenant2Id}`, { token: adminToken }), 204);
      is(await call('GET', `/tenants/${tenantId}`, { token: adminToken }), 404);
      is(await call('DELETE', `/properties/${propertyId}`, { token: adminToken }), 409); // still has units
      for (const id of Object.values(unitIds)) is(await call('DELETE', `/units/${id}`, { token: adminToken }), 204);
      is(await call('DELETE', `/properties/${propertyId}`, { token: adminToken }), 204);
      is(await call('DELETE', `/properties/${propertyId}`, { token: adminToken }), 404);
    });

    // =====================================================================================================
    //  PHASE 3: leases, invoices, payments
    // =====================================================================================================
    const DAY = 24 * 60 * 60 * 1000;
    const midnight = (d) => {
      const x = new Date(d);
      x.setUTCHours(0, 0, 0, 0);
      return x;
    };
    const ymd = (d) => d.toISOString().slice(0, 10);
    const today = midnight(new Date());
    const addDays = (d, n) => new Date(d.getTime() + n * DAY);
    // A lease that began 40 days ago: today falls in its second month, so activating it bills the deposit
    // and exactly one month of rent (the first month is over, the third is too far ahead).
    const leaseStart = addDays(today, -40);
    const leaseEnd = new Date(Date.UTC(leaseStart.getUTCFullYear() + 1, leaseStart.getUTCMonth(), leaseStart.getUTCDate() - 1));
    const mk = {
      lease: (body) => call('POST', '/leases', { token: managerToken, body }),
    };

    section('Setting up for leases');
    let prop2;
    const u = {};
    const t = {};
    await check('a property, three units and three tenants are created for the lease checks', async () => {
      const p = await call('POST', '/properties', { token: managerToken, body: { name: 'Palm Court', address: { line1: '5 Palm Road', city: 'Dubai', country: 'UAE' } } });
      is(p, 201);
      prop2 = p.body.id;
      for (const [num, rent, deposit] of [['L1', 3000, 1500], ['L2', 2000, 0], ['L3', 2500, 0]]) {
        const r = await call('POST', '/units', { token: managerToken, body: { property: prop2, unitNumber: num, rentAmount: rent, depositAmount: deposit } });
        is(r, 201);
        u[num] = r.body.id;
      }
      const t1 = await call('POST', '/tenants', { token: managerToken, body: { name: 'Lena Lease', phone: '0501111100', user: tenantUserId } });
      const t2 = await call('POST', '/tenants', { token: managerToken, body: { name: 'Omar Other', phone: '0502222200' } });
      const t3 = await call('POST', '/tenants', { token: managerToken, body: { name: 'Inactive Ian', phone: '0503333300' } });
      is(t1, 201);
      is(t2, 201);
      is(t3, 201);
      t.lena = t1.body.id;
      t.omar = t2.body.id;
      t.ian = t3.body.id;
      is(await call('PATCH', `/tenants/${t.ian}`, { token: managerToken, body: { isActive: false } }), 200);
    });

    section('Leases');
    let lease1;
    let lease1b;
    let lease2;
    const L = (unit, tenant, start = leaseStart, end = leaseEnd, extra = {}) => ({ unit, tenant, startDate: ymd(start), endDate: ymd(end), ...extra });
    await check('a draft lease takes the unit\'s rent and deposit and shows its unit and tenant', async () => {
      const r = await mk.lease(L(u.L1, t.lena));
      is(r, 201);
      lease1 = r.body.id;
      assert.strictEqual(r.body.status, 'draft');
      assert.strictEqual(r.body.rentAmount, 3000);
      assert.strictEqual(r.body.depositAmount, 1500);
      assert.strictEqual(r.body.paymentFrequency, 'monthly');
      assert.strictEqual(r.body.dueDay, 1);
      assert.strictEqual(r.body.unit.unitNumber, 'L1');
      assert.strictEqual(r.body.unit.property.name, 'Palm Court');
      assert.strictEqual(r.body.tenant.name, 'Lena Lease');
      assert.strictEqual(r.body.createdBy, managerId);
      assert.deepStrictEqual(r.body.documents, []);
    });
    await check('overlapping dates, an inactive tenant and backwards dates are refused', async () => {
      is(await mk.lease(L(u.L1, t.omar, addDays(leaseStart, 10), addDays(leaseStart, 100))), 409);
      is(await mk.lease(L(u.L2, t.ian)), 400);
      is(await mk.lease(L(u.L2, t.omar, leaseEnd, leaseStart)), 400);
      is(await mk.lease(L(u.L2, NOBODY)), 400);
      is(await mk.lease(L(NOBODY, t.omar)), 400);
    });
    await check('a lease for the same unit after the first one ends is allowed', async () => {
      const r = await mk.lease(L(u.L1, t.lena, addDays(leaseEnd, 1), addDays(leaseEnd, 366)));
      is(r, 201);
      lease1b = r.body.id;
    });
    await check('a draft lease can be edited; a tenant login cannot create leases', async () => {
      const a = await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { rentAmount: 3100, notes: 'first draft' } });
      is(a, 200);
      assert.strictEqual(a.body.rentAmount, 3100);
      const b = await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { rentAmount: 3000 } });
      assert.strictEqual(b.body.rentAmount, 3000);
      assert.strictEqual(b.body.notes, 'first draft');
      is(await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { endDate: ymd(addDays(leaseStart, -5)) } }), 400);
      is(await call('POST', '/leases', { token: tenantToken, body: L(u.L1, t.lena) }), 403);
      const docs = await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { documents: [{ name: 'Contract', url: 'https://example.com/c.pdf' }] } });
      assert.strictEqual(docs.body.documents[0].name, 'Contract');
      assert.ok(docs.body.documents[0].uploadedAt, 'a document gets its upload date');
    });
    await check('a draft lease cannot be invoiced yet', async () => {
      const r = await call('POST', '/invoices', { token: managerToken, body: { lease: lease1, dueDate: ymd(today), lineItems: [{ description: 'Test', type: 'other', amount: 5 }] } });
      is(r, 400);
    });

    let rentInvoice;
    let depositInvoice;
    await check('activating a lease makes the unit occupied and bills the deposit and the current month', async () => {
      const r = await call('POST', `/leases/${lease1}/activate`, { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.status, 'active');
      assert.ok(r.body.activatedAt);
      const unit = await call('GET', `/units/${u.L1}`, { token: managerToken });
      assert.strictEqual(unit.body.status, 'occupied');
      assert.strictEqual(unit.body.activeLease.tenant.name, 'Lena Lease');

      const inv = await call('GET', `/invoices?lease=${lease1}&limit=50`, { token: managerToken });
      is(inv, 200);
      assert.strictEqual(inv.body.meta.total, 2, 'one deposit invoice and one rent invoice');
      const byType = Object.fromEntries(inv.body.data.map((i) => [i.type, i]));
      depositInvoice = byType.deposit;
      rentInvoice = byType.rent;
      assert.strictEqual(depositInvoice.total, 1500);
      assert.strictEqual(rentInvoice.total, 3000);
      assert.strictEqual(rentInvoice.status, 'open');
      assert.strictEqual(rentInvoice.balance, 3000);
      assert.match(rentInvoice.invoiceNumber, /^INV-\d{4}-\d{5}$/);
      assert.match(rentInvoice.lineItems[0].description, /^Rent \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
      assert.strictEqual(rentInvoice.tenant.name, 'Lena Lease');
      assert.strictEqual(rentInvoice.unit.unitNumber, 'L1');
      assert.strictEqual(rentInvoice.unit.property.name, 'Palm Court');
      assert.strictEqual(typeof rentInvoice.isOverdue, 'boolean');
      assert.ok(!('generationKey' in rentInvoice) && !('generation_key' in rentInvoice));
    });
    await check('a lease cannot be activated twice, nor on a unit that is not vacant', async () => {
      is(await call('POST', `/leases/${lease1}/activate`, { token: managerToken }), 409);
      const r = await call('POST', `/leases/${lease1b}/activate`, { token: managerToken });
      is(r, 409);
      assert.match(r.body.error.message, /vacant/);
    });
    await check('a tenant sees only their own leases', async () => {
      const mine = await call('GET', '/leases/mine', { token: tenantToken });
      is(mine, 200);
      assert.deepStrictEqual(mine.body.data.map((l) => l.id).sort(), [lease1, lease1b].sort());
      is(await call('GET', `/leases/${lease1}`, { token: tenantToken }), 200);
      const other = await mk.lease(L(u.L2, t.omar));
      is(other, 201);
      lease2 = other.body.id;
      is(await call('GET', `/leases/${lease2}`, { token: tenantToken }), 404);
      is(await call('GET', '/leases', { token: tenantToken }), 403);
    });
    await check('an active lease only allows its notes, documents and due day to change', async () => {
      is(await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { rentAmount: 1 } }), 400);
      is(await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { startDate: ymd(today) } }), 400);
      const ok = await call('PATCH', `/leases/${lease1}`, { token: managerToken, body: { dueDay: 5, notes: 'prefers the 5th' } });
      is(ok, 200);
      assert.strictEqual(ok.body.dueDay, 5);
    });
    await check('the list filters by status and shows leases that end soon', async () => {
      assert.strictEqual((await call('GET', '/leases?status=active', { token: managerToken })).body.meta.total, 1);
      assert.strictEqual((await call('GET', `/leases?unit=${u.L1}`, { token: managerToken })).body.meta.total, 2);
      assert.strictEqual((await call('GET', '/leases?expiringInDays=30', { token: managerToken })).body.meta.total, 0);
      await pool.query('UPDATE leases SET end_date = $2 WHERE id = $1', [lease2, addDays(today, 10)]);
      // lease2 is still a draft, so it is not "expiring": only active leases count
      assert.strictEqual((await call('GET', '/leases?expiringInDays=30', { token: managerToken })).body.meta.total, 0);
      await pool.query('UPDATE leases SET end_date = $2 WHERE id = $1', [lease2, leaseEnd]);
    });
    await check('a draft lease can be deleted', async () => {
      // (the follow-on lease would also be in the way of renewing, so it goes now)
      is(await call('DELETE', `/leases/${lease1b}`, { token: managerToken }), 204);
      is(await call('GET', `/leases/${lease1b}`, { token: managerToken }), 404);
    });
    await check('renewing extends the lease and keeps the rent history', async () => {
      is(await call('POST', `/leases/${lease1}/renew`, { token: managerToken, body: { newEndDate: ymd(leaseEnd) } }), 400);
      is(await call('POST', `/leases/${lease2}/renew`, { token: managerToken, body: { newEndDate: ymd(addDays(leaseEnd, 365)) } }), 409);
      const r = await call('POST', `/leases/${lease1}/renew`, { token: managerToken, body: { newEndDate: ymd(addDays(leaseEnd, 365)), newRentAmount: 3300 } });
      is(r, 200);
      assert.strictEqual(r.body.rentAmount, 3300);
      assert.strictEqual(r.body.endDate.slice(0, 10), ymd(addDays(leaseEnd, 365)));
      assert.strictEqual(r.body.renewals.length, 1);
      assert.strictEqual(r.body.renewals[0].previousRentAmount, 3000);
      assert.strictEqual(r.body.renewals[0].newRentAmount, 3300);
      assert.strictEqual(r.body.renewals[0].renewedBy, managerId);
      const inv = await call('GET', `/invoices?lease=${lease1}`, { token: managerToken });
      assert.strictEqual(inv.body.meta.total, 2, 'renewing must not bill the same months again');
    });

    await check('terminating ends the lease, frees the unit and cancels rent that has not started', async () => {
      // lease2 is a draft on L2: remove the clash with lease1b first by activating it
      is(await call('POST', `/leases/${lease2}/activate`, { token: managerToken }), 200);
      const before = await call('GET', `/invoices?lease=${lease2}`, { token: managerToken });
      assert.strictEqual(before.body.meta.total, 1, 'no deposit on this lease, one month of rent');
      assert.strictEqual(before.body.data[0].status, 'open');
      is(await call('POST', `/leases/${lease2}/terminate`, { token: managerToken, body: { terminationDate: ymd(addDays(leaseStart, -1)) } }), 400);
      const r = await call('POST', `/leases/${lease2}/terminate`, { token: managerToken, body: { terminationDate: ymd(leaseStart), reason: 'Moved abroad' } });
      is(r, 200);
      assert.strictEqual(r.body.status, 'terminated');
      assert.strictEqual(r.body.terminationReason, 'Moved abroad');
      assert.strictEqual((await call('GET', `/units/${u.L2}`, { token: managerToken })).body.status, 'vacant');
      const after = await call('GET', `/invoices?lease=${lease2}`, { token: managerToken });
      assert.strictEqual(after.body.data[0].status, 'void');
      assert.strictEqual(after.body.data[0].balance, 0);
      is(await call('POST', `/leases/${lease2}/terminate`, { token: managerToken, body: {} }), 409);
    });
    await check('only draft leases can be deleted', async () => {
      is(await call('DELETE', `/leases/${lease1}`, { token: managerToken }), 409); // active
      is(await call('DELETE', `/leases/${lease2}`, { token: managerToken }), 409); // terminated
    });
    await check('a lease that has run past its end date expires by itself and frees its unit', async () => {
      await pool.query("UPDATE units SET status = 'occupied' WHERE id = $1", [u.L3]);
      await pool.query(
        "INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_amount, status, activated_at) VALUES ($1, $2, $3, $4, 2500, 'active', now())",
        [u.L3, t.omar, addDays(today, -400), addDays(today, -1)]
      );
      assert.strictEqual(await leasesService.expireDue(), 1);
      assert.strictEqual((await call('GET', `/units/${u.L3}`, { token: managerToken })).body.status, 'vacant');
      assert.strictEqual(await leasesService.expireDue(), 0, 'nothing more to expire');
    });

    // ---- invoices ---------------------------------------------------------------------------------------
    section('Invoices');
    const adhoc = (items, extra = {}) =>
      call('POST', '/invoices', { token: managerToken, body: { lease: lease1, dueDate: ymd(addDays(today, 10)), lineItems: items, ...extra } });
    let invA;
    await check('an extra invoice adds up its lines, discounts included', async () => {
      const r = await adhoc([
        { description: 'Key replacement', type: 'other', amount: 50 },
        { description: 'Goodwill', type: 'discount', amount: -10 },
      ]);
      is(r, 201);
      invA = r.body;
      assert.strictEqual(invA.type, 'adhoc');
      assert.strictEqual(invA.total, 40);
      assert.strictEqual(invA.balance, 40);
      assert.strictEqual(invA.status, 'open');
      assert.strictEqual(invA.tenant.name, 'Lena Lease');
      assert.deepStrictEqual(invA.lineItems.map((i) => i.type), ['other', 'discount']);
    });
    await check('wrong signs on a line are refused', async () => {
      is(await adhoc([{ description: 'x', type: 'discount', amount: 10 }]), 400);
      is(await adhoc([{ description: 'x', type: 'other', amount: -10 }]), 400);
      is(await adhoc([]), 400);
    });
    await check('lines and due date can be edited while nothing has been paid', async () => {
      const r = await call('PATCH', `/invoices/${invA.id}`, {
        token: managerToken,
        body: { lineItems: [{ description: 'Key replacement', type: 'other', amount: 80 }], notes: 'two keys' },
      });
      is(r, 200);
      assert.strictEqual(r.body.total, 80);
      assert.strictEqual(r.body.balance, 80);
      assert.strictEqual(r.body.notes, 'two keys');
      invA = r.body;
    });

    section('Payments');
    const pay = (invoice, amount, extra = {}) => call('POST', '/payments', { token: managerToken, body: { invoice, amount, method: 'cash', ...extra } });
    const pays = {};
    await check('bad payments are refused: zero, three decimals, a wrong method, the future, too much', async () => {
      is(await pay(invA.id, 0), 400);
      is(await pay(invA.id, 10.123), 400);
      is(await pay(invA.id, 10, { method: 'gold' }), 400);
      is(await pay(invA.id, 10, { paidAt: new Date(Date.now() + 3 * DAY).toISOString() }), 400);
      const over = await pay(invA.id, 100);
      is(over, 400);
      assert.match(over.body.error.message, /exceeds/);
      is(await pay(NOBODY, 10), 404);
    });
    await check('a part payment updates the invoice and gets a receipt number', async () => {
      const r = await pay(invA.id, 30, { reference: 'CASH-1', notes: 'first part' });
      is(r, 201);
      pays.first = r.body.payment;
      assert.match(r.body.payment.receiptNumber, /^REC-\d{4}-\d{5}$/);
      assert.strictEqual(r.body.payment.status, 'completed');
      assert.strictEqual(r.body.payment.recordedBy, managerId);
      assert.strictEqual(r.body.payment.invoice, invA.id);
      assert.strictEqual(r.body.invoice.status, 'partially_paid');
      assert.strictEqual(r.body.invoice.amountPaid, 30);
      assert.strictEqual(r.body.invoice.balance, 50);
    });
    await check('an invoice cannot be cut below what was paid, and cannot be voided while it has payments', async () => {
      const edit = await call('PATCH', `/invoices/${invA.id}`, { token: managerToken, body: { lineItems: [{ description: 'Key', type: 'other', amount: 20 }] } });
      is(edit, 400);
      const ok = await call('PATCH', `/invoices/${invA.id}`, { token: managerToken, body: { lineItems: [{ description: 'Key', type: 'other', amount: 90 }] } });
      is(ok, 200);
      assert.strictEqual(ok.body.status, 'partially_paid');
      assert.strictEqual(ok.body.balance, 60);
      await call('PATCH', `/invoices/${invA.id}`, { token: managerToken, body: { lineItems: [{ description: 'Key replacement', type: 'other', amount: 80 }] } });
      is(await call('POST', `/invoices/${invA.id}/void`, { token: adminToken, body: { reason: 'oops' } }), 409);
    });
    await check('the rest can be paid; after that nothing more is accepted', async () => {
      const r = await pay(invA.id, 50, { method: 'bank_transfer' });
      is(r, 201);
      pays.second = r.body.payment;
      assert.strictEqual(r.body.invoice.status, 'paid');
      assert.strictEqual(r.body.invoice.balance, 0);
      is(await pay(invA.id, 1), 409);
    });
    await check('an invoice shows its payments in order', async () => {
      const r = await call('GET', `/invoices/${invA.id}`, { token: managerToken });
      is(r, 200);
      assert.deepStrictEqual(r.body.payments.map((p) => p.amount), [30, 50]);
      assert.strictEqual(r.body.payments[0].invoice, invA.id);
    });
    await check('reversing a payment puts the money back on the invoice (admin or accountant only, once)', async () => {
      is(await call('POST', `/payments/${pays.second.id}/reverse`, { token: managerToken, body: { reason: 'bounced' } }), 403);
      const r = await call('POST', `/payments/${pays.second.id}/reverse`, { token: adminToken, body: { reason: 'cheque bounced' } });
      is(r, 200);
      assert.strictEqual(r.body.payment.status, 'reversed');
      assert.strictEqual(r.body.payment.reversalReason, 'cheque bounced');
      assert.strictEqual(r.body.payment.reversedBy, adminId);
      assert.strictEqual(r.body.invoice.status, 'partially_paid');
      assert.strictEqual(r.body.invoice.amountPaid, 30);
      assert.strictEqual(r.body.invoice.balance, 50);
      is(await call('POST', `/payments/${pays.second.id}/reverse`, { token: adminToken, body: { reason: 'again' } }), 409);
      is(await call('POST', `/payments/${NOBODY}/reverse`, { token: adminToken, body: { reason: 'x' } }), 404);
      const again = await pay(invA.id, 50);
      is(again, 201);
      assert.strictEqual(again.body.invoice.status, 'paid');
    });
    await check('three payments at the same moment can never overspend an invoice', async () => {
      const b = await adhoc([{ description: 'Repair share', type: 'maintenance', amount: 100 }]);
      is(b, 201);
      const results = await Promise.all([1, 2, 3].map(() => pay(b.body.id, 50)));
      const statuses = results.map((r) => r.status).sort();
      assert.deepStrictEqual(statuses.slice(0, 2), [201, 201], `statuses were ${statuses}`);
      assert.ok([400, 409].includes(statuses[2]), `the third should be refused, got ${statuses[2]}`);
      const after = await call('GET', `/invoices/${b.body.id}`, { token: managerToken });
      assert.strictEqual(after.body.amountPaid, 100);
      assert.strictEqual(after.body.balance, 0);
      assert.strictEqual(after.body.status, 'paid');
      assert.strictEqual(after.body.payments.length, 2);
      const numbers = after.body.payments.map((p) => p.receiptNumber);
      assert.strictEqual(new Set(numbers).size, 2, 'receipt numbers must differ');
    });

    let invC;
    await check('voiding: admin or accountant only, once, and a void invoice takes no payments or edits', async () => {
      const c = await adhoc([{ description: 'Cancelled charge', type: 'other', amount: 25 }]);
      is(c, 201);
      invC = c.body;
      is(await call('POST', `/invoices/${invC.id}/void`, { token: managerToken, body: { reason: 'mistake' } }), 403);
      const r = await call('POST', `/invoices/${invC.id}/void`, { token: adminToken, body: { reason: 'raised by mistake' } });
      is(r, 200);
      assert.strictEqual(r.body.status, 'void');
      assert.strictEqual(r.body.balance, 0);
      assert.strictEqual(r.body.voidReason, 'raised by mistake');
      assert.strictEqual(r.body.voidedBy, adminId);
      is(await call('POST', `/invoices/${invC.id}/void`, { token: adminToken, body: { reason: 'again' } }), 409);
      is(await pay(invC.id, 5), 409);
      is(await call('PATCH', `/invoices/${invC.id}`, { token: managerToken, body: { notes: 'x' } }), 409);
      is(await call('POST', `/invoices/${NOBODY}/void`, { token: adminToken, body: { reason: 'x' } }), 404);
    });

    section('What a tenant can see');
    await check('a tenant sees their own invoices and payments, never void ones or other people\'s', async () => {
      const mine = await call('GET', '/invoices/mine', { token: tenantToken });
      is(mine, 200);
      assert.ok(mine.body.data.length >= 3);
      assert.ok(mine.body.data.every((i) => i.tenant.id === t.lena && i.status !== 'void'));
      is(await call('GET', `/invoices/${invC.id}`, { token: tenantToken }), 404); // void
      const own = await call('GET', `/invoices/${invA.id}`, { token: tenantToken });
      is(own, 200);
      assert.ok(own.body.payments.every((p) => p.status === 'completed'), 'a tenant must not see reversed payments');
      assert.strictEqual(own.body.payments.length, 2);

      const foreign = await call('POST', '/invoices', {
        token: managerToken,
        body: { lease: lease2, dueDate: ymd(addDays(today, 5)), lineItems: [{ description: 'Cleaning', type: 'other', amount: 70 }] },
      });
      is(foreign, 201); // lease2 is terminated but not a draft: it can still be charged
      is(await call('GET', `/invoices/${foreign.body.id}`, { token: tenantToken }), 404);
      is(await call('GET', '/invoices', { token: tenantToken }), 403);

      const myPayments = await call('GET', '/payments/mine', { token: tenantToken });
      is(myPayments, 200);
      assert.ok(myPayments.body.data.length >= 3);
      assert.ok(myPayments.body.data.every((p) => p.status === 'completed' && p.invoice.invoiceNumber));
      is(await call('GET', `/payments/${pays.first.id}`, { token: tenantToken }), 200);
      is(await call('GET', `/payments/${pays.second.id}`, { token: tenantToken }), 404); // reversed
      is(await call('GET', '/payments', { token: tenantToken }), 403);
    });

    section('Searching and filtering');
    await check('invoices can be filtered by status and type and searched by number', async () => {
      assert.strictEqual((await call('GET', '/invoices?status=void', { token: managerToken })).body.data.some((i) => i.id === invC.id), true);
      const adhocs = await call('GET', '/invoices?type=adhoc', { token: managerToken });
      assert.ok(adhocs.body.data.every((i) => i.type === 'adhoc'));
      const found = await call('GET', `/invoices?search=${rentInvoice.invoiceNumber.slice(-5)}`, { token: managerToken });
      assert.ok(found.body.data.some((i) => i.id === rentInvoice.id));
      const paged = await call('GET', '/invoices?limit=2&page=2', { token: managerToken });
      assert.strictEqual(paged.body.data.length, 2);
      assert.ok(paged.body.meta.pages >= 3);
    });
    await check('overdue invoices are the unpaid ones past their due date, oldest first', async () => {
      await pool.query('UPDATE invoices SET due_date = $2 WHERE id = $1', [rentInvoice.id, addDays(today, -20)]);
      await pool.query('UPDATE invoices SET due_date = $2 WHERE id = $1', [depositInvoice.id, addDays(today, -30)]);
      const r = await call('GET', '/invoices?overdue=true', { token: managerToken });
      is(r, 200);
      assert.deepStrictEqual(r.body.data.map((i) => i.id), [depositInvoice.id, rentInvoice.id]);
      assert.ok(r.body.data.every((i) => i.isOverdue === true));
      const range = await call('GET', `/invoices?dueFrom=${ymd(addDays(today, -25))}&dueTo=${ymd(addDays(today, -15))}`, { token: managerToken });
      assert.deepStrictEqual(range.body.data.map((i) => i.id), [rentInvoice.id]);
    });
    await check('payments can be filtered and show their invoice and tenant', async () => {
      const r = await call('GET', `/payments?invoice=${invA.id}`, { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.meta.total, 3);
      assert.strictEqual(r.body.data[0].invoice.invoiceNumber, invA.invoiceNumber);
      assert.strictEqual(r.body.data[0].tenant.name, 'Lena Lease');
      const reversed = await call('GET', '/payments?status=reversed&method=bank_transfer', { token: managerToken });
      assert.deepStrictEqual(reversed.body.data.map((p) => p.id), [pays.second.id]);
      const one = await call('GET', `/payments/${pays.first.id}`, { token: managerToken });
      assert.strictEqual(one.body.recordedBy.name, 'Mary Manager');
    });

    section('Late fees and automatic invoices');
    await check('a late fee is added once to overdue rent, after the grace days', async () => {
      assert.strictEqual(await invoicesService.applyLateFees(), 1); // only the rent invoice: deposits and extras get none
      const r = await call('GET', `/invoices/${rentInvoice.id}`, { token: managerToken });
      assert.strictEqual(r.body.total, 3050);
      assert.strictEqual(r.body.balance, 3050);
      assert.strictEqual(r.body.status, 'open');
      assert.ok(r.body.lateFeeAppliedAt);
      assert.deepStrictEqual(r.body.lineItems.map((i) => i.type), ['rent', 'late_fee']);
      assert.strictEqual(await invoicesService.applyLateFees(), 0, 'never charged twice');
    });
    await check('the whole rent including the late fee can be paid in one go', async () => {
      const r = await pay(rentInvoice.id, 3050, { method: 'cheque', reference: 'CHQ 77' });
      is(r, 201);
      assert.strictEqual(r.body.invoice.status, 'paid');
      assert.strictEqual(r.body.invoice.isOverdue, false);
    });
    await check('generating invoices again creates nothing new; only admin or accountant may ask', async () => {
      const all = await call('POST', '/invoices/generate', { token: adminToken, body: {} });
      is(all, 200);
      assert.deepStrictEqual(all.body, { leases: 1, created: 0 });
      const one = await call('POST', '/invoices/generate', { token: adminToken, body: { lease: lease1 } });
      assert.deepStrictEqual(one.body, { leases: 1, created: 0 });
      is(await call('POST', '/invoices/generate', { token: adminToken, body: { lease: lease2 } }), 409);
      is(await call('POST', '/invoices/generate', { token: managerToken, body: {} }), 403);
    });
    await check('a cancelled month can be billed again after the invoice was voided', async () => {
      // lease1 is active: void its (unpaid) deposit invoice, then generate: the deposit comes back, once
      const v = await call('POST', `/invoices/${depositInvoice.id}/void`, { token: adminToken, body: { reason: 'wrong amount' } });
      is(v, 200);
      const g = await call('POST', '/invoices/generate', { token: adminToken, body: { lease: lease1 } });
      assert.strictEqual(g.body.created, 1);
      const g2 = await call('POST', '/invoices/generate', { token: adminToken, body: { lease: lease1 } });
      assert.strictEqual(g2.body.created, 0);
    });

    section('The books add up');
    await check('every invoice balance matches its payments, and no number is used twice', async () => {
      const drift = await pool.query(
        `SELECT i.invoice_number FROM invoices i
         LEFT JOIN (SELECT invoice_id, sum(amount) AS paid FROM payments WHERE status = 'completed' GROUP BY invoice_id) p ON p.invoice_id = i.id
         WHERE i.amount_paid <> COALESCE(p.paid, 0)`
      );
      assert.deepStrictEqual(drift.rows, [], 'an invoice shows a different paid amount than its payments add up to');
      const wrong = await pool.query("SELECT invoice_number FROM invoices WHERE status <> 'void' AND balance <> total - amount_paid");
      assert.deepStrictEqual(wrong.rows, []);
      const dupInvoices = await pool.query('SELECT invoice_number FROM invoices GROUP BY invoice_number HAVING count(*) > 1');
      const dupReceipts = await pool.query('SELECT receipt_number FROM payments GROUP BY receipt_number HAVING count(*) > 1');
      assert.deepStrictEqual(dupInvoices.rows, []);
      assert.deepStrictEqual(dupReceipts.rows, []);
    });
    await check('bad or unknown ids are handled', async () => {
      is(await call('GET', '/leases/not-an-id', { token: managerToken }), 400);
      is(await call('GET', `/leases/${NOBODY}`, { token: managerToken }), 404);
      is(await call('GET', `/invoices/${NOBODY}`, { token: managerToken }), 404);
      is(await call('GET', `/payments/${NOBODY}`, { token: managerToken }), 404);
      is(await call('GET', '/invoices?lease=nope', { token: managerToken }), 400);
    });

    // =====================================================================================================
    //  PHASE 4: repair requests, files, reports, reminders, import, daily jobs
    // =====================================================================================================
    section('People for the repair checks');
    let maxId; // maintenance staff assigned to the work
    let miaId; // maintenance staff with no work
    let maxToken;
    let miaToken;
    let accountantToken;
    await check('two maintenance workers and an accountant are ready (their tokens are made directly, no sign-in needed)', async () => {
      const mkUser = (name, email, role) => call('POST', '/users', { token: adminToken, body: { name, email, role, password: 'Passw0rd!x' } });
      const max = await mkUser('Max Maintenance', 'max@check.test', 'maintenance');
      const mia = await mkUser('Mia Fixer', 'mia@check.test', 'maintenance');
      is(max, 201);
      is(mia, 201);
      maxId = max.body.id;
      miaId = mia.body.id;
      const alan = (await pool.query("SELECT id FROM users WHERE email = 'alan@check.test'")).rows[0];
      maxToken = signAccessToken({ id: maxId, role: 'maintenance' });
      miaToken = signAccessToken({ id: miaId, role: 'maintenance' });
      accountantToken = signAccessToken({ id: alan.id, role: 'accountant' });
    });

    section('Repair requests');
    let req1; // raised by the tenant
    let req2; // common area, raised by staff
    let req3; // raised by staff for the tenant's unit
    const raise = (token, body) => call('POST', '/maintenance', { token, body });
    await check('a tenant raises a request for their own unit and sees a trimmed view of it', async () => {
      const r = await raise(tenantToken, { title: 'Leaking tap', description: 'The kitchen tap drips all night', category: 'plumbing', priority: 'high' });
      is(r, 201);
      req1 = r.body;
      assert.match(req1.requestNumber, /^MNT-\d{4}-\d{5}$/);
      assert.strictEqual(req1.source, 'tenant');
      assert.strictEqual(req1.status, 'open');
      assert.strictEqual(req1.priorityRank, 3);
      assert.strictEqual(req1.property.name, 'Palm Court');
      assert.strictEqual(req1.unit.unitNumber, 'L1');
      assert.strictEqual(req1.tenant.name, 'Lena Lease');
      assert.ok(!('phone' in req1.tenant), 'tenants do not get contact numbers');
      for (const hidden of ['estimatedCost', 'actualCost', 'chargedInvoice', 'resolutionNotes', 'reportedBy']) assert.ok(!(hidden in req1), `${hidden} must be hidden from tenants`);
      assert.deepStrictEqual(Object.keys(req1.statusHistory[0]).sort(), ['changedAt', 'status']);
    });
    await check('a tenant cannot raise a request for a unit that is not theirs', async () => {
      is(await raise(tenantToken, { title: 'Not mine', description: 'x', unit: u.L2 }), 400);
    });
    await check('staff raise requests for a common area and for a unit (the tenant is filled in from the lease)', async () => {
      const common = await raise(managerToken, { title: 'Lobby light out', description: 'Bulb in the lobby is dead', property: prop2, category: 'electrical', priority: 'urgent' });
      is(common, 201);
      req2 = common.body;
      assert.ok(!('unit' in req2) && !('tenant' in req2));
      assert.strictEqual(req2.source, 'staff');
      assert.strictEqual(req2.reportedBy, managerId);
      const unit = await raise(managerToken, { title: 'AC is noisy', description: 'Rattling noise from the AC', unit: u.L1, category: 'hvac' });
      is(unit, 201);
      req3 = unit.body;
      assert.strictEqual(req3.tenant.name, 'Lena Lease');
      assert.strictEqual(req3.tenant.phone, '0501111100', 'staff do see the phone number');
      assert.strictEqual(req3.priority, 'medium');
    });
    await check('bad requests are refused: nothing to attach to, a unit that is not in that property', async () => {
      is(await raise(managerToken, { title: 'Nothing', description: 'x' }), 400);
      is(await raise(managerToken, { title: 'Mismatch', description: 'x', unit: u.L1, property: NOBODY }), 400);
      is(await raise(managerToken, { title: 'Common with tenant', description: 'x', property: prop2, tenant: t.lena }), 400);
      is(await raise(managerToken, { title: 'Ghost', description: 'x', unit: NOBODY }), 400);
    });
    await check('the list sorts by urgency, filters, searches, and leaves out comments and history', async () => {
      const byPriority = await call('GET', '/maintenance?sort=priority', { token: managerToken });
      is(byPriority, 200);
      assert.deepStrictEqual(byPriority.body.data.map((r) => r.id), [req2.id, req1.id, req3.id]);
      assert.ok(byPriority.body.data.every((r) => !('comments' in r) && !('statusHistory' in r)));
      assert.strictEqual(byPriority.body.data[0].property.name, 'Palm Court');
      assert.strictEqual((await call('GET', '/maintenance?open=true', { token: managerToken })).body.meta.total, 3);
      assert.strictEqual((await call('GET', '/maintenance?unassigned=true', { token: managerToken })).body.meta.total, 3);
      assert.deepStrictEqual((await call('GET', '/maintenance?search=TAP', { token: managerToken })).body.data.map((r) => r.id), [req1.id]);
      assert.deepStrictEqual((await call('GET', '/maintenance?priority=urgent', { token: managerToken })).body.data.map((r) => r.id), [req2.id]);
      assert.strictEqual((await call('GET', `/maintenance?property=${prop2}&sort=oldest`, { token: managerToken })).body.data[0].id, req1.id);
      assert.strictEqual((await call('GET', '/maintenance', { token: accountantToken })).body.meta.total, 3, 'an accountant may look');
    });
    await check('a tenant sees only their own requests, with costs and notes left out of the list', async () => {
      is(await call('GET', '/maintenance', { token: tenantToken }), 403);
      const mine = await call('GET', '/maintenance/mine', { token: tenantToken });
      is(mine, 200);
      assert.deepStrictEqual(mine.body.data.map((r) => r.id).sort(), [req1.id, req3.id].sort());
      assert.ok(mine.body.data.every((r) => !('comments' in r) && !('actualCost' in r) && !('reportedBy' in r)));
      is(await call('GET', `/maintenance/${req1.id}`, { token: tenantToken }), 200);
      is(await call('GET', `/maintenance/${req2.id}`, { token: tenantToken }), 404); // someone else's / common area
    });
    await check('assigning: only a maintenance worker, only by a manager; the status follows', async () => {
      is(await call('POST', `/maintenance/${req1.id}/assign`, { token: managerToken, body: { assignedTo: tenantUserId } }), 400);
      is(await call('POST', `/maintenance/${req1.id}/assign`, { token: maxToken, body: { assignedTo: maxId } }), 403);
      const r = await call('POST', `/maintenance/${req1.id}/assign`, { token: managerToken, body: { assignedTo: maxId, note: 'Please go tomorrow', scheduledFor: ymd(addDays(today, 1)) } });
      is(r, 200);
      assert.strictEqual(r.body.status, 'assigned');
      assert.strictEqual(r.body.assignedTo.name, 'Max Maintenance');
      assert.ok(r.body.assignedAt && r.body.scheduledFor);
      assert.deepStrictEqual(r.body.statusHistory.map((h) => h.status), ['open', 'assigned']);
      assert.match(r.body.statusHistory[1].note, /Assigned to Max Maintenance: Please go tomorrow/);
      const people = await call('GET', '/maintenance/assignees', { token: managerToken });
      is(people, 200);
      assert.deepStrictEqual(people.body.map((p) => p.name), ['Max Maintenance', 'Mia Fixer']);
      assert.strictEqual((await call('GET', '/maintenance?unassigned=true', { token: managerToken })).body.meta.total, 2);
    });
    await check('a maintenance worker sees only the work assigned to them', async () => {
      const list = await call('GET', '/maintenance?unassigned=true', { token: maxToken }); // the filter must not widen what they see
      is(list, 200);
      assert.deepStrictEqual(list.body.data.map((r) => r.id), [req1.id]);
      is(await call('GET', `/maintenance/${req1.id}`, { token: maxToken }), 200);
      is(await call('GET', `/maintenance/${req2.id}`, { token: maxToken }), 404);
      is(await call('GET', `/maintenance/${req1.id}`, { token: miaToken }), 404);
      assert.strictEqual((await call('GET', '/maintenance', { token: miaToken })).body.meta.total, 0);
    });
    await check('the status moves only along allowed paths, and only for the roles that may', async () => {
      is(await call('POST', `/maintenance/${req1.id}/status`, { token: tenantToken, body: { status: 'in_progress' } }), 403);
      is(await call('POST', `/maintenance/${req1.id}/status`, { token: tenantToken, body: { status: 'closed' } }), 409);
      is(await call('POST', `/maintenance/${req1.id}/status`, { token: maxToken, body: { status: 'resolved' } }), 409); // must start work first
      const started = await call('POST', `/maintenance/${req1.id}/status`, { token: maxToken, body: { status: 'in_progress', note: 'On my way' } });
      is(started, 200);
      assert.strictEqual(started.body.status, 'in_progress');
      is(await call('POST', `/maintenance/${req1.id}/status`, { token: maxToken, body: { status: 'closed' } }), 409);
      is(await call('POST', `/maintenance/${req2.id}/status`, { token: managerToken, body: { status: 'assigned' } }), 400); // no assignee yet
    });
    await check('a worker can record cost and notes, but not rewrite the request', async () => {
      is(await call('PATCH', `/maintenance/${req1.id}`, { token: maxToken, body: { title: 'Changed title' } }), 403);
      const ok = await call('PATCH', `/maintenance/${req1.id}`, { token: maxToken, body: { actualCost: 150, resolutionNotes: 'New washer fitted' } });
      is(ok, 200);
      assert.strictEqual(ok.body.actualCost, 150);
      const done = await call('POST', `/maintenance/${req1.id}/status`, { token: maxToken, body: { status: 'resolved', actualCost: 120, resolutionNotes: 'Replaced the cartridge' } });
      is(done, 200);
      assert.strictEqual(done.body.status, 'resolved');
      assert.ok(done.body.resolvedAt);
      assert.strictEqual(done.body.actualCost, 120);
    });
    await check('comments: a tenant sees theirs and staff replies, never the internal notes', async () => {
      const mine = await call('POST', `/maintenance/${req1.id}/comments`, { token: tenantToken, body: { message: 'Thank you!', internal: true } });
      is(mine, 201);
      is(await call('POST', `/maintenance/${req1.id}/comments`, { token: maxToken, body: { message: 'Part was cheap', internal: true } }), 201);
      is(await call('POST', `/maintenance/${req1.id}/comments`, { token: maxToken, body: { message: 'All fixed now' } }), 201);
      const seenByTenant = await call('GET', `/maintenance/${req1.id}`, { token: tenantToken });
      assert.deepStrictEqual(seenByTenant.body.comments.map((c) => c.message), ['Thank you!', 'All fixed now']);
      assert.ok(seenByTenant.body.comments.every((c) => !('internal' in c)));
      const seenByManager = await call('GET', `/maintenance/${req1.id}`, { token: managerToken });
      assert.deepStrictEqual(seenByManager.body.comments.map((c) => [c.message, c.internal]), [['Thank you!', false], ['Part was cheap', true], ['All fixed now', false]]);
      assert.strictEqual(seenByManager.body.comments[1].author.name, 'Max Maintenance');
      assert.strictEqual(seenByManager.body.comments[1].authorRole, 'maintenance');
      assert.ok(seenByManager.body.comments[0].id, 'every comment has an id');
    });
    await check('two people commenting at the same moment: both comments are kept', async () => {
      await Promise.all([
        call('POST', `/maintenance/${req3.id}/comments`, { token: managerToken, body: { message: 'First' } }),
        call('POST', `/maintenance/${req3.id}/comments`, { token: tenantToken, body: { message: 'Second' } }),
        call('POST', `/maintenance/${req3.id}/comments`, { token: adminToken, body: { message: 'Third' } }),
      ]);
      const r = await call('GET', `/maintenance/${req3.id}`, { token: managerToken });
      assert.deepStrictEqual(r.body.comments.map((c) => c.message).sort(), ['First', 'Second', 'Third']);
    });
    await check('a manager can reprioritise (the rank follows) and set the estimate', async () => {
      const r = await call('PATCH', `/maintenance/${req3.id}`, { token: managerToken, body: { priority: 'low', estimatedCost: 99.5 } });
      is(r, 200);
      assert.strictEqual(r.body.priorityRank, 1);
      assert.strictEqual(r.body.estimatedCost, 99.5);
    });
    await check('the repair can be billed to the tenant once, after the work is done', async () => {
      is(await call('POST', `/maintenance/${req3.id}/charge-tenant`, { token: managerToken, body: {} }), 409); // not resolved yet
      is(await call('POST', `/maintenance/${req2.id}/charge-tenant`, { token: managerToken, body: {} }), 400); // a common area has no tenant
      const r = await call('POST', `/maintenance/${req1.id}/charge-tenant`, { token: managerToken, body: {} });
      is(r, 200);
      assert.strictEqual(r.body.chargedAmount, 120);
      assert.match(r.body.chargedInvoice.invoiceNumber, /^INV-/);
      assert.strictEqual(r.body.chargedInvoice.status, 'open');
      assert.strictEqual(r.body.chargedInvoice.balance, 120);
      const inv = await call('GET', `/invoices/${r.body.chargedInvoice.id}`, { token: managerToken });
      assert.strictEqual(inv.body.total, 120);
      assert.strictEqual(inv.body.lineItems[0].type, 'maintenance');
      assert.match(inv.body.lineItems[0].description, /^Maintenance MNT-/);
      is(await call('POST', `/maintenance/${req1.id}/charge-tenant`, { token: managerToken, body: {} }), 409); // not twice
      const hidden = await call('GET', `/maintenance/${req1.id}`, { token: tenantToken });
      assert.ok(!('chargedInvoice' in hidden.body), 'the tenant view does not show the charge');
    });
    await check('a finished request can be closed, then not edited until it is reopened', async () => {
      is(await call('POST', `/maintenance/${req1.id}/status`, { token: managerToken, body: { status: 'closed' } }), 200);
      is(await call('PATCH', `/maintenance/${req1.id}`, { token: managerToken, body: { priority: 'low' } }), 409);
      is(await call('POST', `/maintenance/${req1.id}/comments`, { token: tenantToken, body: { message: 'Hello?' } }), 409);
      const reopened = await call('POST', `/maintenance/${req1.id}/status`, { token: managerToken, body: { status: 'open' } });
      is(reopened, 200);
      assert.ok(!('assignedTo' in reopened.body) && !('resolvedAt' in reopened.body) && !('closedAt' in reopened.body), 'reopening clears the assignment and the dates');
      is(await call('GET', `/maintenance/${req1.id}`, { token: maxToken }), 404); // no longer assigned to Max
    });
    await check('bad ids are handled', async () => {
      is(await call('GET', '/maintenance/not-an-id', { token: managerToken }), 400);
      is(await call('GET', `/maintenance/${NOBODY}`, { token: managerToken }), 404);
    });

    // ---- attachments -----------------------------------------------------------------------------------
    section('Photos and documents');
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not really a picture but it starts like one')]);
    const attach = async (token, ownerType, owner, name, bytes) => {
      const res = await fetch(`${origin}/attachments?ownerType=${ownerType}&owner=${owner}&name=${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: bytes,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    let photoByTenant;
    let photoByStaff;
    await check('a tenant adds a photo to their own open request', async () => {
      const r = await attach(tenantToken, 'maintenance', req3.id, '../../tap photo.exe', PNG);
      is(r, 201);
      photoByTenant = r.body;
      assert.strictEqual(r.body.originalName, 'tap photo.png', 'the name is made safe and ends in what the file really is');
      assert.strictEqual(r.body.mimeType, 'image/png');
      assert.strictEqual(r.body.size, PNG.length);
      assert.strictEqual(r.body.owner, req3.id);
      assert.strictEqual(r.body.uploadedBy.name, 'Tom Tenant');
      assert.strictEqual(r.body.canDelete, true);
      assert.ok(!('storedName' in r.body) && !('stored_name' in r.body), 'the name on disk stays private');
    });
    await check('only pictures and PDFs are accepted', async () => {
      is(await attach(tenantToken, 'maintenance', req3.id, 'notes.txt', Buffer.from('just some plain text, nothing else')), 400);
      is(await attach(tenantToken, 'maintenance', req3.id, 'empty.png', Buffer.alloc(0)), 400);
    });
    await check('staff add a file; the list shows who can do what', async () => {
      const r = await attach(managerToken, 'maintenance', req3.id, 'quote.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('fake pdf body')]));
      is(r, 201);
      photoByStaff = r.body;
      const list = await call('GET', `/attachments?ownerType=maintenance&owner=${req3.id}`, { token: tenantToken });
      is(list, 200);
      assert.strictEqual(list.body.data.length, 2);
      assert.strictEqual(list.body.canUpload, true);
      assert.strictEqual(list.body.maxPerOwner, 20);
      const byId = Object.fromEntries(list.body.data.map((a) => [a.id, a]));
      assert.strictEqual(byId[photoByTenant.id].canDelete, true, 'a tenant may remove their own photo');
      assert.strictEqual(byId[photoByStaff.id].canDelete, false, 'but not the staff member\'s file');
    });
    await check('the file can be downloaded by people who may see the request, and by nobody else', async () => {
      const res = await fetch(`${origin}/attachments/${photoByTenant.id}/file`, { headers: { Authorization: `Bearer ${tenantToken}` } });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers.get('content-type'), 'image/png');
      assert.match(res.headers.get('content-security-policy') || '', /sandbox/);
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(PNG), 'the bytes must come back unchanged');
      is(await call('GET', `/attachments/${photoByTenant.id}/file`, { token: miaToken }), 404); // not assigned to her
      is(await call('GET', `/attachments?ownerType=maintenance&owner=${req3.id}`, { token: miaToken }), 404);
      is(await call('GET', `/attachments/${NOBODY}/file`, { token: managerToken }), 404);
    });
    await check('lease and tenant documents: a tenant may look at their lease files but not add any', async () => {
      const staff = await attach(managerToken, 'lease', lease1, 'contract.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('contract')]));
      is(staff, 201);
      const list = await call('GET', `/attachments?ownerType=lease&owner=${lease1}`, { token: tenantToken });
      is(list, 200);
      assert.strictEqual(list.body.data.length, 1);
      assert.strictEqual(list.body.canUpload, false);
      is(await attach(tenantToken, 'lease', lease1, 'mine.png', PNG), 403);
      is(await call('GET', `/attachments?ownerType=lease&owner=${lease2}`, { token: tenantToken }), 404);
      is(await call('GET', `/attachments?ownerType=tenant&owner=${t.lena}`, { token: tenantToken }), 404); // office staff only
    });
    await check('removing a file also removes it from the disk; a tenant cannot remove staff files', async () => {
      const stored = async (id) => (await pool.query('SELECT stored_name FROM attachments WHERE id = $1', [id])).rows[0].stored_name;
      const tenantFile = path.join(uploadDir, 'maintenance', await stored(photoByTenant.id));
      assert.ok(fs.existsSync(tenantFile), 'the file should be on disk');
      is(await call('DELETE', `/attachments/${photoByStaff.id}`, { token: tenantToken }), 403);
      is(await call('DELETE', `/attachments/${photoByTenant.id}`, { token: tenantToken }), 204);
      assert.ok(!fs.existsSync(tenantFile), 'the file should be gone from the disk');
      is(await call('DELETE', `/attachments/${photoByStaff.id}`, { token: managerToken }), 204);
      is(await call('DELETE', `/attachments/${photoByStaff.id}`, { token: managerToken }), 404);
    });
    await check('deleting a tenant takes their documents with them', async () => {
      const doc = await attach(managerToken, 'tenant', t.ian, 'passport.png', PNG);
      is(doc, 201);
      const stored = (await pool.query('SELECT stored_name FROM attachments WHERE id = $1', [doc.body.id])).rows[0].stored_name;
      const file = path.join(uploadDir, 'tenant', stored);
      assert.ok(fs.existsSync(file));
      is(await call('DELETE', `/tenants/${t.ian}`, { token: adminToken }), 204);
      assert.ok(!fs.existsSync(file), 'the passport copy must not stay behind');
      assert.strictEqual((await pool.query("SELECT count(*) AS n FROM attachments WHERE owner_type = 'tenant'")).rows[0].n, 0);
    });

    // ---- reports -----------------------------------------------------------------------------------------
    section('Reports');
    const sql = async (text, params = []) => (await pool.query(text, params)).rows[0];
    // fetch().text() throws away a leading byte-order mark, which these CSV files are meant to start with
    const rawText = async (res) => Buffer.from(await res.arrayBuffer()).toString('utf8');
    await check('the dashboard figures agree with the records', async () => {
      const d = await call('GET', '/reports/dashboard', { token: managerToken });
      is(d, 200);
      assert.strictEqual(d.body.currency, 'AED');
      assert.deepStrictEqual(d.body.portfolio.units, { total: 3, occupied: 1, vacant: 2, maintenance: 0 });
      assert.strictEqual(d.body.portfolio.occupancyRate, 33.3);
      assert.strictEqual(d.body.portfolio.properties, 1);
      assert.strictEqual(d.body.leases.active, 1);
      assert.strictEqual(d.body.rent.monthlyRentRoll, 3300);
      assert.strictEqual(d.body.rent.potentialMonthlyRent, 3000 + 2000 + 2500);
      assert.strictEqual(d.body.rent.vacantMonthlyRent, 2000 + 2500);
      const owed = await sql("SELECT sum(balance) AS total, count(*) AS n FROM invoices WHERE status IN ('open', 'partially_paid')");
      assert.strictEqual(d.body.receivables.outstanding, owed.total);
      assert.strictEqual(d.body.receivables.outstandingInvoices, owed.n);
      const month = await sql("SELECT coalesce(sum(amount), 0) AS total FROM payments WHERE status = 'completed' AND paid_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'");
      assert.strictEqual(d.body.collections.thisMonth, month.total);
      assert.deepStrictEqual(d.body.maintenance, { open: 3, urgent: 1, unassigned: 3, inProgress: 0 });
      is(await call('GET', '/reports/dashboard', { token: accountantToken }), 200);
      is(await call('GET', '/reports/dashboard', { token: tenantToken }), 403);
      is(await call('GET', '/reports/dashboard', { token: maxToken }), 403);
    });
    await check('occupancy by property', async () => {
      const r = await call('GET', '/reports/occupancy', { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.properties.length, 1);
      const row = r.body.properties[0];
      assert.strictEqual(row.property, 'Palm Court');
      assert.strictEqual(row.propertyId, prop2);
      assert.deepStrictEqual([row.total, row.occupied, row.vacant, row.maintenance], [3, 1, 2, 0]);
      assert.strictEqual(row.vacantRent, 4500);
      assert.strictEqual(r.body.totals.occupancyRate, 33.3);
      assert.strictEqual((await call('GET', `/reports/occupancy?property=${NOBODY}`, { token: managerToken })).body.properties.length, 0);
    });
    await check('the rent roll lists active leases with what each still owes, and exports to CSV', async () => {
      const r = await call('GET', '/reports/rent-roll', { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.rows.length, 1);
      const row = r.body.rows[0];
      assert.strictEqual(row.leaseId, lease1);
      assert.strictEqual(row.tenant, 'Lena Lease');
      assert.strictEqual(row.unit, 'L1');
      assert.strictEqual(row.monthlyRent, 3300);
      assert.strictEqual(row.deposit, 1500);
      const owed = await sql("SELECT coalesce(sum(balance), 0) AS total FROM invoices WHERE lease_id = $1 AND status IN ('open', 'partially_paid')", [lease1]);
      assert.strictEqual(row.outstanding, owed.total);
      const csv = await fetch(`${origin}/reports/rent-roll?format=csv`, { headers: { Authorization: `Bearer ${managerToken}` } });
      assert.strictEqual(csv.status, 200);
      assert.match(csv.headers.get('content-type'), /text\/csv/);
      const text = await rawText(csv);
      assert.ok(text.startsWith('\uFEFFProperty,Unit,Tenant'), 'the CSV starts with its header row');
      assert.match(text, /Palm Court,L1,Lena Lease/);
    });
    await check('income by month, property and payment method all add up to the payments', async () => {
      const total = (await sql("SELECT coalesce(sum(amount), 0) AS total, count(*) AS n FROM payments WHERE status = 'completed'"));
      const byMonth = await call('GET', '/reports/income', { token: managerToken });
      is(byMonth, 200);
      assert.strictEqual(byMonth.body.rows.length, 12, 'twelve months, with no gaps');
      assert.strictEqual(byMonth.body.totals.collected, total.total);
      assert.strictEqual(byMonth.body.totals.payments, total.n);
      assert.strictEqual(byMonth.body.rows[11].month, ymd(today).slice(0, 7));
      assert.strictEqual(byMonth.body.rows[11].collected, total.total, 'everything was paid this month');
      const byProperty = await call('GET', '/reports/income?groupBy=property', { token: managerToken });
      assert.deepStrictEqual(byProperty.body.rows.map((r) => [r.property, r.collected]), [['Palm Court', total.total]]);
      const byMethod = await call('GET', '/reports/income?groupBy=method', { token: managerToken });
      assert.strictEqual(byMethod.body.totals.collected, total.total);
      assert.deepStrictEqual(byMethod.body.rows.map((r) => r.method).sort(), ['cash', 'cheque']);
      const narrow = await call('GET', `/reports/income?from=${ymd(addDays(today, -400))}&to=${ymd(addDays(today, -380))}`, { token: managerToken });
      assert.strictEqual(narrow.body.totals.collected, 0);
      is(await call('GET', `/reports/income?from=${ymd(today)}&to=${ymd(addDays(today, -5))}`, { token: managerToken }), 400);
      const csv = await fetch(`${origin}/reports/income?groupBy=method&format=csv`, { headers: { Authorization: `Bearer ${managerToken}` } });
      assert.match(await csv.text(), /cash/);
    });
    await check('the ageing report sorts what is owed into age groups', async () => {
      const owed = await sql("SELECT coalesce(sum(balance), 0) AS total, count(*) AS n FROM invoices WHERE status IN ('open', 'partially_paid') AND balance > 0");
      const r = await call('GET', '/reports/aging', { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.total, owed.total);
      assert.strictEqual(r.body.count, owed.n);
      assert.deepStrictEqual(r.body.buckets.map((b) => b.key), ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus']);
      assert.strictEqual(r.body.buckets.reduce((s, b) => s + b.amount, 0), owed.total);
      assert.ok(r.body.tenants.length >= 1 && r.body.tenants[0].name);
      assert.ok(!('rows' in r.body), 'invoice-level rows are only in the CSV');
      const csv = await fetch(`${origin}/reports/aging?format=csv`, { headers: { Authorization: `Bearer ${managerToken}` } });
      assert.match(await rawText(csv), /^\uFEFFInvoice,Tenant,Property,Unit,Due date,Days overdue/);
    });
    await check('the repair report counts by status, category and priority', async () => {
      const r = await call('GET', '/reports/maintenance', { token: managerToken });
      is(r, 200);
      assert.strictEqual(r.body.created, 3);
      assert.strictEqual(r.body.byStatus.open, 3);
      assert.strictEqual(r.body.byStatus.closed, 0);
      assert.deepStrictEqual([r.body.byCategory.plumbing, r.body.byCategory.electrical, r.body.byCategory.hvac], [1, 1, 1]);
      assert.deepStrictEqual([r.body.byPriority.urgent, r.body.byPriority.low], [1, 1]);
      assert.strictEqual(r.body.resolved.count, 0, 'the request was reopened, so it counts as not resolved');
      assert.strictEqual(r.body.backlog.openNow, 3);
      assert.strictEqual(r.body.backlog.openOlderThan7Days, 0);
    });

    // ---- reminders -----------------------------------------------------------------------------------------
    section('Reminders');
    let lenaDeposit; // due today
    let lenaRepairBill; // due in two weeks
    let omarBill; // due in five days
    await check('with no email set up, the status says so and nothing is sent', async () => {
      const st = await call('GET', '/reminders/status', { token: adminToken });
      is(st, 200);
      assert.strictEqual(st.body.configured, false);
      is(await call('GET', '/reminders/status', { token: managerToken }), 403);
      const run = await call('POST', '/reminders/run', { token: adminToken });
      is(run, 200);
      assert.strictEqual(run.body.sent, 0);
      assert.strictEqual(run.body.off, true);
      const all = (await pool.query("SELECT id, type, tenant_id, due_date, total FROM invoices WHERE status IN ('open', 'partially_paid')")).rows;
      lenaDeposit = all.find((i) => i.type === 'deposit');
      lenaRepairBill = all.find((i) => i.total === 120);
      omarBill = all.find((i) => i.total === 70);
      assert.ok(lenaDeposit && lenaRepairBill && omarBill, 'the three open invoices are there');
      is(await call('POST', `/invoices/${lenaDeposit.id}/remind`, { token: managerToken }), 409);
    });
    await check('a WhatsApp link needs a usable phone number, and uses the default country code', async () => {
      const bad = await call('GET', `/invoices/${lenaDeposit.id}/whatsapp`, { token: managerToken });
      is(bad, 409);
      assert.match(bad.body.error.message, /cannot be used for WhatsApp/);
      is(await call('PATCH', '/settings', { token: adminToken, body: { reminders: { countryCode: '971' } } }), 200);
      const ok = await call('GET', `/invoices/${lenaDeposit.id}/whatsapp`, { token: managerToken });
      is(ok, 200);
      assert.strictEqual(ok.body.to, '971501111100');
      assert.match(ok.body.url, /^https:\/\/wa\.me\/971501111100\?text=/);
      assert.strictEqual(ok.body.kind, 'upcoming');
      is(await call('GET', `/invoices/${(await pool.query("SELECT id FROM invoices WHERE status = 'paid' LIMIT 1")).rows[0].id}/whatsapp`, { token: managerToken }), 409);
    });

    const sent = [];
    const real = { isConfigured: mailer.isConfigured, send: mailer.send };
    mailer.isConfigured = () => true;
    mailer.send = async (message) => {
      sent.push(message);
    };
    try {
      await check('the nightly run emails what is due, once, and skips tenants without an email address', async () => {
        is(await call('PATCH', '/settings', { token: adminToken, body: { reminders: { enabled: true, daysBefore: 3, overdueEnabled: true, overdueEveryDays: 7 } } }), 200);
        is(await call('PATCH', `/tenants/${t.lena}`, { token: managerToken, body: { email: 'lena@rent.test' } }), 200);
        const first = await call('POST', '/reminders/run', { token: adminToken });
        is(first, 200);
        assert.strictEqual(first.body.sent, 1, 'only the deposit is due within three days');
        assert.strictEqual(sent[0].to, 'lena@rent.test');
        assert.match(sent[0].subject, /^Rent reminder:/);
        assert.match(sent[0].text, /Hello Lena Lease,/);
        const second = await call('POST', '/reminders/run', { token: adminToken });
        assert.strictEqual(second.body.sent, 0, 'never the same reminder twice');
        assert.strictEqual(sent.length, 1);
        const rec = (await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaDeposit.id])).reminders;
        assert.ok(rec.upcomingAt && rec.lastSentAt);
      });
      await check('once the invoice is late, a late-payment reminder goes out, then waits a week', async () => {
        await pool.query('UPDATE invoices SET due_date = $2 WHERE id = $1', [lenaDeposit.id, addDays(today, -10)]);
        const r = await call('POST', '/reminders/run', { token: adminToken });
        assert.strictEqual(r.body.sent, 1);
        assert.match(sent[1].subject, /^Payment overdue:/);
        assert.match(sent[1].text, /10 days late/);
        assert.strictEqual((await call('POST', '/reminders/run', { token: adminToken })).body.sent, 0);
        const rec = (await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaDeposit.id])).reminders;
        assert.strictEqual(rec.overdueCount, 1);
      });
      await check('if the email fails, the reminder is given back and tried again next time', async () => {
        await pool.query("UPDATE invoices SET reminders = jsonb_set(reminders, '{lastOverdueAt}', to_jsonb($2::text)) WHERE id = $1", [lenaDeposit.id, addDays(today, -8).toISOString()]);
        const before = (await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaDeposit.id])).reminders;
        mailer.send = async () => {
          throw new Error('mail server is down');
        };
        const failed = await call('POST', '/reminders/run', { token: adminToken });
        assert.strictEqual(failed.body.failed, 1);
        assert.deepStrictEqual(failed.body.errors, ['mail server is down']);
        assert.deepStrictEqual((await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaDeposit.id])).reminders, before, 'nothing may look as if it was sent');
        mailer.send = async (message) => {
          sent.push(message);
        };
        assert.strictEqual((await call('POST', '/reminders/run', { token: adminToken })).body.sent, 1);
        assert.strictEqual((await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaDeposit.id])).reminders.overdueCount, 2);
      });
      await check('a person can send one reminder now; a second one straight after is refused', async () => {
        const r = await call('POST', `/invoices/${lenaRepairBill.id}/remind`, { token: managerToken });
        is(r, 200);
        assert.deepStrictEqual(r.body, { sentTo: 'lena@rent.test', kind: 'upcoming' });
        is(await call('POST', `/invoices/${lenaRepairBill.id}/remind`, { token: managerToken }), 409);
        const noEmail = await call('POST', `/invoices/${omarBill.id}/remind`, { token: managerToken });
        is(noEmail, 409);
        assert.match(noEmail.body.error.message, /has no email address/);
        assert.ok((await sql('SELECT reminders FROM invoices WHERE id = $1', [lenaRepairBill.id])).reminders.upcomingAt);
      });
      await check('a test email can be sent to any address, but a bad address is refused', async () => {
        const ok = await call('POST', '/reminders/test', { token: adminToken, body: { to: 'office@rent.test' } });
        is(ok, 200);
        assert.strictEqual(sent[sent.length - 1].to, 'office@rent.test');
        is(await call('POST', '/reminders/test', { token: adminToken, body: { to: 'not an email' } }), 400);
      });
    } finally {
      mailer.isConfigured = real.isConfigured;
      mailer.send = real.send;
    }

    // ---- import --------------------------------------------------------------------------------------------
    section('Importing from a spreadsheet');
    const csvPost = async (token, kind, text, dry) => {
      const res = await fetch(`${origin}/import/${kind}${dry ? '?dryRun=true' : ''}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/csv' },
        body: text,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    await check('every kind has a template; only managers and admins may import', async () => {
      for (const kind of ['properties', 'units', 'tenants', 'leases']) is(await call('GET', `/import/${kind}/template`, { token: managerToken }), 200);
      is(await call('GET', '/import/nonsense/template', { token: managerToken }), 404);
      is(await call('GET', '/import/properties/template', { token: accountantToken }), 403);
      is(await csvPost(tenantToken, 'properties', 'Name\nX', true), 403);
    });
    await check('a check run reports problems and what already exists, and changes nothing', async () => {
      const file = [
        'Name,Type,Address line 1,City,Country',
        'Sunset Villas,residential,12 Beach Road,Dubai,UAE',
        'Palm Court,residential,5 Palm Road,Dubai,UAE',
        ',residential,No Name Street,Dubai,UAE',
        'Sunset Villas,residential,12 Beach Road,Dubai,UAE',
      ].join('\n');
      const r = await csvPost(managerToken, 'properties', file, true);
      is(r, 200);
      assert.strictEqual(r.body.total, 4);
      assert.strictEqual(r.body.willCreate, 1);
      assert.deepStrictEqual(r.body.skipped.map((x) => x.row), [3]);
      assert.deepStrictEqual(r.body.errors.map((e) => e.row).sort(), [4, 5]);
      assert.match(r.body.errors.find((e) => e.row === 5).message, /Same as row 2/);
      assert.strictEqual((await sql('SELECT count(*) AS n FROM properties')).n, 1, 'a check run must not save anything');
      is(await csvPost(managerToken, 'properties', file, false), 400); // problems: nothing is imported
      assert.strictEqual((await sql('SELECT count(*) AS n FROM properties')).n, 1);
      is(await csvPost(managerToken, 'properties', 'Name,Type\nOnly,residential', true), 400); // missing columns
      is(await csvPost(managerToken, 'properties', '', true), 400);
    });
    await check('properties, units, tenants and leases import in that order, and importing twice adds nothing', async () => {
      const props = await csvPost(managerToken, 'properties', 'Name,Address line 1,City,Country\nSunset Villas,12 Beach Road,Dubai,UAE\nPalm Court,5 Palm Road,Dubai,UAE', false);
      is(props, 201);
      assert.deepStrictEqual([props.body.created, props.body.skipped], [1, 1]);

      const units = await csvPost(managerToken, 'units', 'Property,Unit number,Monthly rent,Deposit,Bedrooms\nSunset Villas,S1,3200,1600,2\nSunset Villas,S2,2800,0,1\nPalm Court,L1,3000,1500,1', false);
      is(units, 201);
      assert.deepStrictEqual([units.body.created, units.body.skipped], [2, 1]);
      const s1 = await sql("SELECT u.rent_amount, u.bedrooms, u.status FROM units u JOIN properties p ON p.id = u.property_id WHERE p.name = 'Sunset Villas' AND u.unit_number = 'S1'");
      assert.deepStrictEqual([s1.rent_amount, s1.bedrooms, s1.status], [3200, 2, 'vacant']);

      const tenants = await csvPost(managerToken, 'tenants', 'Name,Phone,Email\nImp Orter,+971 50 123 0000,Imp@Rent.test\nSam Spade,0504445555,', false);
      is(tenants, 201);
      assert.strictEqual(tenants.body.created, 2);
      assert.strictEqual((await sql("SELECT email FROM tenants WHERE name = 'Imp Orter'")).email, 'imp@rent.test');
      assert.strictEqual((await csvPost(managerToken, 'tenants', 'Name,Phone,Email\nImp Orter,+971501230000,imp@rent.test', false)).body.created, 0);

      const lease = `Property,Unit number,Tenant email or phone,Start date,End date,Monthly rent,Status\nSunset Villas,S1,imp@rent.test,${ymd(addDays(today, -30))},${ymd(addDays(today, 335))},3200,active`;
      const leases = await csvPost(managerToken, 'leases', lease, false);
      is(leases, 201);
      assert.strictEqual(leases.body.created, 1);
      const row = await sql("SELECT l.status, l.deposit_settled, l.bill_from, l.activated_at, u.status AS unit_status FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.unit_number = 'S1'");
      assert.strictEqual(row.status, 'active');
      assert.strictEqual(row.deposit_settled, true, 'an imported lease takes the deposit as already paid');
      assert.ok(row.bill_from > today, 'billing starts after the period that was already billed');
      assert.strictEqual(row.unit_status, 'occupied');
      assert.strictEqual((await csvPost(managerToken, 'leases', lease, false)).body.skipped, 1, 'the same lease again is just skipped');
    });
    await check('lease rows that clash, point to nothing, or cannot be active are refused with plain reasons', async () => {
      const head = 'Property,Unit number,Tenant email or phone,Start date,End date,Status\n';
      const file = head + [
        `Sunset Villas,S1,imp@rent.test,${ymd(addDays(today, 10))},${ymd(addDays(today, 200))},active`,
        `Nowhere Towers,S1,imp@rent.test,${ymd(addDays(today, 10))},${ymd(addDays(today, 200))},active`,
        `Sunset Villas,S9,imp@rent.test,${ymd(addDays(today, 10))},${ymd(addDays(today, 200))},active`,
        `Sunset Villas,S2,nobody@rent.test,${ymd(addDays(today, 10))},${ymd(addDays(today, 200))},active`,
        `Sunset Villas,S2,0504445555,${ymd(addDays(today, -400))},${ymd(addDays(today, -300))},active`,
        `Sunset Villas,S2,0504445555,${ymd(addDays(today, -400))},${ymd(addDays(today, -300))},expired`,
      ].join('\n');
      const r = await csvPost(managerToken, 'leases', file, true);
      is(r, 200);
      const why = Object.fromEntries(r.body.errors.map((e) => [e.row, e.message]));
      assert.match(why[2], /Overlaps an existing active lease/);
      assert.match(why[3], /Nowhere Towers/);
      assert.match(why[4], /S9/);
      assert.match(why[5], /nobody@rent.test/);
      assert.match(why[6], /ended in the past/);
      assert.strictEqual(why[7], undefined, 'an expired lease in the past is fine');
      assert.strictEqual(r.body.willCreate, 1);
    });
    await check('the data check lists what looks wrong in plain words', async () => {
      await pool.query("UPDATE units SET status = 'occupied' WHERE unit_number = 'S2'");
      const r = await call('GET', '/import/health', { token: managerToken });
      is(r, 200);
      assert.deepStrictEqual(r.body.counts, {
        units: (await sql('SELECT count(*) AS n FROM units')).n,
        tenants: (await sql('SELECT count(*) AS n FROM tenants WHERE is_active')).n,
        activeLeases: 2,
      });
      const titles = r.body.issues.map((i) => i.title);
      assert.ok(titles.includes('Units marked occupied that have no active lease'));
      assert.ok(titles.includes('Tenants with no email address'));
      assert.strictEqual(r.body.ok, false);
      await pool.query("UPDATE units SET status = 'vacant' WHERE unit_number = 'S2'");
    });

    // ---- the daily jobs --------------------------------------------------------------------------------------
    section('The daily jobs');
    await check('the daily run can be repeated without creating anything twice', async () => {
      const { runDaily } = require('./src/jobs');
      const log = console.log;
      console.log = () => {}; // the job reports what it did; keep this output tidy
      try {
        await runDaily();
        const afterFirst = (await sql('SELECT count(*) AS n FROM invoices')).n;
        await runDaily();
        assert.strictEqual((await sql('SELECT count(*) AS n FROM invoices')).n, afterFirst, 'a second run must not bill anything again');
      } finally {
        console.log = log;
      }
    });


    // ---- rent per day, per month or per year -----------------------------------------------------------------
    section('Rent per day, per month or per year');
    const ru = {};
    const rl = {};
    await check('a unit\'s rent can be per day, per month or per year; with no period it is monthly', async () => {
      const mkUnit = (unitNumber, rentAmount, rentPeriod) => call('POST', '/units', { token: managerToken, body: { property: prop2, unitNumber, rentAmount, ...(rentPeriod ? { rentPeriod } : {}) } });
      const y = await mkUnit('Y1', 24000, 'yearly');
      const d = await mkUnit('D1', 150, 'daily');
      const m = await mkUnit('M1', 2000);
      const y2 = await mkUnit('Y2', 12000, 'yearly');
      for (const r of [y, d, m, y2]) is(r, 201);
      assert.deepStrictEqual([y.body.rentPeriod, d.body.rentPeriod, m.body.rentPeriod], ['yearly', 'daily', 'monthly']);
      ru.Y1 = y.body.id;
      ru.D1 = d.body.id;
      ru.M1 = m.body.id;
      ru.Y2 = y2.body.id;
      is(await call('PATCH', `/units/${ru.M1}`, { token: managerToken, body: { rentPeriod: 'weekly' } }), 400);
      const changed = await call('PATCH', `/units/${ru.M1}`, { token: managerToken, body: { rentPeriod: 'daily', rentAmount: 70 } });
      assert.strictEqual(changed.body.rentPeriod, 'daily');
      is(await call('PATCH', `/units/${ru.M1}`, { token: managerToken, body: { rentPeriod: 'monthly', rentAmount: 2000 } }), 200);
    });
    await check('rent limits in the unit list compare the rent per month, whatever the unit is quoted in', async () => {
      // Y1 = 24000 a year = 2000 a month; D1 = 150 a day = 4562.50 a month
      const mid = await call('GET', `/units?property=${prop2}&minRent=4000&maxRent=5000`, { token: managerToken });
      assert.deepStrictEqual(mid.body.data.map((x) => x.unitNumber), ['D1']);
      const low = await call('GET', `/units?property=${prop2}&maxRent=2000`, { token: managerToken });
      // L2 = 2000 a month, M1 = 2000, Y1 = 24000 a year = 2000, Y2 = 12000 a year = 1000
      assert.deepStrictEqual(low.body.data.map((x) => x.unitNumber).sort(), ['L2', 'M1', 'Y1', 'Y2']);
    });
    await check('a lease takes the unit\'s rent and what it is per; a typed rent with no period is monthly', async () => {
      const mk = (unit, tenant, extra = {}) => call('POST', '/leases', { token: managerToken, body: { unit, tenant, startDate: ymd(leaseStart), endDate: ymd(leaseEnd), ...extra } });
      const y = await mk(ru.Y1, t.omar, { paymentFrequency: 'quarterly' });
      is(y, 201);
      assert.deepStrictEqual([y.body.rentAmount, y.body.rentPeriod], [24000, 'yearly']);
      rl.Y1 = y.body.id;
      const d = await mk(ru.D1, t.lena, { rentAmount: 150, rentPeriod: 'daily' });
      is(d, 201);
      assert.deepStrictEqual([d.body.rentAmount, d.body.rentPeriod], [150, 'daily']);
      rl.D1 = d.body.id;
      const typed = await mk(ru.Y2, t.omar, { rentAmount: 900 });
      is(typed, 201);
      assert.strictEqual(typed.body.rentPeriod, 'monthly', 'a rent typed in with no period is a monthly rent');
      rl.Y2 = typed.body.id;
      assert.strictEqual((await call('PATCH', `/leases/${rl.Y2}`, { token: managerToken, body: { rentPeriod: 'yearly', rentAmount: 12000 } })).body.rentPeriod, 'yearly');
      is(await call('PATCH', `/leases/${rl.Y2}`, { token: managerToken, body: { rentPeriod: 'fortnightly' } }), 400);
    });
    await check('yearly rent billed quarterly charges a quarter of the year', async () => {
      is(await call('POST', `/leases/${rl.Y1}/activate`, { token: managerToken }), 200);
      const inv = await call('GET', `/invoices?lease=${rl.Y1}`, { token: managerToken });
      assert.strictEqual(inv.body.meta.total, 1, 'the unit has no deposit; one quarter is current');
      assert.strictEqual(inv.body.data[0].total, 6000, '24000 a year, a quarter of it');
      assert.strictEqual(inv.body.data[0].lineItems[0].amount, 6000);
    });
    await check('daily rent billed monthly charges the days of that month', async () => {
      is(await call('POST', `/leases/${rl.D1}/activate`, { token: managerToken }), 200);
      const inv = await call('GET', `/invoices?lease=${rl.D1}`, { token: managerToken });
      assert.strictEqual(inv.body.meta.total, 1);
      const bill = inv.body.data[0];
      const days = Math.round((new Date(bill.periodEnd) - new Date(bill.periodStart)) / DAY) + 1;
      assert.ok(days >= 28 && days <= 31, `a month has ${days} days?`);
      assert.strictEqual(bill.total, 150 * days);
      assert.match(bill.lineItems[0].description, /^Rent \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
    });
    await check('what the rent is per cannot change on a live lease; renewing keeps it', async () => {
      is(await call('PATCH', `/leases/${rl.D1}`, { token: managerToken, body: { rentPeriod: 'monthly' } }), 400);
      const r = await call('POST', `/leases/${rl.D1}/renew`, { token: managerToken, body: { newEndDate: ymd(addDays(leaseEnd, 365)), newRentAmount: 200 } });
      is(r, 200);
      assert.deepStrictEqual([r.body.rentAmount, r.body.rentPeriod], [200, 'daily']);
      assert.strictEqual((await call('GET', `/invoices?lease=${rl.D1}`, { token: managerToken })).body.meta.total, 1, 'renewing does not bill the same days twice');
    });
    await check('reports add every rent up as a rent per month, and show the agreed rent next to it', async () => {
      const equivalent = (await sql("SELECT coalesce(sum(monthly_rent(rent_amount, rent_period)), 0) AS total FROM leases WHERE status = 'active'")).total;
      const roll = await call('GET', '/reports/rent-roll', { token: managerToken });
      is(roll, 200);
      const byUnit = Object.fromEntries(roll.body.rows.map((row) => [row.unit, row]));
      assert.deepStrictEqual([byUnit.Y1.monthlyRent, byUnit.Y1.rentAmount, byUnit.Y1.rentPeriod], [2000, 24000, 'yearly']);
      assert.deepStrictEqual([byUnit.D1.monthlyRent, byUnit.D1.rentAmount, byUnit.D1.rentPeriod], [6083.33, 200, 'daily']); // 200 x 365 / 12
      assert.deepStrictEqual([byUnit.L1.monthlyRent, byUnit.L1.rentPeriod], [3300, 'monthly']);
      assert.strictEqual(roll.body.totals.monthlyRent, equivalent);
      const dash = await call('GET', '/reports/dashboard', { token: managerToken });
      assert.strictEqual(dash.body.rent.monthlyRentRoll, equivalent);
      const potential = (await sql('SELECT coalesce(sum(monthly_rent(rent_amount, rent_period)), 0) AS total FROM units')).total;
      assert.strictEqual(dash.body.rent.potentialMonthlyRent, potential);
      const csv = await rawText(await fetch(`${origin}/reports/rent-roll?format=csv`, { headers: { Authorization: `Bearer ${managerToken}` } }));
      assert.match(csv, /Outstanding,Agreed rent,Rent per/);
      assert.match(csv, /Palm Court,Y1,Omar Other,.*,24000,year/);
      assert.match(csv, /Palm Court,D1,Lena Lease,.*,200,day/);
    });
    await check('importing: a Rent period column; a lease with no rent takes the unit\'s; a typed rent is monthly', async () => {
      const dry = await csvPost(managerToken, 'units', 'Property,Unit number,Rent,Rent period\nSunset Villas,S3,100,weekly', true);
      assert.match(dry.body.errors[0].message, /Rent period "weekly" must be one of: daily, monthly, yearly/);
      const units = await csvPost(managerToken, 'units', 'Property,Unit number,Rent,Rent period\nSunset Villas,S3,36000,Yearly\nSunset Villas,S4,200,day\nSunset Villas,S5,1500,', false);
      is(units, 201);
      const periods = Object.fromEntries((await pool.query("SELECT unit_number, rent_period FROM units WHERE unit_number IN ('S3', 'S4', 'S5')")).rows.map((r) => [r.unit_number, r.rent_period]));
      assert.deepStrictEqual(periods, { S3: 'yearly', S4: 'daily', S5: 'monthly' });
      const head = 'Property,Unit number,Tenant email or phone,Start date,End date,Status';
      const span = `${ymd(addDays(today, -30))},${ymd(addDays(today, 335))},active`;
      const leases = await csvPost(managerToken, 'leases', `${head},Rent\nSunset Villas,S3,imp@rent.test,${span},\nSunset Villas,S4,0504445555,${span},500`, false);
      is(leases, 201);
      const rows = Object.fromEntries((await pool.query("SELECT u.unit_number, l.rent_amount, l.rent_period FROM leases l JOIN units u ON u.id = l.unit_id WHERE u.unit_number IN ('S3', 'S4')")).rows.map((r) => [r.unit_number, [r.rent_amount, r.rent_period]]));
      assert.deepStrictEqual(rows, { S3: [36000, 'yearly'], S4: [500, 'monthly'] });
    });

    // ---- backup and restore ----------------------------------------------------------------------------------
    section('Backup and restore');
    let firstBackup;
    await check('only an administrator can make, list, download and delete backups', async () => {
      is(await call('GET', '/backups', { token: managerToken }), 403);
      is(await call('POST', '/backups', { token: accountantToken }), 403);
      const made = await call('POST', '/backups', { token: adminToken });
      is(made, 201);
      firstBackup = made.body;
      assert.match(firstBackup.name, /^app-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/);
      assert.strictEqual(firstBackup.kind, 'manual');
      assert.strictEqual(firstBackup.collections.invoices, (await sql('SELECT count(*) AS n FROM invoices')).n);
      assert.ok(!('refresh_tokens' in firstBackup.collections), 'sign-in sessions are not backed up');
      const list = await call('GET', '/backups', { token: adminToken });
      is(list, 200);
      assert.deepStrictEqual(list.body.data.map((b) => b.name), [firstBackup.name]);
      assert.strictEqual(list.body.data[0].restorable, true);
      assert.strictEqual(list.body.keepAutomatic, 2);

      const zip = await fetch(`${origin}/backups/${firstBackup.name}/download`, { headers: { Authorization: `Bearer ${adminToken}` } });
      assert.strictEqual(zip.status, 200);
      assert.strictEqual(zip.headers.get('content-type'), 'application/zip');
      assert.strictEqual(Buffer.from(await zip.arrayBuffer()).subarray(0, 2).toString(), 'PK', 'a real zip file');
      is(await call('GET', `/backups/${firstBackup.name}/download`, { token: managerToken }), 403);
      is(await call('GET', '/backups/..%2F..%2Fx/download', { token: adminToken }), 404);
      is(await call('GET', '/backups/app-2000-01-01_00-00-00/download', { token: adminToken }), 404);
    });

    // A fingerprint of everything that matters, to compare before and after.
    const fingerprint = async () => {
      const out = {};
      for (const [table, sortBy] of backupCore.TABLES) out[table] = (await pool.query(`SELECT json_agg(t ORDER BY ${sortBy}) AS j FROM ${table} t`)).rows[0].j;
      return JSON.stringify(out);
    };
    await check('restoring brings back every table exactly (ids, money, dates, lists, numbering) and the uploaded files', async () => {
      fs.mkdirSync(path.join(uploadDir, 'maintenance'), { recursive: true });
      fs.writeFileSync(path.join(uploadDir, 'maintenance', 'keep-me.png'), PNG);
      const nextBefore = await nextNumber('INV'); // (this moves the counter, so it comes before the snapshot)
      const before = await fingerprint();
      // earlier checks left a lease document in the uploads folder too, so count what is really there
      const filesNow = fs.readdirSync(uploadDir, { recursive: true }).filter((f) => fs.statSync(path.join(uploadDir, f)).isFile()).length;
      assert.ok(filesNow >= 1);
      const saved = await backupCore.createBackup({ db: pool, backupDir, uploadDir, kind: 'manual' });
      assert.strictEqual(saved.uploadFiles, filesNow);
      assert.ok(Object.values(saved.collections).every((n) => Number.isInteger(n)));

      // wreck the data and the files
      await pool.query("UPDATE settings SET company_name = 'CHANGED'");
      await pool.query("INSERT INTO properties (name, address_line1, city, country) VALUES ('Temp Tower', 'x', 'y', 'z')");
      await pool.query('DELETE FROM payments');
      await pool.query('UPDATE invoices SET status = \'void\', balance = 0, void_reason = \'oops\' WHERE status = \'open\'');
      await pool.query("UPDATE units SET amenities = ARRAY['Gone']");
      await pool.query("DELETE FROM counters WHERE key LIKE 'REC-%'");
      fs.rmSync(path.join(uploadDir, 'maintenance', 'keep-me.png'));
      fs.writeFileSync(path.join(uploadDir, 'junk.txt'), 'should disappear');
      assert.notStrictEqual(await fingerprint(), before);
      assert.ok((await sql('SELECT count(*) AS n FROM refresh_tokens')).n > 0, 'there are sign-in sessions to clear');

      const done = await backupCore.restoreBackup({ db: pool, backupDir, name: saved.name, uploadDir });
      assert.strictEqual(done.uploadFiles, filesNow);
      assert.strictEqual(await fingerprint(), before, 'every table must be identical to the moment of the backup');
      assert.strictEqual((await sql('SELECT count(*) AS n FROM refresh_tokens')).n, 0, 'everybody has to sign in again');
      assert.ok(fs.existsSync(path.join(uploadDir, 'maintenance', 'keep-me.png')), 'the file is back');
      assert.ok(!fs.existsSync(path.join(uploadDir, 'junk.txt')), 'files added after the backup are gone');
      assert.strictEqual(Number((await nextNumber('INV')).slice(-5)), Number(nextBefore.slice(-5)) + 1, 'numbering carries on where it was');
      const rank = await sql("SELECT priority_rank FROM maintenance_requests WHERE priority = 'urgent' LIMIT 1");
      assert.strictEqual(rank.priority_rank, 4, 'the computed column is back too');
    });
    await check('the program works on the restored data', async () => {
      const d = await call('GET', '/reports/dashboard', { token: adminToken });
      is(d, 200);
      assert.strictEqual(d.body.portfolio.properties, (await sql('SELECT count(*) AS n FROM properties WHERE is_active')).n);
      const inv = await call('GET', '/invoices?limit=5', { token: managerToken });
      is(inv, 200);
      assert.ok(inv.body.data.length > 0);
      const settings = await call('GET', '/settings/public', { token: tenantToken });
      assert.notStrictEqual(settings.body.companyName, 'CHANGED');
    });
    await check('a restore that fails half way changes nothing at all', async () => {
      const good = await backupCore.createBackup({ db: pool, backupDir, uploadDir, kind: 'manual' });
      const before = await fingerprint();
      // a backup whose last records are impossible (a payment for an invoice that does not exist)
      const dir = path.join(backupDir, good.name);
      const file = path.join(dir, 'data', 'payments.jsonl');
      const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      assert.ok(rows.length > 0, 'there are payments to copy');
      const bad = { ...rows[0], id: NOBODY, receipt_number: 'REC-BAD-1', invoice_id: '11111111-1111-4111-8111-111111111111' };
      fs.appendFileSync(file, `${JSON.stringify(bad)}\n`);
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      manifest.collections.payments += 1;
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));

      await pool.query("UPDATE settings SET company_name = 'BEFORE THE FAILED RESTORE'");
      const mid = await fingerprint();
      await assert.rejects(backupCore.restoreBackup({ db: pool, backupDir, name: good.name, uploadDir }), /foreign key|violates/i);
      assert.strictEqual(await fingerprint(), mid, 'the database must be exactly as it was before the attempt');
      assert.notStrictEqual(mid, before);
      await pool.query("UPDATE settings SET company_name = 'simplePMS'");
    });
    await check('the nightly backup keeps only the newest few automatic ones; manual ones stay; delete works', async () => {
      const { runNightlyBackup } = require('./src/jobs');
      const log = console.log;
      console.log = () => {};
      try {
        for (let i = 0; i < 3; i += 1) await runNightlyBackup();
      } finally {
        console.log = log;
      }
      const list = (await call('GET', '/backups', { token: adminToken })).body.data;
      assert.strictEqual(list.filter((b) => b.kind === 'auto').length, 2, 'BACKUP_KEEP is 2');
      assert.ok(list.filter((b) => b.kind === 'manual').length >= 3, 'manual backups are never pruned');
      is(await call('DELETE', `/backups/${firstBackup.name}`, { token: adminToken }), 204);
      is(await call('DELETE', `/backups/${firstBackup.name}`, { token: adminToken }), 404);
      assert.ok(!(await call('GET', '/backups', { token: adminToken })).body.data.some((b) => b.name === firstBackup.name));
    });

    await check('a backup made before rents could be per day or year still restores (as monthly rents)', async () => {
      const saved = await backupCore.createBackup({ db: pool, backupDir, uploadDir, kind: 'manual' });
      for (const table of ['units', 'leases']) {
        const file = path.join(backupDir, saved.name, 'data', `${table}.jsonl`);
        const stripped = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
          const row = JSON.parse(l);
          delete row.rent_period; // an old backup does not have the column at all
          return JSON.stringify(row);
        });
        fs.writeFileSync(file, `${stripped.join('\n')}\n`);
      }
      await backupCore.restoreBackup({ db: pool, backupDir, name: saved.name, uploadDir });
      assert.strictEqual((await sql("SELECT count(*) AS n FROM units WHERE rent_period <> 'monthly'")).n, 0);
      assert.strictEqual((await sql("SELECT count(*) AS n FROM leases WHERE rent_period <> 'monthly'")).n, 0);
      assert.ok((await sql('SELECT count(*) AS n FROM units')).n > 5, 'the units are all there');
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end().catch(() => {});
    if (uploadDir) fs.rmSync(uploadDir, { recursive: true, force: true });
    if (backupDir) fs.rmSync(backupDir, { recursive: true, force: true });
    await admin.query(`DROP DATABASE IF EXISTS "${tempName}" WITH (FORCE)`).catch((err) => console.error('Could not remove the temporary database:', err.message));
    await admin.end().catch(() => {});
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
  if (failed.length) {
    console.log('SOMETHING FAILED. Take a screenshot of this window and send it to your developer.');
    process.exitCode = 1;
  } else {
    console.log('Everything works.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
