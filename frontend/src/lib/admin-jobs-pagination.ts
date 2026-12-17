export type AdminJobPageEntry = number | { ellipsisAfter: number };

export function adminJobPageEntries(total: number, pageSize: number, page: number): AdminJobPageEntry[] {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index);

  const current = Math.min(Math.max(page, 0), pageCount - 1);
  const selected = [...new Set([0, current - 1, current, current + 1, pageCount - 1])]
    .filter((number) => number >= 0 && number < pageCount)
    .sort((left, right) => left - right);
  const entries: AdminJobPageEntry[] = [];
  selected.forEach((number, index) => {
    if (index > 0) {
      const previous = selected[index - 1];
      if (previous !== undefined && number - previous === 2) entries.push(previous + 1);
      else if (previous !== undefined && number - previous > 2) entries.push({ ellipsisAfter: previous });
    }
    entries.push(number);
  });
  return entries;
}

export function adminJobResultRange(total: number, pageSize: number, page: number) {
  return {
    first: total === 0 ? 0 : page * pageSize + 1,
    last: Math.min((page + 1) * pageSize, total),
  };
}
