import { createAccountRecordsPage } from './account-record-pagination';

describe('account record pagination', () => {
  it('preserves a literal search for all while omitting inactive filters', () => {
    const page = createAccountRecordsPage([], 25, 2, 10, { search: 'all', direction: 'all', status: 'all' });
    expect(page.next).toBe('?page=3&page_size=10&search=all');
    expect(page.previous).toBe('?page=1&page_size=10&search=all');
  });

  it('retains active filters in next and previous links', () => {
    const result = createAccountRecordsPage([{ id: 'record-2' }], 21, 2, 10, {
      search: ' vegetables ',
      ordering: '-total',
      status: 'new',
      direction: 'all',
    });

    expect(result).toEqual({
      count: 21,
      next: '?page=3&page_size=10&search=vegetables&ordering=-total&status=new',
      previous: '?page=1&page_size=10&search=vegetables&ordering=-total&status=new',
      results: [{ id: 'record-2' }],
    });
  });
});
