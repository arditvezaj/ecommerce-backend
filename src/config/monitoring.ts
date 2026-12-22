import * as Sentry from '@sentry/node';

/** Error reporting is on only when SENTRY_DSN is set. */
export function initMonitoring() {
  if (!process.env.SENTRY_DSN) return;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? 'development',
    release: process.env.RELEASE_VERSION || undefined,
    // Errors only. Request bodies, cookies and IPs hold personal data.
    tracesSampleRate: 0,
    sendDefaultPii: false,
    beforeSend(event) {
      delete event.request;
      return event;
    },
  });
}

export function reportError(error: unknown, requestId?: string) {
  if (!process.env.SENTRY_DSN) return;
  Sentry.captureException(error, { tags: { requestId } });
}
