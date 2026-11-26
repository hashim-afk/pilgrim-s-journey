/**
 * Reads every row of a list, page by page.
 *
 * Supabase returns at most 1,000 rows per request (its "Max rows" setting), whatever limit the request asks for. The
 * admin used to read each table in one request, so past 1,000 rows it silently missed some: older payments, for
 * example, so older invoices looked unpaid. This keeps asking for the next page until a page comes back empty, so it
 * also works if the server's page size is smaller. Reads only; nothing here changes data or calculations.
 */
export type PageResult<T> = { data: T[] | null; error: { message: string } | null };

export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  { size = 1000, max = 200_000 }: { size?: number; max?: number } = {},
): Promise<PageResult<T>> {
  const out: T[] = [];
  let from = 0;
  while (from < max) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: null, error };
    const rows = data ?? [];
    if (!rows.length) break;
    out.push(...rows);
    from += rows.length;
  }
  return { data: out, error: null };
}
