import { describe, expect, it, jest } from '@jest/globals';
import {
  EDGE_PROXY_SECRET_MISSING_WARNING,
  logStartupWarnings,
  STARTUP_LOG_CONTEXT,
  startupWarnings,
} from '../../../../src/core/bootstrap/startup-warnings';

/** Test-only fake secret (32+ characters). Never a real key. */
const FAKE_EDGE_SECRET = 'fake-edge-proxy-secret-xxxxxxxxxxxxxxxx';

describe('startupWarnings', () => {
  it('warns when production runs without EDGE_PROXY_SECRET', () => {
    const warnings = startupWarnings({ isProduction: true, edgeProxy: { secret: undefined } });

    expect(warnings).toEqual([EDGE_PROXY_SECRET_MISSING_WARNING]);
  });

  it('does not warn when production has EDGE_PROXY_SECRET', () => {
    const warnings = startupWarnings({ isProduction: true, edgeProxy: { secret: FAKE_EDGE_SECRET } });

    expect(warnings).toEqual([]);
  });

  it('does not warn outside production', () => {
    const warnings = startupWarnings({ isProduction: false, edgeProxy: { secret: undefined } });

    expect(warnings).toEqual([]);
  });
});

describe('logStartupWarnings', () => {
  it('logs each warning once at warn, with the bootstrap context and without the secret', () => {
    const warn = jest.fn();

    logStartupWarnings({ isProduction: true, edgeProxy: { secret: undefined } }, { warn });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(EDGE_PROXY_SECRET_MISSING_WARNING, STARTUP_LOG_CONTEXT);
  });

  it('logs nothing when there is nothing to warn about', () => {
    const warn = jest.fn();

    logStartupWarnings({ isProduction: true, edgeProxy: { secret: FAKE_EDGE_SECRET } }, { warn });

    expect(warn).not.toHaveBeenCalled();
  });
});
