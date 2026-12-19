import { spawn, type ExecFileOptions } from 'node:child_process';
import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserWindowConstructorOptions, Clipboard } from 'electron';
import type { PlatformInfo, PlatformOS, UpdateInstallMode } from '../../src/types/api';

/**
 * Single Platform Abstraction Layer (PAL).
 *
 * ALL OS-specific details (paths, PATH delimiters, TeX discovery, clipboard file
 * formats, window chrome, case sensitivity, subprocess hiding on Windows) live here.
 * Core editor/LaTeX/SyncTeX/Graph/Project services stay 100% OS-agnostic.
 */

export function detectPlatformInfo(nodePlatform: NodeJS.Platform = process.platform): PlatformInfo {
  if (nodePlatform === 'darwin') {
    return {
      os: 'macos',
      isMac: true,
      isWindows: false,
      isLinux: false,
      modKey: '⌘',
      fileManagerName: 'Finder',
      hasInsetTitlebar: true,
    };
  }
  if (nodePlatform === 'win32') {
    return {
      os: 'windows',
      isMac: false,
      isWindows: true,
      isLinux: false,
      modKey: 'Ctrl+',
      fileManagerName: 'Проводник',
      hasInsetTitlebar: false,
    };
  }
  return {
    os: 'linux',
    isMac: false,
    isWindows: false,
    isLinux: true,
    modKey: 'Ctrl+',
    fileManagerName: 'Файловый менеджер',
    hasInsetTitlebar: false,
  };
}

export const currentPlatform: PlatformInfo = detectPlatformInfo();

export function getExtraTexPaths(platformOs: PlatformOS = currentPlatform.os): string[] {
  const home = os.homedir();

  if (platformOs === 'macos') {
    return [
      '/Library/TeX/texbin',
      '/usr/local/texlive/2026/bin/universal-darwin',
      '/usr/local/texlive/2025/bin/universal-darwin',
      '/usr/local/texlive/2024/bin/universal-darwin',
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
    ];
  }

  if (platformOs === 'windows') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    return [
      'C:\\texlive\\2026\\bin\\windows',
      'C:\\texlive\\2025\\bin\\windows',
      'C:\\texlive\\2024\\bin\\windows',
      'C:\\texlive\\2026\\bin\\win32',
      'C:\\texlive\\2025\\bin\\win32',
      path.join(localAppData, 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'),
      path.join(programFiles, 'MiKTeX', 'miktex', 'bin', 'x64'),
      path.join(programFiles, 'MiKTeX 2.9', 'miktex', 'bin', 'x64'),
      path.join(home, 'AppData', 'Roaming', 'TinyTeX', 'bin', 'windows'),
      'C:\\Strawberry\\perl\\bin',
    ];
  }

  // Linux
  return [
    '/usr/local/texlive/2026/bin/x86_64-linux',
    '/usr/local/texlive/2026/bin/aarch64-linux',
    '/usr/local/texlive/2025/bin/x86_64-linux',
    '/usr/local/texlive/2025/bin/aarch64-linux',
    '/usr/local/texlive/2024/bin/x86_64-linux',
    path.join(home, '.TinyTeX', 'bin', 'x86_64-linux'),
    path.join(home, '.TinyTeX', 'bin', 'aarch64-linux'),
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ];
}

function getPathEnvKey(env: NodeJS.ProcessEnv): string {
  if (currentPlatform.isWindows) {
    const existing = Object.keys(env).find((k) => k.toLowerCase() === 'path');
    return existing || 'Path';
  }
  return 'PATH';
}

export function getUserFontsDir(platformOs: PlatformOS = currentPlatform.os): string {
  const home = os.homedir();
  if (platformOs === 'macos') {
    return path.join(home, 'Library', 'Fonts', 'OverleafWithoutLimits');
  }
  if (platformOs === 'windows') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'OverleafWithoutLimits', 'Fonts');
  }
  const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(dataHome, 'fonts', 'overleaf-without-limits');
}

export function getEnhancedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const key = getPathEnvKey(env);
  const currentVal = env[key] || '';
  const parts = currentVal.split(path.delimiter).filter(Boolean);
  const normalizedExisting = new Set(
    parts.map((p) => (currentPlatform.isWindows ? p.toLowerCase() : p))
  );

  for (const extra of getExtraTexPaths()) {
    const cmp = currentPlatform.isWindows ? extra.toLowerCase() : extra;
    if (!normalizedExisting.has(cmp)) {
      parts.push(extra);
      normalizedExisting.add(cmp);
    }
  }

  env[key] = parts.join(path.delimiter);

  // Expose our zero-sudo user fonts folder to TeX Live / MiKTeX (LuaLaTeX & XeLaTeX)
  // Trailing path.delimiter preserves TeX's default system OSFONTDIR search list.
  const userFonts = `${getUserFontsDir()}//`;
  const existingOsFontDir = env.OSFONTDIR || '';
  if (!existingOsFontDir.includes(getUserFontsDir())) {
    env.OSFONTDIR = existingOsFontDir
      ? `${userFonts}${path.delimiter}${existingOsFontDir}`
      : `${userFonts}${path.delimiter}`;
  }

  return env;
}

/**
 * Refreshes OS / TeX font caches after auto-downloading new .ttf/.otf fonts.
 */
export async function refreshOsFontCache(fontsDir: string = getUserFontsDir()): Promise<void> {
  if (currentPlatform.isLinux) {
    const fcCache = await findExecutable('fc-cache');
    if (fcCache) {
      await execTool('fc-cache', ['-f', fontsDir], { timeout: 20_000 }).catch(() => {});
    }
  }
  const luaotfload = await findExecutable('luaotfload-tool');
  if (luaotfload) {
    await execTool('luaotfload-tool', ['--update'], { timeout: 30_000 }).catch(() => {});
  }
}

const EXECUTABLE_CACHE_TTL_MS = 60_000;
const executableCache = new Map<string, { value: string | null; expiresAt: number }>();

/**
 * Clears the cached executable lookup table (useful after installing TeX packages).
 */
export function clearExecutableCache(): void {
  executableCache.clear();
}

/**
 * Cross-platform executable lookup without spawning external `which`/`where`.
 * Positive hits are cached for 60s; negative lookups are NOT cached so newly
 * installed TeX tools are picked up immediately on the next compile.
 */
export async function findExecutable(cmd: string): Promise<string | null> {
  const now = Date.now();
  const cached = executableCache.get(cmd);
  if (cached && cached.value && cached.expiresAt > now) {
    return cached.value;
  }

  const env = getEnhancedEnv();
  const pathVal = env[getPathEnvKey(env)] || '';
  const dirs = pathVal.split(path.delimiter).filter(Boolean);

  const exts = currentPlatform.isWindows
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
        .split(';')
        .map((e) => e.toLowerCase())
    : [''];

  const hasExt = currentPlatform.isWindows && path.extname(cmd) !== '';
  const candidates = hasExt ? [cmd] : exts.map((ext) => `${cmd}${ext}`);

  for (const dir of dirs) {
    for (const fileName of candidates) {
      const full = path.join(dir, fileName);
      try {
        await fs.access(full, currentPlatform.isWindows ? fsConstants.F_OK : fsConstants.X_OK);
        const st = await fs.stat(full);
        if (st.isFile()) {
          executableCache.set(cmd, { value: full, expiresAt: now + EXECUTABLE_CACHE_TTL_MS });
          return full;
        }
      } catch {
        // continue
      }
    }
  }
  executableCache.delete(cmd);
  return null;
}

/**
 * Terminates a spawned process and its entire child tree (e.g. latexmk -> pdflatex)
 * so orphaned TeX processes can never hold stdio pipes open or freeze the UI.
 */
function killProcessTree(pid: number | undefined, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (!pid) return;
  if (currentPlatform.isWindows) {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.unref();
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already exited
      }
    }
    return;
  }
  try {
    // Negative PID kills the entire detached POSIX process group
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // already exited
    }
  }
}

/**
 * Runs a CLI tool cleanly across macOS, Windows (hiding console windows and
 * supporting .bat/.cmd wrappers like tlmgr.bat), and Linux.
 * Uses process-group isolation and tree termination on timeout so hung child
 * processes (e.g. latexmk -> pdflatex) can never deadlock the compile promise.
 */
export async function execTool(
  cmd: string,
  args: string[],
  options: Omit<ExecFileOptions, 'encoding'> = {}
): Promise<{ stdout: string; stderr: string }> {
  const env = options.env ?? getEnhancedEnv();
  const resolved = (await findExecutable(cmd)) || cmd;
  const isWinScript =
    currentPlatform.isWindows && /\.(bat|cmd)$/i.test(resolved);
  const commandToRun =
    isWinScript && /\s/.test(resolved) && !resolved.startsWith('"')
      ? `"${resolved}"`
      : resolved;

  const timeoutMs = typeof options.timeout === 'number' && options.timeout > 0 ? options.timeout : 0;
  const maxBuffer =
    typeof options.maxBuffer === 'number' && options.maxBuffer > 0
      ? options.maxBuffer
      : 10 * 1024 * 1024;

  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(commandToRun, args, {
      cwd: options.cwd,
      env,
      windowsHide: true,
      shell: isWinScript,
      detached: !currentPlatform.isWindows,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    let timedOut = false;
    let bufferExceeded = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    let hardKillTimer: NodeJS.Timeout | null = null;

    const clearTimers = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (hardKillTimer) {
        clearTimeout(hardKillTimer);
        hardKillTimer = null;
      }
    };

    const collectOutput = () => ({
      stdout: Buffer.concat(stdoutChunks).toString('utf8'),
      stderr: Buffer.concat(stderrChunks).toString('utf8'),
    });

    const failNow = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimers();
      killProcessTree(child.pid, 'SIGTERM');
      hardKillTimer = setTimeout(() => {
        killProcessTree(child.pid, 'SIGKILL');
      }, 1500);
      hardKillTimer.unref();
      child.stdout?.destroy();
      child.stderr?.destroy();
      const { stdout, stderr } = collectOutput();
      const err = new Error(message) as Error & { stdout?: string; stderr?: string };
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    };

    const appendChunk = (target: Buffer[], chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBuffer) {
        bufferExceeded = true;
        failNow(`Команда ${cmd} превысила лимит вывода (${Math.round(maxBuffer / 1048576)} МБ).`);
        return;
      }
      target.push(chunk);
    };

    child.stdout?.on('data', (chunk: Buffer) => appendChunk(stdoutChunks, chunk));
    child.stderr?.on('data', (chunk: Buffer) => appendChunk(stderrChunks, chunk));

    if (timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        failNow(
          `Превышено время ожидания компиляции (${Math.round(timeoutMs / 1000)} с) для ${cmd}.`
        );
      }, timeoutMs);
    }

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      const { stdout, stderr } = collectOutput();
      const wrapped = err as Error & { stdout?: string; stderr?: string };
      wrapped.stdout = stdout;
      wrapped.stderr = stderr;
      reject(wrapped);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimers();
      const { stdout, stderr } = collectOutput();
      if (code === 0 && !timedOut && !bufferExceeded) {
        resolve({ stdout, stderr });
      } else {
        const err = new Error(
          signal
            ? `Процесс ${cmd} завершён сигналом ${signal}`
            : `Команда ${cmd} завершилась с кодом ${code}`
        ) as Error & { stdout?: string; stderr?: string; code?: number | null };
        err.stdout = stdout;
        err.stderr = stderr;
        err.code = code;
        reject(err);
      }
    });
  });
}

/**
 * Window chrome options tailored per OS.
 */
export function getWindowChromeOptions(): Partial<BrowserWindowConstructorOptions> {
  if (currentPlatform.isMac) {
    return {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
    };
  }
  // Windows & Linux use clean native window chrome
  return {
    autoHideMenuBar: true,
  };
}

export function shouldQuitOnAllWindowsClosed(): boolean {
  return !currentPlatform.isMac;
}

/**
 * Case-aware path equality & containment check (handles Windows drive case-insensitivity).
 */
export function normalizeForCompare(p: string): string {
  const resolved = path.resolve(p);
  return currentPlatform.isWindows ? resolved.toLowerCase() : resolved;
}

export function arePathsEqual(a: string, b: string): boolean {
  return normalizeForCompare(a) === normalizeForCompare(b);
}

export function isPathInside(parentDir: string, candidatePath: string): boolean {
  const parent = normalizeForCompare(parentDir);
  const child = normalizeForCompare(candidatePath);
  if (child === parent) return true;
  const sep = parent.endsWith(path.sep) ? '' : path.sep;
  return child.startsWith(parent + sep);
}

/**
 * Writes a private config file with strict 0600 permissions on POSIX (macOS/Linux)
 * and standard user-owned ACLs on Windows.
 */
export async function writePrivateFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  if (currentPlatform.isWindows) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, content, 'utf8');
  } else {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(filePath, content, { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(filePath, 0o600).catch(() => {});
  }
}

/**
 * Cross-platform extraction of file paths copied in the OS file manager
 * (Finder on macOS, Explorer on Windows, Nautilus/Dolphin/Thunar on Linux).
 */
export function readClipboardFilePaths(clipboard: Clipboard): string[] {
  const paths: string[] = [];

  if (currentPlatform.isMac) {
    try {
      const plistBuf = clipboard.readBuffer('NSFilenamesPboardType');
      if (plistBuf && plistBuf.length > 0) {
        const plistStr = plistBuf.toString('utf8');
        for (const m of plistStr.matchAll(/<string>([^<]+)<\/string>/g)) {
          const decoded = m[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'");
          if (decoded.startsWith('/')) paths.push(decoded);
        }
      }
    } catch {
      // ignore
    }

    if (paths.length === 0) {
      try {
        const rawUrl = clipboard.read('public.file-url').trim();
        if (rawUrl.startsWith('file://')) {
          paths.push(fileURLToPath(rawUrl));
        }
      } catch {
        // ignore
      }
    }
    return paths;
  }

  if (currentPlatform.isWindows) {
    try {
      const rawBuf = clipboard.readBuffer('FileNameW');
      if (rawBuf && rawBuf.length > 0) {
        const decoded = rawBuf.toString('utf16le').replace(/\0+$/, '').trim();
        if (decoded) paths.push(decoded);
      }
    } catch {
      // ignore
    }
    return paths;
  }

  // Linux: text/uri-list or x-special/gnome-copied-files
  for (const format of ['text/uri-list', 'x-special/gnome-copied-files']) {
    try {
      const raw = clipboard.read(format);
      if (!raw) continue;
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith('file://')) {
          try {
            paths.push(fileURLToPath(trimmed));
          } catch {
            // ignore malformed URI
          }
        }
      }
      if (paths.length > 0) break;
    } catch {
      // ignore
    }
  }

  return paths;
}

export interface ReleaseAssetCandidate {
  name: string;
  browser_download_url: string;
  size: number;
}

export function getAppImagePath(): string | null {
  return currentPlatform.isLinux && process.env.APPIMAGE ? process.env.APPIMAGE : null;
}

/**
 * Picks the best matching GitHub Release installer asset for the current OS & CPU arch.
 */
export function selectReleaseAssetForPlatform(
  assets: ReleaseAssetCandidate[],
  platformOs: PlatformOS = currentPlatform.os,
  arch: string = process.arch,
  runningAppImage: boolean = Boolean(getAppImagePath())
): ReleaseAssetCandidate | null {
  if (!assets || assets.length === 0) return null;
  const lower = assets.map((a) => ({ asset: a, lc: a.name.toLowerCase() }));

  const archHints =
    arch === 'arm64'
      ? ['arm64', 'aarch64']
      : ['x64', 'amd64', 'x86_64'];

  const pickBest = (
    list: Array<{ asset: ReleaseAssetCandidate; lc: string }>,
    pred: (lc: string) => boolean
  ): ReleaseAssetCandidate | null => {
    const matches = list.filter((item) => pred(item.lc));
    if (matches.length === 0) return null;
    const archMatch = matches.find((m) => archHints.some((h) => m.lc.includes(h)));
    return (archMatch ?? matches[0]).asset;
  };

  if (platformOs === 'macos') {
    return (
      pickBest(lower, (lc) => lc.endsWith('.dmg')) ??
      pickBest(lower, (lc) => lc.endsWith('.zip') && (lc.includes('mac') || lc.includes('darwin') || lc.includes('arm64') || lc.includes('x64')))
    );
  }

  if (platformOs === 'windows') {
    return (
      pickBest(lower, (lc) => lc.endsWith('.exe') && !lc.includes('portable')) ??
      pickBest(lower, (lc) => lc.endsWith('.exe'))
    );
  }

  // Linux
  if (runningAppImage) {
    return (
      pickBest(lower, (lc) => lc.endsWith('.appimage')) ??
      pickBest(lower, (lc) => lc.endsWith('.deb'))
    );
  }
  return (
    pickBest(lower, (lc) => lc.endsWith('.deb')) ??
    pickBest(lower, (lc) => lc.endsWith('.appimage'))
  );
}

export function getUpdateInstallMode(
  isGitSource: boolean,
  assetName?: string,
  platformOs: PlatformOS = currentPlatform.os,
  runningAppImage: boolean = Boolean(getAppImagePath())
): UpdateInstallMode {
  if (isGitSource) return 'git-source';
  if (!assetName) return 'manual-release';
  const lc = assetName.toLowerCase();
  if (platformOs === 'windows' && lc.endsWith('.exe')) return 'auto-installer';
  if (platformOs === 'linux' && lc.endsWith('.appimage') && runningAppImage) {
    return 'auto-installer';
  }
  if (platformOs === 'macos' && (lc.endsWith('.dmg') || lc.endsWith('.zip'))) {
    return 'dmg-download';
  }
  if (platformOs === 'linux' && (lc.endsWith('.deb') || lc.endsWith('.appimage'))) {
    return 'dmg-download';
  }
  return 'manual-release';
}

export function getNpmCommandName(): string {
  return currentPlatform.isWindows ? 'npm.cmd' : 'npm';
}

/**
 * Executes a downloaded installer or replaces the running AppImage according to OS conventions.
 */
export async function executeDownloadedUpdate(
  downloadedPath: string,
  openWithOsShell: (filePath: string) => Promise<string>
): Promise<{ success: boolean; willRelaunch: boolean; message: string }> {
  const lc = downloadedPath.toLowerCase();

  if (currentPlatform.isWindows && lc.endsWith('.exe')) {
    const child = spawn(downloadedPath, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return {
      success: true,
      willRelaunch: true,
      message: 'Установщик новой версии запущен. Приложение закроется для завершения обновления.',
    };
  }

  const appImageTarget = getAppImagePath();
  if (currentPlatform.isLinux && appImageTarget && lc.endsWith('.appimage')) {
    await fs.chmod(downloadedPath, 0o755);
    await fs.copyFile(downloadedPath, appImageTarget);
    await fs.chmod(appImageTarget, 0o755);
    return {
      success: true,
      willRelaunch: true,
      message: 'AppImage обновлён! Перезапускаем приложение...',
    };
  }

  // macOS .dmg/.zip or Linux .deb -> open directly in Finder / Software Installer
  const errMsg = await openWithOsShell(downloadedPath);
  if (errMsg) {
    return {
      success: false,
      willRelaunch: false,
      message: `Файл скачан (${downloadedPath}), но не удалось открыть его автоматически: ${errMsg}`,
    };
  }

  return {
    success: true,
    willRelaunch: false,
    message: currentPlatform.isMac
      ? 'Образ .dmg скачан и открыт — перетащите приложение в папку «Программы».'
      : `Установщик скачан и открыт: ${path.basename(downloadedPath)}`,
  };
}
