import type { PaginationQueryDto } from '../dto/pagination-query.dto';

type Direction = 'asc' | 'desc';
type OrderByBuilder = (direction: Direction) => Record<string, unknown>;

/**
 * Maps a client sort field onto a Prisma `orderBy`, using an allow-list so
 * unknown or client-only field names (e.g. `orderNumber`, `total`) never
 * reach Prisma and cause a 500. Values may be a column name or a builder
 * for relation/nested ordering.
 */
export const resolveOrderBy = (
  query: Pick<PaginationQueryDto, 'sortField' | 'sortDirection'>,
  allowed: Record<string, string | OrderByBuilder>,
  fallback = 'createdAt',
) => {
  const direction: Direction = query.sortDirection === 'asc' ? 'asc' : 'desc';
  const target = (query.sortField && allowed[query.sortField]) || fallback;
  return typeof target === 'function'
    ? target(direction)
    : { [target]: direction };
};
