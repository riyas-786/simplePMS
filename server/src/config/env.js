const path = require('path');

// Always read server\.env, whatever folder the program was started from (shortcuts, Task Scheduler ...).
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
for (const key of required) {
  if (!process.env[key]) {
    if (key === 'DATABASE_URL') {
      console.error(
        'Missing DATABASE_URL. Open server\\.env in Notepad and add this line (use your own PostgreSQL password):\n' +
          '  DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/simplepms'
      );
    } else {
      console.error(`Missing ${key}. Run setup.bat: it creates or repairs server\\.env for you.`);
    }
    process.exit(1);
  }
}
if (/YOUR_PASSWORD/.test(process.env.DATABASE_URL)) {
  console.error(
    'DATABASE_URL in server\\.env still says YOUR_PASSWORD.\n' +
      'Replace YOUR_PASSWORD with the password you chose when you installed PostgreSQL.\n' +
      '(If the password has symbols such as @ or #, write them as %40 and %23.)'
  );
  process.exit(1);
}
for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
  const value = process.env[key];
  if (value.length < 32 || /change-?me/i.test(value)) {
    console.error(
      `${key} in server\\.env is still the example text or is too short.\n` +
        'Run setup.bat again: it replaces them with fresh random secrets and keeps your other settings.'
    );
    process.exit(1);
  }
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  accessSecret: process.env.JWT_ACCESS_SECRET,
  refreshSecret: process.env.JWT_REFRESH_SECRET,
  accessTtl: '15m',
  refreshTtlDays: 7,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:4200',
  timezone: process.env.APP_TIMEZONE || undefined,
  // Browsers drop "Secure" cookies on plain http (except on localhost), which would sign everyone out on a
  // normal office network. Keep false unless HTTPS is put in front of the program.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Uploaded photos and documents. Kept next to the backups folder, outside server\, so updating the program
  // never touches them. backup.bat copies this folder too.
  uploadDir: process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', '..', 'uploads'),
  // Backups made from the website (and every night). Same folder backup.bat uses, outside server\.
  backupDir: process.env.BACKUP_DIR || path.join(__dirname, '..', '..', '..', 'backups'),
  backupKeep: Math.max(1, Number(process.env.BACKUP_KEEP) || 60), // how many automatic backups to keep
  // Outgoing email (rent reminders). Empty host = email is off and the program works as before.
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true', // true for port 465, false for 587 (upgraded with STARTTLS)
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || process.env.SMTP_USER || '',
  },
  // Where the built website lives. One program serves both the website and the data.
  webDir: process.env.WEB_DIR || path.join(__dirname, '..', '..', '..', 'web', 'dist', 'simplepms-web', 'browser'),
};
