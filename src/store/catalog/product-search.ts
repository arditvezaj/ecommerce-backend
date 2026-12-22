import { Prisma } from '@prisma/client';

/** At most this many matches are considered; plenty for browsing. */
const LIMIT = 1000;
/** How alike a word must be to count as a typo of the search (0-1). */
const SIMILARITY = 0.5;

const fold = (sql: Prisma.Sql) => Prisma.sql`unaccent(lower(${sql}))`;

/** Every translated text of a product, joined. */
const TRANSLATED = Prisma.sql`COALESCE((
  SELECT string_agg(texts.value, ' ')
  FROM jsonb_each(CASE WHEN jsonb_typeof(p."translations") = 'object' THEN p."translations" ELSE '{}'::jsonb END) AS copy,
       jsonb_each_text(CASE WHEN jsonb_typeof(copy.value) = 'object' THEN copy.value ELSE '{}'::jsonb END) AS texts
), '')`;

/**
 * Ids of active products matching a search, best first. Accents and case
 * don't matter ("kepuce" finds "Këpucë") and translations are searched too.
 * Only when nothing contains the words are names compared by similarity, so
 * a typo ("hodie") still finds something without polluting good results.
 */
export async function searchProductIds(
  client: Pick<Prisma.TransactionClient, '$queryRaw'>,
  search: string,
  limit = LIMIT,
): Promise<string[]> {
  const query = search.trim().slice(0, 100);
  if (!query) return [];
  const text = fold(Prisma.sql`concat_ws(' ', p."name", p."sku", p."barcode",
    p."shortDescription", p."description", b."name", ${TRANSLATED})`);
  const name = fold(Prisma.sql`p."name" || ' ' || ${TRANSLATED}`);
  const exact = await client.$queryRaw<Array<{ id: string }>>`
    SELECT p."id"
    FROM "Product" p LEFT JOIN "Brand" b ON b."id" = p."brandId"
    WHERE p."status" = 'ACTIVE'
      AND position(${fold(Prisma.sql`${query}::text`)} IN ${text}) > 0
    ORDER BY position(${fold(Prisma.sql`${query}::text`)} IN ${name}) = 0, p."createdAt" DESC
    LIMIT ${limit}`;
  if (exact.length || query.length < 3) return exact.map((row) => row.id);
  const fuzzy = await client.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM (
      SELECT p."id", word_similarity(${fold(Prisma.sql`${query}::text`)}, ${name}) AS score
      FROM "Product" p
      WHERE p."status" = 'ACTIVE'
    ) ranked
    WHERE score >= ${SIMILARITY}
    ORDER BY score DESC
    LIMIT ${limit}`;
  return fuzzy.map((row) => row.id);
}
