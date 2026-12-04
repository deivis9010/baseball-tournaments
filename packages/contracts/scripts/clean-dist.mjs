// Removes the build output before compiling, so deleted sources leave no stale files in dist.
// Uses node:fs instead of `rm -rf` to work on every platform.
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const distDir = fileURLToPath(new URL('../dist', import.meta.url));

await rm(distDir, { recursive: true, force: true });
