// Creates an administrator login. Asks questions on the console (the password is hidden).
// If ADMIN_EMAIL and ADMIN_PASSWORD are set in the environment it runs without asking.
require('../src/config/env');
const { pool, insert } = require('../src/db');
const connectDb = require('../src/config/db');
const users = require('../src/modules/users/users.store');
const { ask } = require('./lib/prompt');

const EMAIL = /^\S+@\S+\.\S+$/;

async function askPassword() {
  for (;;) {
    const first = await ask('Password (at least 8 characters): ', { hidden: true });
    if (first.length < 8) {
      console.log('That is too short. Try again.');
      continue;
    }
    const again = await ask('Type the password again: ', { hidden: true });
    if (first !== again) {
      console.log('The two passwords are different. Try again.');
      continue;
    }
    return first;
  }
}

async function createAdmin(name, email, password) {
  await insert('users', { name, email, role: 'admin', password_hash: await users.hashPassword(password) });
}

async function main() {
  let admins;
  try {
    await connectDb();
    admins = (await pool.query("SELECT count(*) AS n FROM users WHERE role = 'admin'")).rows[0].n;
  } catch (err) {
    console.error('Cannot use the PostgreSQL database:', connectDb.explain(err));
    process.exitCode = 1;
    return;
  }
  const scripted = process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD;

  if (scripted) {
    if (admins > 0) {
      console.log('An admin already exists. Nothing to do.');
      return;
    }
    const email = process.env.ADMIN_EMAIL.toLowerCase();
    await createAdmin(process.env.ADMIN_NAME || 'Administrator', email, process.env.ADMIN_PASSWORD);
    console.log(`Admin created: ${email}`);
    return;
  }

  if (admins > 0) {
    const answer = (await ask(`There ${admins === 1 ? 'is already 1 admin' : `are already ${admins} admins`}. Create another one? (y/N) `))
      .trim()
      .toLowerCase();
    if (answer !== 'y') return;
  }

  const name = (await ask('Full name: ')).trim();
  if (!name) {
    console.log('A name is needed.');
    process.exitCode = 1;
    return;
  }
  const email = (await ask('Email (this is the login): ')).trim().toLowerCase();
  if (!EMAIL.test(email)) {
    console.log('That does not look like an email address.');
    process.exitCode = 1;
    return;
  }
  if (await users.findRowByEmail(email)) {
    console.log('A user with that email already exists.');
    process.exitCode = 1;
    return;
  }

  const password = await askPassword();
  await createAdmin(name, email, password);
  console.log(`\nDone. You can now sign in as ${email}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
