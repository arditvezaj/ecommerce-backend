import { Transform } from 'class-transformer';

/**
 * Parses boolean query params. `@Type(() => Boolean)` is wrong for query
 * strings because `Boolean('false') === true`. The raw value is read from
 * `obj` because implicit conversion has already coerced `value` by now.
 * Unrecognised strings are passed through so `@IsBoolean()` rejects them.
 */
export const ToBoolean = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw === 'boolean') return raw;
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return raw;
  });
