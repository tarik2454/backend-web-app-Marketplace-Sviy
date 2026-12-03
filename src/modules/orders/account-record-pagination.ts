export type AccountRecordsPage<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type AccountRecordsPageQuery = {
  page?: number;
  page_size?: number;
  search?: string;
  ordering?: string;
  status?: string;
  direction?: string;
};

export function getAccountRecordsPageWindow(query: AccountRecordsPageQuery) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.page_size ?? 20));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function createAccountRecordsPage<T>(
  results: T[],
  count: number,
  page: number,
  pageSize: number,
  query: AccountRecordsPageQuery,
): AccountRecordsPage<T> {
  return {
    count,
    next:
      page * pageSize < count
        ? createPageLink(page + 1, pageSize, query)
        : null,
    previous: page > 1 ? createPageLink(page - 1, pageSize, query) : null,
    results,
  };
}

function createPageLink(
  page: number,
  pageSize: number,
  query: AccountRecordsPageQuery,
): string {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  });
  for (const key of ['search', 'ordering', 'status', 'direction'] as const) {
    const value = query[key]?.trim();
    if (value && value !== 'all') params.set(key, value);
  }
  return `?${params.toString()}`;
}
