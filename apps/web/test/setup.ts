// The matchers are registered on the `expect` this file imports instead of importing
// '@testing-library/jest-dom/vitest': that entry imports its own 'vitest', which on Windows
// can resolve to a second module instance (drive letter casing) and leave the test's
// `expect` without the matchers. Their types come from `types` in tsconfig.test.json.
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

expect.extend(matchers);

// `findBy*` waits up to 1 s by default. The first render of the whole app in a file (router, i18n,
// session provider) can take longer while every workspace runs its tests with coverage at once,
// which made a route test fail now and then. A longer wait only slows down a test that fails anyway.
configure({ asyncUtilTimeout: 5_000 });

// Without Vitest globals, Testing Library cannot register its automatic cleanup.
afterEach(() => {
  cleanup();
});
