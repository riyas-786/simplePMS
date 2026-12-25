import { cleanParams } from './paging';

describe('cleanParams', () => {
  it('drops empty values and turns the rest into text', () => {
    expect(cleanParams({ page: 2, limit: 25, search: '', type: undefined, isActive: null })).toEqual({ page: '2', limit: '25' });
  });

  it('keeps zero and false, which are real values', () => {
    expect(cleanParams({ page: 0, active: false, q: 'tower' })).toEqual({ page: '0', active: 'false', q: 'tower' });
  });
});
