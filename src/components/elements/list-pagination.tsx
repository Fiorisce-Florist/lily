import Link from "next/link";
export function ListPagination({
  path,
  page,
  totalCount,
  query = "",
}: {
  path: string;
  page: number;
  totalCount: number;
  query?: string;
}) {
  const pages = Math.max(1, Math.ceil(totalCount / 20));
  const url = (p: number) => `${path}?${query ? `${query}&` : ""}page=${p}`;
  if (pages === 1 && page === 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-6 flex items-center justify-between gap-4">
      {page > 1 ? <Link href={url(page - 1)}>Previous</Link> : <span />}
      <span>
        Page {page} of {pages}
      </span>
      {page < pages ? <Link href={url(page + 1)}>Next</Link> : <span />}
    </nav>
  );
}
