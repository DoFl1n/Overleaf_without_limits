import esbuild from 'esbuild';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outFile = path.join(rootDir, 'dist-electron', 'formal-verification.cjs');

await esbuild.build({
  entryPoints: [path.join(rootDir, 'verification', 'runVerification.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: outFile,
  external: ['electron'],
});

const extraArgs = process.argv.slice(2);
try {
  execFileSync(process.execPath, [outFile, ...extraArgs], { stdio: 'inherit' });
} catch (err) {
  const status = typeof err === 'object' && err && 'status' in err ? Number(err.status) : 1;
  process.exit(status || 1);
}
