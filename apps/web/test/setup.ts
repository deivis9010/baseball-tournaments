// The matchers are registered on the `expect` this file imports instead of importing
// '@testing-library/jest-dom/vitest': that entry imports its own 'vitest', which on Windows
// can resolve to a second module instance (drive letter casing) and leave the test's
// `expect` without the matchers. Their types come from `types` in tsconfig.test.json.
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

expect.extend(matchers);

// Without Vitest globals, Testing Library cannot register its automatic cleanup.
afterEach(() => {
  cleanup();
});
