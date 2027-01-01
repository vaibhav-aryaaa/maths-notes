import * as Sentry from '@sentry/react';
import type { BrowserOptions } from '@sentry/react';

export function getSentryInitOptions(dsn: string): BrowserOptions {
  return {
    dsn,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
  };
}
