import { describe, it, expect } from 'vitest';
import { getSentryInitOptions } from './sentryConfig';

describe('getSentryInitOptions', () => {
  it('excludes replayIntegration and replay sample rates, and disables sendDefaultPii', () => {
    const options = getSentryInitOptions('https://example@sentry.io/123');

    expect(options.sendDefaultPii).toBe(false);
    expect(options).not.toHaveProperty('replaysSessionSampleRate');
    expect(options).not.toHaveProperty('replaysOnErrorSampleRate');

    const integrations = Array.isArray(options.integrations) ? options.integrations : [];
    const names = integrations.map((i) => i.name.toLowerCase());
    expect(names.some((name) => name.includes('replay'))).toBe(false);
  });
});
