import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../constants';

const toInt = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
};

export class PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => toInt(value, DEFAULT_PAGE))
  @IsInt()
  @Min(1)
  page = DEFAULT_PAGE;

  @IsOptional()
  @Transform(({ value }) => toInt(value, DEFAULT_PAGE_SIZE))
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize = DEFAULT_PAGE_SIZE;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  @Transform(
    ({ obj, value }) => value ?? obj?.sort?.field ?? obj?.['sort[field]'],
  )
  sortField?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  @Transform(
    ({ obj, value }) =>
      value ?? obj?.sort?.direction ?? obj?.['sort[direction]'] ?? 'desc',
  )
  sortDirection: 'asc' | 'desc' = 'desc';
}
