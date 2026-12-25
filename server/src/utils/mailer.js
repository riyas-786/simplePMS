const nodemailer = require('nodemailer');
const env = require('../config/env');

let transport = null; // made on first use, so the program starts fine without email

const isConfigured = () => Boolean(env.smtp.host && env.smtp.from);

function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
  }
  return transport;
}

// Plain words for the usual SMTP problems, so the person can fix their settings.
function explain(err) {
  const code = err && err.code;
  const text = (err && err.message) || String(err);
  if (code === 'EAUTH' || /535|authentication/i.test(text)) return 'The email server refused the user name or password (SMTP_USER and SMTP_PASS in server\\.env). With Gmail you need an "app password".';
  if (code === 'ECONNECTION' || code === 'ESOCKET' || code === 'ENOTFOUND' || code === 'ECONNREFUSED') return 'Could not reach the email server. Check SMTP_HOST and SMTP_PORT in server\\.env and the internet connection.';
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION') return 'The email server took too long to answer.';
  return text;
}

async function send({ to, subject, text, html }) {
  if (!isConfigured()) throw new Error('Email is not set up. Add the SMTP_ lines to server\\.env (see SETUP-WINDOWS.md).');
  try {
    await getTransport().sendMail({ from: env.smtp.from, to, subject, text, html });
  } catch (err) {
    const wrapped = new Error(explain(err));
    wrapped.cause = err;
    throw wrapped;
  }
}

// Lets tests swap in a fake sender.
const setTransportForTests = (fake) => {
  transport = fake;
};

module.exports = { isConfigured, send, setTransportForTests, from: () => env.smtp.from, host: () => env.smtp.host };
