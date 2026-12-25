const test = require('node:test');
const assert = require('node:assert/strict');
const { sniff, safeName, MAX_BYTES } = require('../src/utils/fileType');
const { canView, canUpload, canDelete } = require('../src/modules/attachments/attachments.access');

const bytes = (...head) => Buffer.concat([Buffer.from(head), Buffer.alloc(32)]);

test('recognises pictures and PDFs by their first bytes', () => {
  assert.deepEqual(sniff(bytes(0xff, 0xd8, 0xff, 0xe0)), { mime: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(sniff(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), { mime: 'image/png', ext: 'png' });
  assert.deepEqual(sniff(Buffer.from('%PDF-1.7\n' + 'x'.repeat(20))), { mime: 'application/pdf', ext: 'pdf' });
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);
  assert.deepEqual(sniff(webp), { mime: 'image/webp', ext: 'webp' });
});

test('refuses everything else, whatever it is called', () => {
  assert.equal(sniff(Buffer.from('MZ' + 'x'.repeat(40))), null); // a Windows program
  assert.equal(sniff(Buffer.from('<script>alert(1)</script>' + ' '.repeat(10))), null);
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null); // SVG can carry scripts
  assert.equal(sniff(Buffer.from('GIF89a' + 'x'.repeat(20))), null);
  assert.equal(sniff(Buffer.from('PK\u0003\u0004' + 'x'.repeat(40))), null); // zip / docx
  assert.equal(sniff(Buffer.alloc(5)), null); // too short to tell
  assert.equal(sniff(Buffer.alloc(0)), null);
  assert.equal(sniff('not a buffer'), null);
  assert.equal(sniff(Buffer.from('RIFF....WAVE' + 'x'.repeat(20))), null); // RIFF but not WebP
});

test('the size limit is 10 MB', () => {
  assert.equal(MAX_BYTES, 10 * 1024 * 1024);
});

test('file names are cleaned and always end in the real extension', () => {
  assert.equal(safeName('Lease agreement.pdf', 'pdf'), 'Lease agreement.pdf');
  assert.equal(safeName('photo.exe', 'jpg'), 'photo.jpg'); // the claimed extension is dropped
  assert.equal(safeName('../../etc/passwd', 'pdf'), 'passwd.pdf');
  assert.equal(safeName('C:\\Users\\me\\tap.JPG', 'jpg'), 'tap.jpg');
  assert.equal(safeName('  ', 'png'), 'file.png');
  assert.equal(safeName(undefined, 'png'), 'file.png');
  assert.equal(safeName('.hidden', 'png'), 'hidden.png');
  assert.equal(safeName('a"b<c>d?.png', 'png'), 'a_b_c_d_.png');
  assert.equal(safeName('line\nbreak\u0000.pdf', 'pdf'), 'linebreak.pdf');
  assert.equal(safeName('x'.repeat(300) + '.pdf', 'pdf').length, 104);
});

const staff = (role) => ({ id: `${role}-1`, role });
const repair = { status: 'in_progress', assignedToId: 'maintenance-1', tenantUserId: 'tenant-1' };

test('office staff can see every repair request file; others only their own', () => {
  for (const role of ['admin', 'manager', 'accountant']) assert.equal(canView(staff(role), 'maintenance', repair), true);
  assert.equal(canView(staff('maintenance'), 'maintenance', repair), true);
  assert.equal(canView({ id: 'maintenance-2', role: 'maintenance' }, 'maintenance', repair), false);
  assert.equal(canView(staff('tenant'), 'maintenance', repair), true);
  assert.equal(canView({ id: 'tenant-2', role: 'tenant' }, 'maintenance', repair), false);
  assert.equal(canView(staff('tenant'), 'maintenance', { status: 'open' }), false); // request with no tenant
});

test('who can add photos to a repair request', () => {
  assert.equal(canUpload(staff('manager'), 'maintenance', { ...repair, status: 'closed' }), true);
  assert.equal(canUpload(staff('tenant'), 'maintenance', repair), true);
  assert.equal(canUpload(staff('maintenance'), 'maintenance', repair), true);
  for (const status of ['closed', 'cancelled']) {
    assert.equal(canUpload(staff('tenant'), 'maintenance', { ...repair, status }), false);
    assert.equal(canUpload(staff('maintenance'), 'maintenance', { ...repair, status }), false);
  }
  assert.equal(canUpload(staff('accountant'), 'maintenance', repair), false);
});

test('lease documents: staff and accountants read, the tenant reads their own, only admin and manager change them', () => {
  const lease = { tenantUserId: 'tenant-1' };
  assert.equal(canView(staff('accountant'), 'lease', lease), true);
  assert.equal(canView(staff('tenant'), 'lease', lease), true);
  assert.equal(canView({ id: 'tenant-2', role: 'tenant' }, 'lease', lease), false);
  assert.equal(canView(staff('maintenance'), 'lease', lease), false);
  assert.equal(canUpload(staff('manager'), 'lease', lease), true);
  assert.equal(canUpload(staff('accountant'), 'lease', lease), false);
  assert.equal(canUpload(staff('tenant'), 'lease', lease), false);
  assert.equal(canDelete(staff('tenant'), 'lease', lease, { uploadedBy: 'tenant-1' }), false);
});

test('tenant documents (such as ID copies) are for admin and manager only', () => {
  for (const role of ['admin', 'manager']) {
    assert.equal(canView(staff(role), 'tenant', {}), true);
    assert.equal(canUpload(staff(role), 'tenant', {}), true);
    assert.equal(canDelete(staff(role), 'tenant', {}, { uploadedBy: 'x' }), true);
  }
  for (const role of ['accountant', 'maintenance', 'tenant']) assert.equal(canView(staff(role), 'tenant', {}), false);
});

test('a tenant can remove only their own photo, and only while the request is still going', () => {
  const mine = { uploadedBy: 'tenant-1' };
  const notMine = { uploadedBy: 'manager-1' };
  assert.equal(canDelete(staff('tenant'), 'maintenance', repair, mine), true);
  assert.equal(canDelete(staff('tenant'), 'maintenance', repair, notMine), false);
  assert.equal(canDelete(staff('tenant'), 'maintenance', { ...repair, status: 'closed' }, mine), false);
  assert.equal(canDelete(staff('manager'), 'maintenance', { ...repair, status: 'closed' }, notMine), true);
  assert.equal(canDelete({ id: 'tenant-2', role: 'tenant' }, 'maintenance', repair, { uploadedBy: 'tenant-2' }), false); // cannot even see it
});

test('unknown kinds of owner are refused', () => {
  assert.equal(canView(staff('admin'), 'invoice', {}), false);
});
