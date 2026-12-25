// Sets a new password for a user who forgot theirs. Also signs that user out everywhere.
require('../src/config/env');
const { pool, tx } = require('../src/db');
const connectDb = require('../src/config/db');
const users = require('../src/modules/users/users.store');
const { ask } = require('./lib/prompt');

async function main() {
  try {
    await connectDb();
  } catch (err) {
    console.error('Cannot use the PostgreSQL database:', connectDb.explain(err));
    process.exitCode = 1;
    return;
  }

  const email = (await ask('Email of the user: ')).trim().toLowerCase();
  const user = await users.findRowByEmail(email);
  if (!user) {
    console.log('No user with that email.');
    process.exitCode = 1;
    return;
  }
  if (!user.is_active) console.log('Note: this user is switched off and still cannot sign in.');

  const first = await ask('New password (at least 8 characters): ', { hidden: true });
  if (first.length < 8) {
    console.log('That is too short.');
    process.exitCode = 1;
    return;
  }
  if (first !== (await ask('Type it again: ', { hidden: true }))) {
    console.log('The two passwords are different. Nothing was changed.');
    process.exitCode = 1;
    return;
  }

  const hash = await users.hashPassword(first);
  await tx(async (client) => {
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
    await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [user.id]);
  });
  console.log(`\nDone. ${user.name} can sign in with the new password.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
