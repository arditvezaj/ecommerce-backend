import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsUUID } from 'class-validator';
import { Alias } from '../decorators/alias.decorator';

/**
 * Accepts `ids` or any resource-specific alias used by clients
 * (`productIds`, `dealIds`, `reviewIds`, `notificationIds`, ...).
 */
export class BulkIdsDto {
  @Alias(
    'productIds',
    'dealIds',
    'reviewIds',
    'notificationIds',
    'userIds',
    'customerIds',
  )
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsUUID(undefined, { each: true })
  ids!: string[];
}
