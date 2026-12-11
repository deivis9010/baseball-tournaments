// Type-checks every TypeScript project of the web app and reports all of them in one run.
// Chaining `tsc -p a && tsc -p b` stops at the first failing project and hides the errors of the
// rest. `tsc -b` would check them all, but build mode always writes .tsbuildinfo files.
// Works the same from cmd, PowerShell and POSIX shells (no `shell: true`, no hardcoded bin path).
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc');
const webDir = path.resolve(import.meta.dirname, '..');

const projects = ['tsconfig.app.json', 'tsconfig.node.json', 'tsconfig.functions.json', 'tsconfig.test.json'];
const failed = [];

for (const project of projects) {
  console.log(`\n> tsc --noEmit -p ${project}`);
  const result = spawnSync(process.execPath, [tscBin, '--noEmit', '-p', project], {
    cwd: webDir,
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(result.error);
  }
  if (result.status !== 0) {
    failed.push(project);
  }
}

if (failed.length > 0) {
  console.error(`\nType-check failed in: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('\nAll projects type-check.');
