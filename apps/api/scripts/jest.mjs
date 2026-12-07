// Runs Jest with `--experimental-vm-modules` (needed to load the ESM-only Nest packages)
// without hardcoding where npm installed it. Works the same from cmd, PowerShell and POSIX shells.
//
// Nest 12 ships ESM-only packages, and Jest can only load them through Node's vm modules, which
// print an ExperimentalWarning on every run. `--disable-warning=ExperimentalWarning` hides only
// that warning type; every other warning stays visible. CI runs it on Linux (ubuntu-24.04) as well
// as on Windows locally. Move to Vitest through an ADR if vm modules cause problems.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const jestBin = require.resolve('jest/bin/jest');

const nodeFlags = ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning'];

const result = spawnSync(process.execPath, [...nodeFlags, jestBin, ...process.argv.slice(2)], {
  stdio: 'inherit',
});

if (result.error) {
  console.error(result.error);
}
process.exit(result.status ?? 1);
