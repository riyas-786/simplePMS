// The parts of backup and restore that need no database: names, listing, pruning, and refusing bad backups.
// (selfcheck.bat repeats the real thing against PostgreSQL: backing up, changing data, restoring.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const core = require('../src/modules/backups/backup-core');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simplepms-backups-'));
const backupDir = path.join(root, 'backups');
const uploadDir = path.join(root, 'uploads');
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));

// A backup folder written by hand, as createBackup would make it.
function fakeBackup(name, { kind = 'manual', format = core.FORMAT, createdAt, rows = 0 } = {}) {
  const dir = path.join(backupDir, name);
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  const collections = Object.fromEntries(core.TABLES.map(([t]) => [t, t === 'users' ? rows : 0]));
  for (const [t] of core.TABLES) fs.writeFileSync(path.join(dir, 'data', `${t}.jsonl`), t === 'users' ? '{"id":"x"}\n'.repeat(rows) : '');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ app: 'simplePMS', format, kind, createdAt: createdAt || new Date().toISOString(), collections, uploadFiles: 0 }));
  return dir;
}

test('names that try to leave the backups folder are refused', async () => {
  assert.equal(core.isValidName('app-2026-11-01_08-00-00'), true);
  assert.equal(core.isValidName('app-2026-11-01_08-00-00-2'), true);
  for (const bad of ['..', '../x', 'app-../../x', 'backup', '', 'app-2026-11-01_08-00-00/../..', null, undefined]) {
    assert.equal(core.isValidName(bad), false, String(bad));
  }
  assert.equal(core.removeBackup(backupDir, '../..'), false);
  await assert.rejects(core.restoreBackup({ db: {}, backupDir, name: '../x', uploadDir }), /not a backup name/);
});

test('listing: newest first; other folders are ignored; old MongoDB backups are marked as not restorable', () => {
  fs.mkdirSync(path.join(backupDir, '2026-10-31_22-00'), { recursive: true }); // made by the old backup.bat
  fs.mkdirSync(path.join(backupDir, 'app-2026-10-31_22-00-00'), { recursive: true }); // no manifest
  fakeBackup('app-2026-11-01_08-00-00', { createdAt: '2026-11-01T08:00:00.000Z', rows: 3 });
  fakeBackup('app-2026-11-02_08-00-00', { createdAt: '2026-11-02T08:00:00.000Z', kind: 'auto' });
  fakeBackup('app-2026-10-01_08-00-00', { createdAt: '2026-10-01T08:00:00.000Z', format: 1 });
  const list = core.listBackups(backupDir);
  assert.deepEqual(list.map((b) => b.name), ['app-2026-11-02_08-00-00', 'app-2026-11-01_08-00-00', 'app-2026-10-01_08-00-00']);
  assert.deepEqual(list.map((b) => b.restorable), [true, true, false]);
  assert.equal(list[1].records, 3);
  assert.equal(list[0].kind, 'auto');
});

test('a backup from the old MongoDB version, a missing file or a damaged file stops the restore before anything is touched', async () => {
  const never = { connect: async () => assert.fail('the database must not be touched') };
  await assert.rejects(core.restoreBackup({ db: never, backupDir, name: 'app-2026-10-01_08-00-00', uploadDir }), /old MongoDB version/);

  const name = 'app-2026-09-01_08-00-00';
  const dir = fakeBackup(name, { rows: 2 });
  fs.writeFileSync(path.join(dir, 'data', 'users.jsonl'), '{"id":"x"}\n'); // one record, the manifest says two
  await assert.rejects(core.restoreBackup({ db: never, backupDir, name, uploadDir }), /incomplete/);
  fs.writeFileSync(path.join(dir, 'data', 'users.jsonl'), '{"id":"x"}\n{broken\n');
  await assert.rejects(core.restoreBackup({ db: never, backupDir, name, uploadDir }), /damaged/);
  fs.rmSync(path.join(dir, 'data', 'users.jsonl'));
  await assert.rejects(core.restoreBackup({ db: never, backupDir, name, uploadDir }), /missing data\/users\.jsonl/);
  await assert.rejects(core.restoreBackup({ db: never, backupDir, name: 'app-2000-01-01_00-00-00', uploadDir }), /not a simplePMS backup/);
});

test('pruning keeps the newest automatic backups and never touches manual ones', () => {
  for (const d of ['01', '02', '03', '04']) fakeBackup(`app-2027-01-${d}_02-30-00`, { kind: 'auto', createdAt: `2027-01-${d}T02:30:00.000Z` });
  fakeBackup('app-2026-12-31_10-00-00', { kind: 'manual', createdAt: '2026-12-31T10:00:00.000Z' });
  const gone = core.pruneAutomatic(backupDir, 2);
  // the nightly one from the listing test is older than all four, so it goes too
  assert.deepEqual(gone.sort(), ['app-2026-11-02_08-00-00', 'app-2027-01-01_02-30-00', 'app-2027-01-02_02-30-00']);
  const left = core.listBackups(backupDir).map((b) => b.name);
  assert.ok(left.includes('app-2026-12-31_10-00-00'), 'the manual backup stays');
  assert.ok(left.includes('app-2027-01-03_02-30-00') && left.includes('app-2027-01-04_02-30-00'));
  assert.ok(!left.includes('app-2027-01-01_02-30-00'));
});

test('an interrupted backup leaves nothing behind', async () => {
  const broken = {
    connect: async () => ({
      query: async (q) => {
        if (/^SELECT/.test(q.text || q)) throw new Error('disk full');
      },
      release() {},
    }),
  };
  const before = fs.readdirSync(backupDir).sort();
  await assert.rejects(core.createBackup({ db: broken, backupDir, uploadDir }), /disk full/);
  assert.deepEqual(fs.readdirSync(backupDir).sort(), before, 'no half-made folder may stay');
});

test('every table that holds data is in the backup list, in an order where tables only refer to earlier ones', () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const created = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  const inBackup = core.TABLES.map(([t]) => t);
  assert.deepEqual(created.filter((t) => t !== 'refresh_tokens').sort(), [...inBackup].sort(), 'a table is missing from the backup (sessions are left out on purpose)');
  // each REFERENCES target must come earlier than the table that uses it
  for (const m of schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g)) {
    const [, table, body] = m;
    if (!inBackup.includes(table)) continue;
    for (const ref of body.matchAll(/REFERENCES (\w+)\(/g)) {
      assert.ok(inBackup.indexOf(ref[1]) < inBackup.indexOf(table), `${table} refers to ${ref[1]}, which must be restored first`);
    }
  }
});
