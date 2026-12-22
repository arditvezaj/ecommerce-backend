import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateFaqDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  question!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10_000)
  answer!: string;

  /** Heading to group questions by, e.g. "Delivery". */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  topic?: string | null;

  /** `{ "de": { "question", "answer", "topic" } }` */
  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown> | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
export class UpdateFaqDto extends PartialType(CreateFaqDto) {}

export class CreatePageDto {
  /** Part of the address: "terms", "privacy", "returns"… */
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MaxLength(60)
  slug!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  /** Markdown. */
  @IsString()
  @MaxLength(200_000)
  body!: string;

  /** `{ "de": { "title", "body" } }` */
  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown> | null;

  /** Only published pages are visible in the app. */
  @IsOptional()
  @IsBoolean()
  published?: boolean;
}
export class UpdatePageDto extends PartialType(CreatePageDto) {}
