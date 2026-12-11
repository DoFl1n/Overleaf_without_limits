import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

await Promise.all([
  build({
    entryPoints: [path.join(root, 'electron/main.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: path.join(root, 'dist-electron/main.cjs'),
    external: ['electron'],
    sourcemap: true,
  }),
  build({
    entryPoints: [path.join(root, 'electron/preload.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: path.join(root, 'dist-electron/preload.cjs'),
    external: ['electron'],
    sourcemap: true,
  }),
]);

console.log('Built Electron main and preload bundles.');
