// Making and restoring a backup. Takes the database (a pg Pool) and the folders as arguments, so it can be tested
// on its own. A backup is a folder:  manifest.json, data\<table>.jsonl (one record per line), uploads\...
const fs = require('fs');
const path = require('path');
const { types } = require('pg');

const NAME_RE = /^app-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d+)?$/;
const FORMAT = 2; // 1 was the old MongoDB version
const BATCH = 500;

// Every table that holds your data, in an order where each table only refers to ones before it
// (so they can be filled one after another). Sign-in sessions are left out on purpose: after a restore,
// everybody signs in again. The second value is what the table is sorted by.
const TABLES = [
  ['users', 'id'],
  ['properties', 'id'],
  ['units', 'id'],
  ['tenants', 'id'],
  ['leases', 'id'],
  ['invoices', 'id'],
  ['payments', 'id'],
  ['maintenance_requests', 'id'],
  ['attachments', 'id'],
  ['counters', 'key'],
  ['settings', 'id'],
];

// Dates are saved exactly as the database holds them (down to the microsecond), not rounded to milliseconds
// the way a JavaScript date would be.
const exactTimestamps = {
  getTypeParser: (oid, format) => (oid === 1184 || oid === 1114 ? (value) => value : types.getTypeParser(oid, format)),
};

// Columns added after a backup was made: filled in with their normal value when an older backup is restored.
const BACKFILL = { units: { rent_period: 'monthly' }, leases: { rent_period: 'monthly' } };

const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

const isValidName = (name) => typeof name === 'string' && NAME_RE.test(name);

function folderSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? folderSize(full) : fs.statSync(full).size;
  }
  return total;
}

function countFiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    n += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1;
  }
  return n;
}

// Writes the whole database and the uploaded files. The database is read in one "snapshot", so the copy is
// consistent even while people are working. Built in a hidden folder and renamed at the end, so a backup that
// was interrupted never shows up in the list.
async function createBackup({ db, backupDir, uploadDir, now = new Date(), kind = 'manual' }) {
  fs.mkdirSync(backupDir, { recursive: true });
  let name = `app-${stampOf(now)}`;
  for (let i = 2; fs.existsSync(path.join(backupDir, name)); i += 1) name = `app-${stampOf(now)}-${i}`;
  const work = path.join(backupDir, `.working-${name}`);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(path.join(work, 'data'), { recursive: true });

  const client = await db.connect();
  try {
    const counts = {};
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const [table, sortBy] of TABLES) {
      const out = fs.openSync(path.join(work, 'data', `${table}.jsonl`), 'w');
      let n = 0;
      try {
        for (;;) {
          // table and sortBy are fixed names from the list above, never from a request
          const { rows } = await client.query({ text: `SELECT * FROM ${table} ORDER BY ${sortBy} LIMIT ${BATCH} OFFSET ${n}`, types: exactTimestamps });
          if (!rows.length) break;
          for (const row of rows) fs.writeSync(out, `${JSON.stringify(row)}\n`);
          n += rows.length;
        }
      } finally {
        fs.closeSync(out);
      }
      counts[table] = n;
    }
    await client.query('COMMIT');

    if (fs.existsSync(uploadDir)) fs.cpSync(uploadDir, path.join(work, 'uploads'), { recursive: true });

    const manifest = {
      app: 'simplePMS',
      format: FORMAT,
      kind,
      createdAt: now.toISOString(),
      collections: counts,
      uploadFiles: countFiles(path.join(work, 'uploads')),
    };
    fs.writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(manifest, null, 2));
    fs.renameSync(work, path.join(backupDir, name));
    return { name, ...manifest, size: folderSize(path.join(backupDir, name)) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    fs.rmSync(work, { recursive: true, force: true });
    throw err;
  } finally {
    client.release();
  }
}

function readManifest(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    return m && m.app === 'simplePMS' ? m : null;
  } catch {
    return null;
  }
}

// Newest first. Folders that are not simplePMS backups are ignored. `restorable` is false for backups
// made by the old MongoDB version: they are listed, so nobody wonders where they went, but they cannot be restored.
function listBackups(backupDir) {
  if (!fs.existsSync(backupDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(backupDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isValidName(entry.name)) continue;
    const dir = path.join(backupDir, entry.name);
    const m = readManifest(dir);
    if (!m) continue;
    out.push({
      name: entry.name,
      kind: m.kind || 'manual',
      createdAt: m.createdAt,
      records: Object.values(m.collections || {}).reduce((a, b) => a + b, 0),
      uploadFiles: m.uploadFiles || 0,
      size: folderSize(dir),
      restorable: m.format === FORMAT,
    });
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.name.localeCompare(a.name)));
}

function removeBackup(backupDir, name) {
  if (!isValidName(name)) return false;
  const dir = path.join(backupDir, name);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

// Keeps the newest `keep` automatic backups. Manual ones are never removed by this.
function pruneAutomatic(backupDir, keep) {
  const auto = listBackups(backupDir).filter((b) => b.kind === 'auto');
  const doomed = auto.slice(keep);
  doomed.forEach((b) => removeBackup(backupDir, b.name));
  return doomed.map((b) => b.name);
}

// Puts a backup back: every table is emptied and refilled in ONE transaction (all or nothing), and the uploads
// folder is replaced. Everybody is signed out.
async function restoreBackup({ db, backupDir, name, uploadDir }) {
  if (!isValidName(name)) throw new Error('That is not a backup name.');
  const dir = path.join(backupDir, name);
  const manifest = readManifest(dir);
  if (!manifest) throw new Error('That folder is not a simplePMS backup.');
  if (manifest.format === 1) throw new Error('This backup was made by the old MongoDB version of simplePMS and cannot be restored into PostgreSQL.');
  if (manifest.format !== FORMAT) throw new Error('This backup was made by a different version and cannot be restored here.');

  // Read everything first: a damaged file must stop the restore before anything is emptied.
  const loaded = {};
  for (const [table] of TABLES) {
    if (!(table in manifest.collections)) throw new Error(`The backup has no "${table}" data.`);
    const file = path.join(dir, 'data', `${table}.jsonl`);
    if (!fs.existsSync(file)) throw new Error(`The backup is missing data/${table}.jsonl.`);
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length !== manifest.collections[table]) {
      throw new Error(`data/${table}.jsonl is incomplete (expected ${manifest.collections[table]} records, found ${lines.length}).`);
    }
    try {
      loaded[table] = lines.map((l) => ({ ...BACKFILL[table], ...JSON.parse(l) }));
    } catch {
      throw new Error(`data/${table}.jsonl is damaged.`);
    }
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Emptying everything (and the sign-in sessions with it) and filling it again, as one step.
    await client.query(`TRUNCATE ${TABLES.map(([t]) => t).join(', ')}, refresh_tokens RESTART IDENTITY CASCADE`);
    for (const [table] of TABLES) {
      const docs = loaded[table];
      if (!docs.length) continue;
      // The columns that can be filled (a few are worked out by the database itself).
      const { rows } = await client.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' ORDER BY ordinal_position",
        [table]
      );
      const cols = rows.map((r) => `"${r.column_name}"`).join(', ');
      for (let i = 0; i < docs.length; i += BATCH) {
        await client.query(`INSERT INTO ${table} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`, [
          JSON.stringify(docs.slice(i, i + BATCH)),
        ]);
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  fs.rmSync(uploadDir, { recursive: true, force: true });
  if (fs.existsSync(path.join(dir, 'uploads'))) fs.cpSync(path.join(dir, 'uploads'), uploadDir, { recursive: true });
  return { name, createdAt: manifest.createdAt, collections: manifest.collections, uploadFiles: manifest.uploadFiles || 0 };
}

module.exports = { createBackup, listBackups, removeBackup, pruneAutomatic, restoreBackup, isValidName, stampOf, TABLES, FORMAT };
