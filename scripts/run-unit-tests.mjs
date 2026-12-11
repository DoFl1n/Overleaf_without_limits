import esbuild from 'esbuild';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outFile = path.join(rootDir, 'dist-electron', 'unit-tests.cjs');

await esbuild.build({
  entryPoints: [path.join(rootDir, 'tests', 'unit.test.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: outFile,
  external: ['electron', 'node:test', 'node:assert/strict'],
});

try {
  execFileSync(process.execPath, ['--test', outFile], { cwd: rootDir, stdio: 'inherit' });
} catch (err) {
  const status = typeof err === 'object' && err && 'status' in err ? Number(err.status) : 1;
  process.exit(status || 1);
}
