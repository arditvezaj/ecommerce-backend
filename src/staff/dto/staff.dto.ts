import { IsString, MaxLength, MinLength } from 'class-validator';

export class StaffLookupQueryDto {
  /** Scanned barcode/QR value or typed SKU / order number. */
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  code!: string;
}
