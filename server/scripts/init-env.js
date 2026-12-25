// Makes sure server\.env exists and has real secret keys. Run by setup.bat every time.
//  - no .env yet: creates it from .env.example with fresh random secrets, and asks for the PostgreSQL password
//  - .env exists but a secret is still the example text, missing or too short: replaces only that secret
//    (all your other settings are kept)
//  - otherwise: leaves it alone
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ask } = require('./lib/prompt');

const dir = path.join(__dirname, '..');
const envPath = path.join(dir, '.env');
const examplePath = path.join(dir, '.env.example');

const KEYS = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const secret = () => crypto.randomBytes(48).toString('hex');
const isWeak = (value) => !value || value.length < 32 || /change-?me/i.test(value);

// Replaces KEY=... (or adds it at the end), keeping the file's own line endings.
function setKey(text, key, value) {
  const line = new RegExp(`^${key}=.*$`, 'm');
  if (line.test(text)) return text.replace(line, () => `${key}=${value}`);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return `${text}${text.endsWith('\n') || text === '' ? '' : eol}${key}=${value}${eol}`;
}

// The PostgreSQL line. While it still says YOUR_PASSWORD, ask for the password here (typed letters show as *),
// so nobody has to edit a file. Symbols in the password are turned into the codes a web address needs.
const DEFAULT_URL = 'postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/simplepms';

async function fillInPassword(text) {
  const match = text.match(/^DATABASE_URL=(.*)$/m);
  const current = match ? match[1].trim() : '';
  if (current && !/YOUR_PASSWORD/.test(current)) return text;
  if (!process.stdin.isTTY) {
    console.log('server\\.env needs your PostgreSQL password: replace YOUR_PASSWORD in the DATABASE_URL line.');
    return text;
  }
  console.log('\nsimplePMS keeps its data in PostgreSQL. Type the password you chose when you installed PostgreSQL.');
  const password = (await ask('PostgreSQL password: ', { hidden: true })).trim();
  if (!password) {
    console.log('No password typed. Open server\\.env in Notepad and replace YOUR_PASSWORD in the DATABASE_URL line.');
    return text;
  }
  console.log('Saved in server\\.env.');
  return setKey(text, 'DATABASE_URL', (current || DEFAULT_URL).replace('YOUR_PASSWORD', encodeURIComponent(password)));
}

async function main() {
  if (!fs.existsSync(envPath)) {
    let created = fs.readFileSync(examplePath, 'utf8');
    for (const key of KEYS) created = setKey(created, key, secret());
    fs.writeFileSync(envPath, created);
    console.log('Created server\\.env with new random secrets.');
  }

  let text = fs.readFileSync(envPath, 'utf8');
  const replaced = [];

  // Older server\.env files only know MongoDB: add the PostgreSQL line.
  if (!/^DATABASE_URL=/m.test(text)) text = setKey(text, 'DATABASE_URL', DEFAULT_URL);
  text = await fillInPassword(text);

  for (const key of KEYS) {
    const match = text.match(new RegExp(`^${key}=(.*)$`, 'm'));
    const current = match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
    if (isWeak(current)) {
      text = setKey(text, key, secret());
      replaced.push(key);
    }
  }

  fs.writeFileSync(envPath, text);
  if (replaced.length) {
    console.log(`server\\.env had example or missing secrets (${replaced.join(', ')}). They were replaced with new random ones; your other settings were kept.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
