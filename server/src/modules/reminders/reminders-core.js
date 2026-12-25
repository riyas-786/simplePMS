// Pure rules for rent reminder emails: who gets which one, and what it says.
const { DAY_MS } = require('../../utils/dates');

const MAX_OVERDUE_EMAILS = 8; // after this many, stop: the office should phone instead
const PAYABLE = ['open', 'partially_paid'];
const MAX_NOTE = 500;

const dayNumber = (d) => Math.floor(new Date(d).getTime() / DAY_MS);

// 'upcoming' (due soon, not yet reminded), 'overdue' (late and a reminder is due) or null.
function decide(invoice, rules, today) {
  if (!rules.enabled) return null;
  if (!PAYABLE.includes(invoice.status) || !(invoice.balance > 0)) return null;
  const r = invoice.reminders || {};
  const daysToDue = dayNumber(invoice.dueDate) - dayNumber(today);

  if (daysToDue >= 0) {
    if (daysToDue <= rules.daysBefore && !r.upcomingAt) return 'upcoming';
    return null;
  }
  if (!rules.overdueEnabled) return null;
  if ((r.overdueCount || 0) >= MAX_OVERDUE_EMAILS) return null;
  if (!r.lastOverdueAt) return 'overdue';
  return dayNumber(today) - dayNumber(r.lastOverdueAt) >= rules.overdueEveryDays ? 'overdue' : null;
}

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function money(amount, currency) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const longDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function buildMessage({ kind, company, currency, tenantName, invoice, paymentNote, today, automatic = true }) {
  const amount = money(invoice.balance, currency);
  const due = longDate(invoice.dueDate);
  const name = (tenantName || '').trim() || 'there';
  let subject;
  let lead;
  if (kind === 'upcoming') {
    const days = dayNumber(invoice.dueDate) - dayNumber(today);
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${due}`;
    subject = `Rent reminder: ${amount} is due ${when} (${invoice.invoiceNumber})`;
    lead = `This is a friendly reminder that invoice ${invoice.invoiceNumber} for ${amount} is due ${when}.`;
  } else {
    const late = dayNumber(today) - dayNumber(invoice.dueDate);
    subject = `Payment overdue: ${amount} (${invoice.invoiceNumber})`;
    lead = `Invoice ${invoice.invoiceNumber} was due on ${due} and ${amount} is still unpaid (${late} ${late === 1 ? 'day' : 'days'} late).`;
  }
  const note = (paymentNote || '').trim().slice(0, MAX_NOTE);
  const closing = 'If you have already paid, thank you, and please ignore this message.';
  const footer = automatic ? `This is an automatic message from ${company}.` : `${company}`;

  const text = [`Hello ${name},`, lead, ...(note ? [note] : []), closing, footer].join('\n\n');
  const html =
    `<p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(lead)}</p>` +
    (note ? `<p>${escapeHtml(note).replace(/\n/g, '<br>')}</p>` : '') +
    `<p>${escapeHtml(closing)}</p><p style="color:#666;font-size:12px">${escapeHtml(footer)}</p>`;
  return { subject, text, html };
}

// A phone number as WhatsApp wants it: digits only, with the country code. null when it cannot be worked out.
//   "+971 50 123 4567" and "00971501234567" -> 971501234567
//   "050 123 4567" with country code "971"   -> 971501234567   (the leading 0 is dropped)
//   "501234567" with country code "971"      -> 971501234567   (only when the number is short for a full one)
function whatsappNumber(raw, countryCode = '') {
  const text = String(raw || '').trim();
  let digits = text.replace(/\D/g, '');
  if (!digits) return null;
  let out;
  if (/^[^\d]*\+/.test(text)) out = digits;
  else if (digits.startsWith('00')) out = digits.slice(2);
  else if (countryCode && digits.startsWith('0')) out = countryCode + digits.replace(/^0+/, '');
  else if (countryCode && digits.startsWith(countryCode) && digits.length >= countryCode.length + 8) out = digits;
  else if (countryCode && digits.length <= 10) out = countryCode + digits;
  else return null;
  return out.length >= 8 && out.length <= 15 ? out : null;
}

const whatsappUrl = (number, text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

module.exports = { whatsappNumber, whatsappUrl, decide, buildMessage, escapeHtml, money, MAX_OVERDUE_EMAILS };
