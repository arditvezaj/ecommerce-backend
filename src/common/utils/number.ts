/** Converts Prisma Decimal (or any numeric-like) values to plain numbers. */
export const toNumber = (value: unknown): number =>
  value === null || value === undefined ? 0 : Number(value);

export const toNullableNumber = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

export const roundMoney = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;
