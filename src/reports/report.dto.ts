import { IsDateString, IsIn, IsOptional } from 'class-validator';

export const REPORTS = ['sales', 'profit', 'tax', 'coupons', 'inventory'];

export class ReportQueryDto {
  /** First and last day (both included), YYYY-MM-DD in UTC. Default: last 30 days. */
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  /** Sales report only. */
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  groupBy?: string;
}

export class ReportExportDto extends ReportQueryDto {
  @IsIn(REPORTS)
  report!: string;
}
