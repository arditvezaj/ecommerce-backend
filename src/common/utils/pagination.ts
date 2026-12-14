import type { CollectionResponse } from '../types';
import type { PaginationQueryDto } from '../dto/pagination-query.dto';

export const toSkipTake = (query: PaginationQueryDto) => ({
  skip: (query.page - 1) * query.pageSize,
  take: query.pageSize,
});

export const collectionResponse = <T>(
  data: T[],
  totalItems: number,
  query: PaginationQueryDto,
): CollectionResponse<T> => ({
  data,
  meta: {
    page: query.page,
    pageSize: query.pageSize,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
  },
});

export const buildOrderBy = (
  query: PaginationQueryDto,
  fallback = 'createdAt',
) => ({
  [query.sortField || fallback]: query.sortDirection || 'desc',
});

export const containsInsensitive = (value?: string) =>
  value?.trim()
    ? {
        contains: value.trim(),
        mode: 'insensitive' as const,
      }
    : undefined;
