import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export class UploadImageDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  alt?: string;
}

export class MediaQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  mimeType?: string;
}
