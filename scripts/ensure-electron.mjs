import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Workaround for extract-zip silently failing on Node 24+ when extracting macOS Electron.app symlinks
if (process.platform !== 'darwin') process.exit(0);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '../node_modules/electron');
const pathTxt = path.join(electronDir, 'path.txt');
const distDir = path.join(electronDir, 'dist');
const relExec = 'Electron.app/Contents/MacOS/Electron';

if (!fs.existsSync(electronDir)) process.exit(0);
if (fs.existsSync(pathTxt) && fs.existsSync(path.join(distDir, relExec))) {
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8'));
const cacheDir = path.join(os.homedir(), 'Library/Caches/electron');
if (!fs.existsSync(cacheDir)) process.exit(0);

const zipName = `electron-v${pkg.version}-darwin-${process.arch}.zip`;
let foundZip = null;
for (const entry of fs.readdirSync(cacheDir)) {
  const candidate = path.join(cacheDir, entry, zipName);
  if (fs.existsSync(candidate)) {
    foundZip = candidate;
    break;
  }
}

if (foundZip) {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  execFileSync('ditto', ['-x', '-k', foundZip, distDir]);
  fs.writeFileSync(pathTxt, relExec, 'utf8');
  console.log(`Repaired Electron ${pkg.version} bundle via ditto.`);
}
