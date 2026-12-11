import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Cross-platform Electron binary safeguard:
 *  1. Handles npm 11.21+ `allowScripts` blocking `electron`'s own postinstall
 *     (which skips `node_modules/electron/install.js`, leaving `path.txt` & `dist/` missing).
 *  2. Handles Node 24/26 `extract-zip` symlink bugs when extracting macOS Electron.app
 *     or Linux Electron zip archives from cache.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '../node_modules/electron');
const pathTxt = path.join(electronDir, 'path.txt');
const distDir = path.join(electronDir, 'dist');

if (!fs.existsSync(electronDir)) {
  process.exit(0);
}

function getExpectedRelExec() {
  if (process.platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  if (process.platform === 'win32') return 'electron.exe';
  return 'electron';
}

const relExec = getExpectedRelExec();

function isElectronReady() {
  if (!fs.existsSync(pathTxt)) return false;
  const recorded = fs.readFileSync(pathTxt, 'utf8').trim();
  if (!recorded) return false;
  return fs.existsSync(path.join(distDir, recorded));
}

if (isElectronReady()) {
  process.exit(0);
}

// Step 1: Run electron's own install.js directly (handles npm allowScripts skipping it)
const installScript = path.join(electronDir, 'install.js');
if (fs.existsSync(installScript)) {
  try {
    console.log('Electron binary missing — running node_modules/electron/install.js...');
    execFileSync(process.execPath, [installScript], {
      cwd: electronDir,
      stdio: 'inherit',
      env: process.env,
    });
  } catch (err) {
    console.warn(
      'electron/install.js exited with an error; will attempt cache extraction fallback:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

if (isElectronReady()) {
  process.exit(0);
}

// Step 2: Fallback extraction directly from Electron's download cache
// (fixes Node 24/26 extract-zip symlink issues on macOS and unzip fallback on Linux)
function findCachedZip(version) {
  const platformTag = process.platform;
  const zipName = `electron-v${version}-${platformTag}-${process.arch}.zip`;
  const candidateCaches = [];

  if (process.platform === 'darwin') {
    candidateCaches.push(path.join(os.homedir(), 'Library/Caches/electron'));
  } else if (process.platform === 'linux') {
    if (process.env.XDG_CACHE_HOME) {
      candidateCaches.push(path.join(process.env.XDG_CACHE_HOME, 'electron'));
    }
    candidateCaches.push(path.join(os.homedir(), '.cache/electron'));
  } else if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      candidateCaches.push(path.join(process.env.LOCALAPPDATA, 'electron', 'Cache'));
    }
  }

  for (const cacheDir of candidateCaches) {
    if (!fs.existsSync(cacheDir)) continue;
    const direct = path.join(cacheDir, zipName);
    if (fs.existsSync(direct)) return direct;
    try {
      for (const entry of fs.readdirSync(cacheDir)) {
        const nested = path.join(cacheDir, entry, zipName);
        if (fs.existsSync(nested)) return nested;
      }
    } catch {
      // ignore unreadable cache subdir
    }
  }
  return null;
}

const pkg = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8'));
const foundZip = findCachedZip(pkg.version);

if (foundZip) {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  if (process.platform === 'darwin') {
    execFileSync('ditto', ['-x', '-k', foundZip, distDir]);
  } else if (process.platform === 'linux') {
    let extracted = false;
    for (const [cmd, args] of [
      ['unzip', ['-oq', foundZip, '-d', distDir]],
      ['bsdtar', ['-xf', foundZip, '-C', distDir]],
      ['python3', ['-m', 'zipfile', '-e', foundZip, distDir]],
    ]) {
      try {
        execFileSync(cmd, args);
        extracted = true;
        break;
      } catch {
        // try next extractor
      }
    }
    if (extracted) {
      for (const binName of [relExec, 'chrome_crashpad_handler', 'chrome-sandbox']) {
        const binFull = path.join(distDir, binName);
        if (fs.existsSync(binFull)) {
          fs.chmodSync(binFull, 0o755);
        }
      }
    }
  }

  if (fs.existsSync(path.join(distDir, relExec))) {
    fs.writeFileSync(pathTxt, relExec, 'utf8');
    console.log(`Repaired Electron ${pkg.version} bundle from cache (${foundZip}).`);
    process.exit(0);
  }
}

if (!isElectronReady()) {
  console.error(
    `[ensure-electron] Electron ${pkg.version} binary is still missing at ${path.join(distDir, relExec)}.\n` +
      `Try running: node node_modules/electron/install.js`
  );
  process.exit(1);
}
