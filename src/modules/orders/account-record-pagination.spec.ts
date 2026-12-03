import { createAccountRecordsPage } from './account-record-pagination';

describe('account record pagination', () => {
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
      previous:
        '?page=1&page_size=10&search=vegetables&ordering=-total&status=new',
      results: [{ id: 'record-2' }],
    });
  });
});
