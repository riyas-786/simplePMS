// A small CSV reader (RFC 4180): quoted fields, doubled quotes, line breaks inside quotes, BOM, and the comma,
// semicolon or tab separators that Excel produces in different countries.
function detectDelimiter(firstLine) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}

function parseCsv(input, { keepBlank = false } = {}) {
  let text = String(input ?? '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delimiter = detectDelimiter(firstLine);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;
  const endField = () => {
    row.push(wasQuoted ? field : field.trim());
    field = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endField();
    if (keepBlank || row.some((c) => c !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field.trim() === '') {
      quoted = true;
      wasQuoted = true;
      field = '';
    } else if (ch === delimiter) endField();
    else if (ch === '\n') endRow();
    else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      endRow();
    } else field += ch;
  }
  if (quoted) throw new Error('A quote was opened and never closed. Check the file around the end.');
  if (field !== '' || row.length) endRow();
  return { rows, delimiter };
}

// First row = headers. Returns objects keyed by the normalised header, plus the original row numbers
// (row 1 is the header, so the first data row is row 2, as in Excel).
const normaliseHeader = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

function toRecords(input) {
  const { rows } = parseCsv(input, { keepBlank: true }); // blank lines are kept so row numbers match Excel
  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0].map(normaliseHeader);
  const records = rows.slice(1).map((cells, i) => ({ cells, row: i + 2 })).filter(({ cells }) => cells.some((c) => c !== '')).map(({ cells, row }) => {
    const values = {};
    headers.forEach((h, c) => {
      if (h) values[h] = (cells[c] ?? '').trim();
    });
    return { row, values, extraCells: cells.length > headers.length && cells.slice(headers.length).some((c) => c !== '') };
  });
  return { headers, records };
}

// One CSV line for the template download.
const csvLine = (cells) => cells.map((c) => (/[",;\n\r\t]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',');

module.exports = { parseCsv, toRecords, csvLine, normaliseHeader };
