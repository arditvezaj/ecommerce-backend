import { applyDecorators } from '@nestjs/common';
import { Expose, Transform } from 'class-transformer';

/**
 * Lets a DTO property be supplied under alternative names, so the API can
 * accept both its canonical field names and the ones used by existing
 * clients (e.g. `ids` or `productIds`, `body` or `message`).
 *
 * `@Expose()` makes class-transformer visit the property even when the
 * canonical key is absent from the payload; the transform then falls back
 * to the first alias present. Aliases are stripped afterwards by the
 * global `whitelist` validation option.
 */
export const Alias = (...aliases: string[]) =>
  applyDecorators(
    Expose(),
    Transform(
      ({
        obj,
        key,
        value,
      }: {
        obj: Record<string, unknown>;
        key: string;
        value: unknown;
      }) => {
        if (obj[key] !== undefined) return value;
        for (const alias of aliases) {
          if (obj[alias] !== undefined) return obj[alias];
        }
        return value;
      },
    ),
  );
