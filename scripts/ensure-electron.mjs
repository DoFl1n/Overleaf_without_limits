import crypto from 'node:crypto';
import fs from 'node:fs';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

/**
 * Cross-platform Electron binary safeguard (Windows, macOS, Linux):
 *  1. Handles npm 11.21+ `allowScripts` blocking `electron`'s own postinstall.
 *  2. Handles Node 24/26 `got@11` / `extract-zip` failures or silent exits.
 *  3. Extracts natively per OS:
 *     - macOS:   `ditto -x -k` (preserves .app symlinks & Mach-O bits)
 *     - Windows: built-in `tar.exe -xf` (Win 10 1803+ / Win 11), fallback PowerShell `Expand-Archive`
 *     - Linux:   `unzip` -> `bsdtar` -> `python3 -m zipfile` + chmod 0755
 *  4. Falls back to Node's native `fetch()` + SHA-256 checksum verification against
 *     `node_modules/electron/checksums.json` if `electron/install.js` fails to download.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '../node_modules/electron');
const pathTxt = path.join(electronDir, 'path.txt');
const distDir = path.join(electronDir, 'dist');

if (!fs.existsSync(electronDir)) {
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(path.join(electronDir, 'package.json'), 'utf8'));
const version = pkg.version;

function getExpectedRelExec() {
  if (process.platform === 'darwin') return 'Electron.app/Contents/MacOS/Electron';
  if (process.platform === 'win32') return 'electron.exe';
  return 'electron';
}

function getTargetArch() {
  let arch = process.env.npm_config_arch || process.arch;
  if (process.platform === 'darwin' && arch === 'x64' && !process.env.npm_config_arch) {
    try {
      const translated = execFileSync('sysctl', ['-in', 'sysctl.proc_translated'], {
        encoding: 'utf8',
      }).trim();
      if (translated === '1') arch = 'arm64';
    } catch {
      // ignore
    }
  }
  return arch;
}

const relExec = getExpectedRelExec();
const targetPlatform = process.env.npm_config_platform || process.platform;
const targetArch = getTargetArch();
const zipName = `electron-v${version}-${targetPlatform}-${targetArch}.zip`;

function isElectronReady() {
  if (!fs.existsSync(pathTxt)) return false;
  const recorded = fs.readFileSync(pathTxt, 'utf8').trim();
  if (!recorded) return false;
  return fs.existsSync(path.join(distDir, recorded));
}

function markInstalled() {
  fs.writeFileSync(pathTxt, relExec, 'utf8');
  const versionFile = path.join(distDir, 'version');
  if (!fs.existsSync(versionFile)) {
    fs.writeFileSync(versionFile, `v${version}`, 'utf8');
  }
}

function getCandidateCacheDirs() {
  const dirs = [];
  if (process.env.electron_config_cache) {
    dirs.push(process.env.electron_config_cache);
  }
  if (process.platform === 'darwin') {
    dirs.push(path.join(os.homedir(), 'Library', 'Caches', 'electron'));
  } else if (process.platform === 'linux') {
    if (process.env.XDG_CACHE_HOME) {
      dirs.push(path.join(process.env.XDG_CACHE_HOME, 'electron'));
    }
    dirs.push(path.join(os.homedir(), '.cache', 'electron'));
  } else if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      dirs.push(path.join(process.env.LOCALAPPDATA, 'electron', 'Cache'));
    }
    dirs.push(path.join(os.homedir(), 'AppData', 'Local', 'electron', 'Cache'));
  }
  return [...new Set(dirs)];
}

function findCachedZip() {
  for (const cacheDir of getCandidateCacheDirs()) {
    if (!fs.existsSync(cacheDir)) continue;
    const direct = path.join(cacheDir, zipName);
    if (fs.existsSync(direct) && fs.statSync(direct).size > 1_000_000) {
      return direct;
    }
    try {
      for (const entry of fs.readdirSync(cacheDir)) {
        const nested = path.join(cacheDir, entry, zipName);
        if (fs.existsSync(nested) && fs.statSync(nested).size > 1_000_000) {
          return nested;
        }
      }
    } catch {
      // ignore unreadable cache subdir
    }
  }
  return null;
}

function verifyChecksumIfAvailable(zipPath) {
  const checksumsPath = path.join(electronDir, 'checksums.json');
  if (!fs.existsSync(checksumsPath)) return true;
  try {
    const checksums = JSON.parse(fs.readFileSync(checksumsPath, 'utf8'));
    const expected = checksums[zipName];
    if (!expected) return true;
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(zipPath, 'r');
    try {
      const buf = Buffer.allocUnsafe(1024 * 1024);
      let bytesRead = 0;
      while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        hash.update(buf.subarray(0, bytesRead));
      }
    } finally {
      fs.closeSync(fd);
    }
    const actual = hash.digest('hex').toLowerCase();
    if (actual !== String(expected).toLowerCase()) {
      console.warn(
        `[ensure-electron] Checksum mismatch for ${zipPath} (expected ${expected}, got ${actual}).`
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn(
      '[ensure-electron] Checksum check skipped:',
      err instanceof Error ? err.message : String(err)
    );
    return true;
  }
}

function extractZipNative(zipPath) {
  fs.rmSync(distDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  fs.mkdirSync(distDir, { recursive: true });

  if (process.platform === 'darwin') {
    execFileSync('ditto', ['-x', '-k', zipPath, distDir], { stdio: 'inherit' });
  } else if (process.platform === 'win32') {
    let extracted = false;
    // 1. Windows 10 1803+ & Windows 11 ship native bsdtar (`tar.exe`) which extracts .zip reliably
    try {
      execFileSync('tar.exe', ['-xf', zipPath, '-C', distDir], { stdio: 'inherit' });
      extracted = fs.existsSync(path.join(distDir, relExec));
    } catch {
      extracted = false;
    }
    // 2. Fallback: PowerShell Expand-Archive with -ExecutionPolicy Bypass
    if (!extracted) {
      const escapedZip = zipPath.replace(/'/g, "''");
      const escapedDist = distDir.replace(/'/g, "''");
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          `Expand-Archive -LiteralPath '${escapedZip}' -DestinationPath '${escapedDist}' -Force`,
        ],
        { stdio: 'inherit' }
      );
    }
  } else {
    // Linux / POSIX
    let extracted = false;
    for (const [cmd, args] of [
      ['unzip', ['-oq', zipPath, '-d', distDir]],
      ['bsdtar', ['-xf', zipPath, '-C', distDir]],
      ['python3', ['-m', 'zipfile', '-e', zipPath, distDir]],
    ]) {
      try {
        execFileSync(cmd, args, { stdio: 'inherit' });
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
    markInstalled();
    return true;
  }
  return false;
}

function buildDownloadUrl() {
  const mirror = (
    process.env.ELECTRON_MIRROR ||
    process.env.npm_config_electron_mirror ||
    'https://github.com/electron/electron/releases/download/'
  ).replace(/\/+$/, '');
  const customDir = (
    process.env.ELECTRON_CUSTOM_DIR ||
    process.env.npm_config_electron_custom_dir ||
    `v${version}`
  ).replace(/^\/+|\/+$/g, '');
  return `${mirror}/${customDir}/${zipName}`;
}

async function downloadZipWithNativeFetch() {
  const url = buildDownloadUrl();
  const cacheBase = getCandidateCacheDirs()[0] || os.tmpdir();
  fs.mkdirSync(cacheBase, { recursive: true });
  const targetZip = path.join(cacheBase, zipName);
  const partZip = `${targetZip}.part-${process.pid}`;

  console.log(`[ensure-electron] Downloading ${zipName} via native fetch...`);
  console.log(`[ensure-electron] URL: ${url}`);

  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Overleaf-Without-Limits-Installer' },
  });

  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} ${response.statusText} while downloading ${url}`);
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  let downloaded = 0;
  let lastLoggedPct = -10;

  const readable = Readable.fromWeb(response.body);
  readable.on('data', (chunk) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.floor((downloaded / totalBytes) * 100);
      if (pct >= lastLoggedPct + 20 || pct === 100) {
        lastLoggedPct = pct;
        const mb = (downloaded / 1048576).toFixed(1);
        const totalMb = (totalBytes / 1048576).toFixed(1);
        console.log(`[ensure-electron] Downloaded ${pct}% (${mb} / ${totalMb} MB)`);
      }
    }
  });

  try {
    await pipeline(readable, createWriteStream(partZip));
    if (!verifyChecksumIfAvailable(partZip)) {
      throw new Error(`SHA-256 verification failed for downloaded ${zipName}`);
    }
    fs.rmSync(targetZip, { force: true, maxRetries: 5, retryDelay: 200 });
    try {
      fs.renameSync(partZip, targetZip);
    } catch {
      fs.copyFileSync(partZip, targetZip);
      fs.rmSync(partZip, { force: true });
    }
    return targetZip;
  } catch (err) {
    fs.rmSync(partZip, { force: true });
    throw err;
  }
}

async function main() {
  if (isElectronReady()) {
    process.exit(0);
  }

  // Step 1: If a valid zip is already cached, extract it natively right away (fast & avoids Node 26 bugs)
  const preCachedZip = findCachedZip();
  if (preCachedZip && verifyChecksumIfAvailable(preCachedZip)) {
    try {
      console.log(`[ensure-electron] Extracting cached ${zipName}...`);
      if (extractZipNative(preCachedZip)) {
        console.log(`[ensure-electron] Installed Electron ${version} from cache.`);
        process.exit(0);
      }
    } catch (err) {
      console.warn(
        '[ensure-electron] Native cache extraction failed:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Step 2: Try Electron's own install.js directly (handles npm allowScripts skipping it)
  const installScript = path.join(electronDir, 'install.js');
  if (fs.existsSync(installScript)) {
    try {
      console.log('[ensure-electron] Electron binary missing - running node_modules/electron/install.js...');
      const cleanEnv = { ...process.env };
      delete cleanEnv.ELECTRON_SKIP_BINARY_DOWNLOAD;
      execFileSync(process.execPath, [installScript], {
        cwd: electronDir,
        stdio: 'inherit',
        env: cleanEnv,
      });
    } catch (err) {
      console.warn(
        '[ensure-electron] electron/install.js failed; falling back to native downloader/extractor:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  if (isElectronReady()) {
    process.exit(0);
  }

  // Step 3: Re-check cache (install.js may have downloaded the zip before extract-zip failed on Node 24/26)
  const postCachedZip = findCachedZip();
  if (postCachedZip && verifyChecksumIfAvailable(postCachedZip)) {
    try {
      console.log(`[ensure-electron] Extracting ${zipName} from cache with native OS extractor...`);
      if (extractZipNative(postCachedZip)) {
        console.log(`[ensure-electron] Repaired Electron ${version} bundle from cache.`);
        process.exit(0);
      }
    } catch (err) {
      console.warn(
        '[ensure-electron] Cache extraction failed:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Step 4: Native fetch() download + SHA-256 verification + native OS extraction (zero legacy deps)
  try {
    const downloadedZip = await downloadZipWithNativeFetch();
    console.log(`[ensure-electron] Extracting ${zipName}...`);
    if (extractZipNative(downloadedZip)) {
      console.log(`[ensure-electron] Installed Electron ${version} successfully.`);
      process.exit(0);
    }
  } catch (err) {
    console.error(
      '[ensure-electron] Native download/extract fallback failed:',
      err instanceof Error ? err.message : String(err)
    );
  }

  if (!isElectronReady()) {
    console.error(
      `[ensure-electron] Electron ${version} binary is still missing at ${path.join(distDir, relExec)}.\n` +
        `Check internet access to GitHub Releases or run: node scripts/ensure-electron.mjs`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[ensure-electron] Unexpected error:', err);
  process.exit(1);
});
