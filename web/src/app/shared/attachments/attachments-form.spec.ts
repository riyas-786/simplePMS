import { ACCEPT, MAX_BYTES, addedByText, checkFile, formatSize, isImage, isPdf, planUploads, typeOf } from './attachments-form';

const file = (name: string, size = 1000, type = '') => ({ name, size, type });

describe('file sizes', () => {
  it('writes sizes in plain units', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(850)).toBe('850 B');
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatSize(10 * 1024 * 1024)).toBe('10 MB');
  });
});

describe('checking a chosen file', () => {
  it('accepts pictures and PDFs', () => {
    expect(checkFile(file('tap.jpg', 500000, 'image/jpeg'))).toBe(null);
    expect(checkFile(file('wall.PNG', 500000, 'image/png'))).toBe(null);
    expect(checkFile(file('lease.pdf', 500000, 'application/pdf'))).toBe(null);
    expect(checkFile(file('x.webp', 10, 'image/webp'))).toBe(null);
  });

  it('works out the type from the name when the browser gives none', () => {
    expect(typeOf(file('LEASE.PDF'))).toBe('application/pdf');
    expect(typeOf(file('photo.jpeg'))).toBe('image/jpeg');
    expect(typeOf(file('noextension'))).toBe('');
    expect(checkFile(file('lease.pdf', 1000, ''))).toBe(null);
  });

  it('refuses empty files, big files and other kinds of file, in plain words', () => {
    expect(checkFile(file('a.pdf', 0, 'application/pdf'))).toBe('a.pdf is empty.');
    expect(checkFile(file('big.pdf', MAX_BYTES + 1, 'application/pdf'))).toBe('big.pdf is too big (10 MB). The limit is 10 MB.');
    expect(checkFile(file('sheet.xlsx', 1000, 'application/vnd.ms-excel'))).toBe('sheet.xlsx is not a JPG, PNG or WebP picture or a PDF.');
    expect(checkFile(file('movie.mp4', 1000, 'video/mp4'))).toContain('is not a JPG');
    expect(checkFile(file('page.svg', 1000, 'image/svg+xml'))).toContain('is not a JPG');
  });

  it('explains iPhone HEIC photos', () => {
    expect(checkFile(file('IMG_1.HEIC', 1000, 'image/heic'))).toContain('HEIC');
    expect(checkFile(file('IMG_2.heic', 1000, ''))).toContain('HEIC');
  });

  it('accepts exactly the 10 MB limit', () => {
    expect(checkFile(file('ok.pdf', MAX_BYTES, 'application/pdf'))).toBe(null);
  });

  it('offers the browser only the allowed types', () => {
    expect(ACCEPT).toBe('image/jpeg,image/png,image/webp,application/pdf');
    expect(isImage('image/png')).toBe(true);
    expect(isImage('application/pdf')).toBe(false);
    expect(isPdf('application/pdf')).toBe(true);
  });
});

describe('planning an upload', () => {
  it('sends the good files and reports the rest', () => {
    const plan = planUploads([file('a.jpg', 100, 'image/jpeg'), file('b.exe', 100, ''), file('c.pdf', 100, 'application/pdf')], 0, 20);
    expect(plan.accepted.map((f) => f.name)).toEqual(['a.jpg', 'c.pdf']);
    expect(plan.problems).toEqual(['b.exe is not a JPG, PNG or WebP picture or a PDF.']);
  });

  it('stops at the limit per item, counting what is already there', () => {
    const files = [file('1.jpg', 1, 'image/jpeg'), file('2.jpg', 1, 'image/jpeg'), file('3.jpg', 1, 'image/jpeg')];
    const plan = planUploads(files, 18, 20);
    expect(plan.accepted.map((f) => f.name)).toEqual(['1.jpg', '2.jpg']);
    expect(plan.problems).toEqual(['3.jpg was not added: up to 20 files can be attached here.']);
    expect(planUploads(files, 20, 20).accepted).toEqual([]);
  });
});

describe('who added it', () => {
  it('names the person when known', () => {
    expect(addedByText({ uploadedBy: { name: 'Sara' } })).toBe('by Sara');
    expect(addedByText({ uploadedBy: 'abc123' })).toBe('');
    expect(addedByText({ uploadedBy: null })).toBe('');
  });
});
