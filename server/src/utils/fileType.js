// What kind of file is this, judged by its first bytes. The name and the type the browser claims are not
// trusted: someone could call a program "photo.jpg". Only pictures and PDFs are accepted.

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per file

const startsWith = (buf, bytes, offset = 0) => buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg' };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: 'image/png', ext: 'png' };
  // WebP: "RIFF" + 4 size bytes + "WEBP"
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: 'application/pdf', ext: 'pdf' }; // "%PDF-"
  return null;
}

// A name that is safe to store and to put in a download header: no folders, no control characters, not too long,
// and always ending in the extension of what the file really is.
function safeName(original, ext) {
  let base = String(original || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[\\/]/)
    .pop()
    .trim();
  base = base.replace(/\.[A-Za-z0-9]{1,5}$/, ''); // drop whatever extension it claimed
  base = base.replace(/^\.+/, '').replace(/["<>:|?*]/g, '_').trim();
  if (!base) base = 'file';
  if (base.length > 100) base = base.slice(0, 100).trim();
  return `${base}.${ext}`;
}

module.exports = { MAX_BYTES, sniff, safeName };
