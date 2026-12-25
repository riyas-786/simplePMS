// Pure rules for importing from a spreadsheet: which columns each kind has, and how to read each row.
// Nothing here touches the database; import.service.js supplies what already exists.
const { csvLine, normaliseHeader } = require('../../utils/csv');

const KINDS = ['properties', 'units', 'tenants', 'leases'];
const RENT_PERIODS = ['daily', 'monthly', 'yearly'];
const MAX_ROWS = 2000;

// Each column: key (what the code uses), label (the header in the template), required, help, example, aliases.
const COLUMNS = {
  properties: [
    { key: 'name', label: 'Name', required: true, help: 'Building or property name', example: 'Palm Court' },
    { key: 'type', label: 'Type', help: 'residential, commercial or mixed (default residential)', example: 'residential' },
    { key: 'address1', label: 'Address line 1', required: true, example: 'Street 12, Al Nahda', aliases: ['address', 'street'] },
    { key: 'address2', label: 'Address line 2', example: '' },
    { key: 'city', label: 'City', required: true, example: 'Sharjah' },
    { key: 'state', label: 'State', example: '', aliases: ['emirate', 'region'] },
    { key: 'country', label: 'Country', required: true, example: 'United Arab Emirates' },
    { key: 'postalCode', label: 'Postal code', example: '', aliases: ['zip', 'zipcode', 'postcode'] },
  ],
  units: [
    { key: 'property', label: 'Property', required: true, help: 'Must match a property name already in simplePMS', example: 'Palm Court', aliases: ['building', 'propertyname'] },
    { key: 'unitNumber', label: 'Unit number', required: true, example: '101', aliases: ['unit', 'flat', 'apartment', 'no'] },
    { key: 'rent', label: 'Rent', required: true, help: 'Number: the rent for one day, month or year (see Rent period)', example: '4500', aliases: ['rentamount', 'monthlyrent', 'yearlyrent', 'dailyrent'] },
    { key: 'rentPeriod', label: 'Rent period', help: 'What the rent covers: daily, monthly or yearly (default monthly)', example: 'monthly', aliases: ['period', 'rentper', 'rentbasis'] },
    { key: 'deposit', label: 'Deposit', help: 'Number (default 0)', example: '4500', aliases: ['depositamount', 'securitydeposit'] },
    { key: 'bedrooms', label: 'Bedrooms', example: '2', aliases: ['beds', 'bedroom'] },
    { key: 'bathrooms', label: 'Bathrooms', example: '2', aliases: ['baths', 'bathroom'] },
    { key: 'floor', label: 'Floor', example: '1' },
    { key: 'area', label: 'Area (sq ft)', example: '950', aliases: ['areasqft', 'sqft', 'size'] },
    { key: 'notes', label: 'Notes', example: '' },
  ],
  tenants: [
    { key: 'name', label: 'Name', required: true, example: 'Sara Ahmed', aliases: ['fullname', 'tenant', 'tenantname'] },
    { key: 'phone', label: 'Phone', required: true, help: 'With country code is best, e.g. +971 50 123 4567', example: '+971501234567', aliases: ['mobile', 'phonenumber'] },
    { key: 'email', label: 'Email', help: 'Needed for email reminders', example: 'sara@example.com' },
    { key: 'idType', label: 'ID type', help: 'national_id, passport or other', example: 'passport', aliases: ['idtype'] },
    { key: 'idNumber', label: 'ID number', example: 'P1234567', aliases: ['passport', 'passportnumber', 'emiratesid', 'nationalid'] },
    { key: 'nationality', label: 'Nationality', example: 'Jordanian' },
    { key: 'dateOfBirth', label: 'Date of birth', help: 'Day/month/year or 2026-03-31', example: '1990-05-17', aliases: ['dob', 'birthdate'] },
    { key: 'notes', label: 'Notes', example: '' },
  ],
  leases: [
    { key: 'property', label: 'Property', required: true, example: 'Palm Court', aliases: ['building', 'propertyname'] },
    { key: 'unitNumber', label: 'Unit number', required: true, example: '101', aliases: ['unit', 'flat'] },
    { key: 'tenant', label: 'Tenant email or phone', required: true, help: 'Must match a tenant already in simplePMS (by email, else phone)', example: 'sara@example.com', aliases: ['tenantemail', 'tenantphone', 'email', 'phone'] },
    { key: 'startDate', label: 'Start date', required: true, help: 'Day/month/year or 2026-03-31', example: '2026-01-01', aliases: ['start', 'from'] },
    { key: 'endDate', label: 'End date', required: true, example: '2026-12-31', aliases: ['end', 'to', 'expiry'] },
    { key: 'rent', label: 'Rent', help: 'Default: the unit\'s rent. A number: the rent for one day, month or year (see Rent period)', example: '4500', aliases: ['rentamount', 'monthlyrent', 'yearlyrent', 'dailyrent'] },
    { key: 'rentPeriod', label: 'Rent period', help: 'What the rent covers: daily, monthly or yearly. Default: monthly if you typed a rent, else the unit\'s', example: 'monthly', aliases: ['period', 'rentper', 'rentbasis'] },
    { key: 'deposit', label: 'Deposit', help: 'Default: the unit\'s deposit. Imported leases do not get a deposit invoice (it is taken as already paid).', example: '4500', aliases: ['depositamount'] },
    { key: 'frequency', label: 'Payment frequency', help: 'monthly, quarterly, semiannual or annual (default monthly)', example: 'monthly', aliases: ['paymentfrequency'] },
    { key: 'dueDay', label: 'Due day', help: 'Day of the month rent is due, 1 to 28 (default 1)', example: '1', aliases: ['dueday'] },
    { key: 'status', label: 'Status', help: 'active (default) or expired. Use expired for past leases kept for history.', example: 'active' },
    { key: 'notes', label: 'Notes', example: '' },
  ],
};

const lookup = (kind) => {
  const map = new Map();
  for (const c of COLUMNS[kind]) {
    for (const name of [c.label, c.key, ...(c.aliases || [])]) map.set(normaliseHeader(name), c.key);
  }
  return map;
};

// Which of the file's headers we understand, which we ignore, and which required ones are missing.
function checkHeaders(kind, headers) {
  const known = lookup(kind);
  const keyByHeader = {};
  const ignored = [];
  for (const h of headers) {
    if (!h) continue;
    if (known.has(h) && !Object.values(keyByHeader).includes(known.get(h))) keyByHeader[h] = known.get(h);
    else ignored.push(h);
  }
  const present = new Set(Object.values(keyByHeader));
  const missing = COLUMNS[kind].filter((c) => c.required && !present.has(c.key)).map((c) => c.label);
  return { keyByHeader, ignored, missing };
}

// Template the person can download and fill in.
function template(kind) {
  const cols = COLUMNS[kind];
  return {
    kind,
    columns: cols.map((c) => ({ name: c.label, required: !!c.required, help: c.help || '', example: c.example || '' })),
    csv: `${csvLine(cols.map((c) => c.label))}\r\n${csvLine(cols.map((c) => c.example || ''))}\r\n`,
  };
}

// ---------- reading single values ----------
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

function readMoney(raw, label, { required = false } = {}) {
  const text = clean(raw);
  if (!text) return required ? { error: `${label} is required` } : { value: undefined };
  const stripped = text.replace(/(AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|\$|€|£)/gi, '').replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(stripped)) return { error: `${label} "${text}" is not a valid amount (use a number like 4500 or 4500.50)` };
  return { value: Number(stripped) };
}

function readInt(raw, label, { min = 0, max = 100000 } = {}) {
  const text = clean(raw);
  if (!text) return { value: undefined };
  if (!/^\d+$/.test(text) || Number(text) < min || Number(text) > max) return { error: `${label} "${text}" must be a whole number from ${min} to ${max}` };
  return { value: Number(text) };
}

function readNumber(raw, label) {
  const text = clean(raw).replace(/,/g, '');
  if (!text) return { value: undefined };
  if (!/^\d+(\.\d+)?$/.test(text)) return { error: `${label} "${clean(raw)}" must be a number` };
  return { value: Number(text) };
}

// 2026-03-31, 31/03/2026, 31-03-2026, 31.03.2026. Slashes are read day first. Returns a UTC date.
function readDate(raw, label, { required = false } = {}) {
  const text = clean(raw);
  if (!text) return required ? { error: `${label} is required` } : { value: undefined };
  let y;
  let m;
  let d;
  let match;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text))) [, y, m, d] = match;
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text))) [, d, m, y] = match;
  else return { error: `${label} "${text}" is not a date (use 2026-03-31 or 31/03/2026, day first)` };
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d) || Number(y) < 1900 || Number(y) > 2100) {
    return { error: `${label} "${text}" is not a real date` };
  }
  return { value: date };
}

function readChoice(raw, label, choices, fallback) {
  const text = clean(raw).toLowerCase().replace(/[\s-]+/g, '_');
  if (!text) return { value: fallback };
  const aliases = { daily: ['day', 'per_day', 'a_day'], yearly: ['annual', 'year', 'per_year', 'a_year'], national_id: ['nationalid', 'emirates_id', 'emiratesid', 'id'], semiannual: ['semi_annual', 'half_yearly', 'biannual', '6_months'], annual: ['yearly', '12_months'], quarterly: ['3_months'], monthly: ['month', '1_month', 'per_month', 'a_month'] };
  const hit = choices.find((c) => c === text || (aliases[c] || []).includes(text));
  return hit ? { value: hit } : { error: `${label} "${clean(raw)}" must be one of: ${choices.join(', ')}` };
}

const EMAIL = /^\S+@\S+\.\S+$/;

// Reads one row of the given kind. Returns { data } or { errors: [...] }, plus a `key` used to spot duplicates.
function readRow(kind, v, ctx = {}) {
  const errors = [];
  const out = {};
  const take = (r) => {
    if (r.error) errors.push(r.error);
    return r.value;
  };
  const need = (key, label) => {
    const value = clean(v[key]);
    if (!value) errors.push(`${label} is required`);
    return value;
  };

  if (kind === 'properties') {
    out.name = need('name', 'Name');
    out.type = take(readChoice(v.type, 'Type', ['residential', 'commercial', 'mixed'], 'residential'));
    out.address = { line1: need('address1', 'Address line 1'), line2: clean(v.address2) || undefined, city: need('city', 'City'), state: clean(v.state) || undefined, country: need('country', 'Country'), postalCode: clean(v.postalCode) || undefined };
    return { errors, data: out, key: clean(out.name).toLowerCase() };
  }

  if (kind === 'units') {
    out.propertyName = need('property', 'Property');
    out.unitNumber = need('unitNumber', 'Unit number');
    out.rentAmount = take(readMoney(v.rent, 'Rent', { required: true }));
    out.rentPeriod = take(readChoice(v.rentPeriod, 'Rent period', RENT_PERIODS, 'monthly'));
    out.depositAmount = take(readMoney(v.deposit, 'Deposit')) ?? 0;
    out.bedrooms = take(readInt(v.bedrooms, 'Bedrooms', { max: 50 })) ?? 0;
    out.bathrooms = take(readInt(v.bathrooms, 'Bathrooms', { max: 50 })) ?? 0;
    out.floor = take(readInt(v.floor, 'Floor', { min: 0, max: 300 }));
    out.areaSqft = take(readNumber(v.area, 'Area'));
    out.notes = clean(v.notes) || undefined;
    return { errors, data: out, key: `${out.propertyName.toLowerCase()}|${out.unitNumber.toLowerCase()}` };
  }

  if (kind === 'tenants') {
    out.name = need('name', 'Name');
    out.phone = need('phone', 'Phone');
    if (out.phone && !/\d{5,}/.test(out.phone.replace(/\D/g, ''))) errors.push(`Phone "${out.phone}" does not look like a phone number`);
    const email = clean(v.email).toLowerCase();
    if (email && !EMAIL.test(email)) errors.push(`Email "${clean(v.email)}" is not a valid email address`);
    out.email = email || undefined;
    out.idType = take(readChoice(v.idType, 'ID type', ['national_id', 'passport', 'other'], undefined));
    out.idNumber = clean(v.idNumber) || undefined;
    out.nationality = clean(v.nationality) || undefined;
    out.dateOfBirth = take(readDate(v.dateOfBirth, 'Date of birth'));
    out.notes = clean(v.notes) || undefined;
    return { errors, data: out, key: email || `${out.name.toLowerCase()}|${out.phone.replace(/\D/g, '')}` };
  }

  // leases
  out.propertyName = need('property', 'Property');
  out.unitNumber = need('unitNumber', 'Unit number');
  out.tenantRef = need('tenant', 'Tenant email or phone');
  out.startDate = take(readDate(v.startDate, 'Start date', { required: true }));
  out.endDate = take(readDate(v.endDate, 'End date', { required: true }));
  if (out.startDate && out.endDate && out.endDate <= out.startDate) errors.push('End date must be after the start date');
  out.rentAmount = take(readMoney(v.rent, 'Rent'));
  out.rentPeriod = take(readChoice(v.rentPeriod, 'Rent period', RENT_PERIODS, undefined));
  out.depositAmount = take(readMoney(v.deposit, 'Deposit'));
  out.paymentFrequency = take(readChoice(v.frequency, 'Payment frequency', ['monthly', 'quarterly', 'semiannual', 'annual'], 'monthly'));
  out.dueDay = take(readInt(v.dueDay, 'Due day', { min: 1, max: 28 })) ?? 1;
  out.status = take(readChoice(v.status, 'Status', ['active', 'expired'], 'active'));
  if (out.status === 'active' && out.endDate && ctx.today && out.endDate < ctx.today) errors.push('This lease ended in the past, so it cannot be active. Set Status to expired to keep it as history');
  out.notes = clean(v.notes) || undefined;
  return { errors, data: out, key: `${out.propertyName.toLowerCase()}|${out.unitNumber.toLowerCase()}` };
}

// Do two date ranges overlap (inclusive)?
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart <= bEnd && bStart <= aEnd;

module.exports = { KINDS, MAX_ROWS, COLUMNS, checkHeaders, template, readRow, readDate, readMoney, overlaps, EMAIL };
