import type { Logger } from '@nestjs/common';

/**
 * Runs follow-up work (audit, notifications) for something already committed.
 * A failure is logged, never thrown: the client must not be told that an
 * order failed when it was in fact placed or cancelled.
 */
export async function bestEffort(
  logger: Logger,
  label: string,
  work: () => Promise<unknown>,
) {
  try {
    await work();
  } catch (error) {
    logger.error(
      `${label} failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
