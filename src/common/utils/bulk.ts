/**
 * Standard response for bulk and single destructive actions. Keeps the
 * legacy `success`/`count` fields and adds `affectedIds`/`skippedIds`,
 * which the admin dashboard and mobile clients use to reconcile state.
 */
export const bulkResult = (
  requestedIds: readonly string[],
  affectedIds: readonly string[],
) => {
  const affected = new Set(affectedIds);
  return {
    success: true,
    count: affected.size,
    affectedIds: [...affected],
    skippedIds: requestedIds.filter((id) => !affected.has(id)),
  };
};
