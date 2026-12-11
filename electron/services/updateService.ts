import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  execTool,
  executeDownloadedUpdate,
  getNpmCommandName,
  getUpdateInstallMode,
  selectReleaseAssetForPlatform,
  type ReleaseAssetCandidate,
} from '../platform';
import type {
  ApplyUpdateResult,
  AppUpdateInfo,
  AppUpdateProgress,
} from '../../src/types/api';

export const GITHUB_REPO_OWNER = 'DoFl1n';
export const GITHUB_REPO_NAME = 'Overleaf_without_limits';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

const ALLOWED_UPDATE_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

/**
 * Validates that an update download URL uses HTTPS and points only to official GitHub release hosts.
 */
export function isAllowedUpdateDownloadUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_UPDATE_HOSTS.has(host) || host.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

/**
 * Compares two semantic version strings (e.g. "v1.2.10" vs "1.2.3").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const parse = (raw: string) => {
    const clean = raw.trim().replace(/^v/i, '');
    const [core, prerelease] = clean.split('-', 2);
    const nums = core.split('.').map((part) => {
      const n = parseInt(part.replace(/[^0-9].*$/, ''), 10);
      return Number.isFinite(n) ? n : 0;
    });
    while (nums.length < 3) nums.push(0);
    return { nums, prerelease: prerelease ?? '' };
  };

  const pa = parse(a);
  const pb = parse(b);

  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const da = pa.nums[i] ?? 0;
    const db = pb.nums[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }

  // Stable release > pre-release (e.g. 1.0.0 > 1.0.0-beta.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease !== pb.prerelease) {
    return pa.prerelease > pb.prerelease ? 1 : -1;
  }
  return 0;
}

async function isGitSourceCheckout(projectRoot: string, isPackaged: boolean): Promise<boolean> {
  if (isPackaged) return false;
  try {
    await fs.access(path.join(projectRoot, '.git'));
    return true;
  } catch {
    return false;
  }
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: ReleaseAssetCandidate[];
}

export async function checkForAppUpdates(
  currentVersion: string,
  projectRoot: string,
  isPackaged: boolean
): Promise<AppUpdateInfo> {
  const checkedAt = new Date().toISOString();
  const gitSource = await isGitSourceCheckout(projectRoot, isPackaged);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(GITHUB_RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Overleaf-Without-Limits/${currentVersion}`,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseName: '',
        releaseNotes: '',
        releaseUrl: GITHUB_RELEASES_PAGE_URL,
        installMode: getUpdateInstallMode(gitSource),
        checkedAt,
        error:
          response.status === 404
            ? 'На GitHub пока нет опубликованных релизов.'
            : `GitHub API вернул статус ${response.status}`,
      };
    }

    const data = (await response.json()) as GitHubReleasePayload;
    const latestTag = (data.tag_name || currentVersion).trim();
    const latestVersion = latestTag.replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

    const bestAsset = selectReleaseAssetForPlatform(data.assets ?? []);
    const installMode = getUpdateInstallMode(gitSource, bestAsset?.name);

    return {
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseName: data.name || `Overleaf Without Limits v${latestVersion}`,
      releaseNotes: (data.body || '').trim(),
      releaseUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
      publishedAt: data.published_at,
      assetName: bestAsset?.name,
      assetDownloadUrl: bestAsset?.browser_download_url,
      assetSizeBytes: bestAsset?.size,
      installMode,
      checkedAt,
    };
  } catch (err: unknown) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseName: '',
      releaseNotes: '',
      releaseUrl: GITHUB_RELEASES_PAGE_URL,
      installMode: getUpdateInstallMode(gitSource),
      checkedAt,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Превышено время ожидания ответа GitHub.'
          : err instanceof Error
            ? err.message
            : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function downloadAssetWithProgress(
  url: string,
  destPath: string,
  expectedSize: number | undefined,
  onProgress: (p: AppUpdateProgress) => void
): Promise<void> {
  if (!isAllowedUpdateDownloadUrl(url)) {
    throw new Error('Недопустимый URL обновления: разрешены только официальные релизы GitHub HTTPS.');
  }
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Overleaf-Without-Limits-Updater' },
    redirect: 'follow',
  });
  if (!response.ok || !response.body) {
    throw new Error(`Не удалось скачать файл обновления (HTTP ${response.status})`);
  }

  const totalBytes =
    Number(response.headers.get('content-length') || 0) || expectedSize || 0;
  let downloaded = 0;
  let lastPercent = -1;

  await fs.mkdir(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;

  const nodeReadable = Readable.fromWeb(
    response.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
  );

  nodeReadable.on('data', (chunk: Buffer) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(100, Math.round((downloaded / totalBytes) * 100));
      if (pct !== lastPercent) {
        lastPercent = pct;
        onProgress({
          stage: 'downloading',
          percent: pct,
          message: `Загрузка обновления: ${pct}% (${(downloaded / 1048576).toFixed(1)} / ${(totalBytes / 1048576).toFixed(1)} МБ)`,
        });
      }
    } else {
      onProgress({
        stage: 'downloading',
        message: `Загрузка обновления: ${(downloaded / 1048576).toFixed(1)} МБ...`,
      });
    }
  });

  try {
    await pipeline(nodeReadable, createWriteStream(partPath));
    await fs.rename(partPath, destPath);
  } catch (err) {
    await fs.rm(partPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function applyGitSourceUpdate(
  projectRoot: string,
  onProgress: (p: AppUpdateProgress) => void
): Promise<ApplyUpdateResult> {
  onProgress({ stage: 'downloading', percent: 15, message: 'Проверяю локальные изменения git...' });
  const statusRes = await execTool('git', ['status', '--porcelain'], {
    cwd: projectRoot,
    timeout: 15_000,
  });
  if (statusRes.stdout.trim().length > 0) {
    return {
      success: false,
      message:
        'В локальной папке есть незакоммиченные изменения. Сохраните их перед автообновлением через git.',
    };
  }

  onProgress({ stage: 'downloading', percent: 35, message: 'Скачиваю обновление с GitHub (git pull)...' });
  await execTool('git', ['fetch', 'origin', 'main'], { cwd: projectRoot, timeout: 60_000 });
  await execTool('git', ['pull', '--ff-only', 'origin', 'main'], {
    cwd: projectRoot,
    timeout: 60_000,
  });

  const npmCmd = getNpmCommandName();
  onProgress({ stage: 'installing', percent: 60, message: 'Обновляю зависимости (npm install)...' });
  await execTool(npmCmd, ['install'], { cwd: projectRoot, timeout: 180_000 });

  onProgress({ stage: 'installing', percent: 75, message: 'Проверяю бинарник Electron...' });
  await execTool('node', ['scripts/ensure-electron.mjs'], { cwd: projectRoot, timeout: 180_000 });

  onProgress({ stage: 'installing', percent: 90, message: 'Пересобираю приложение (npm run build)...' });
  await execTool(npmCmd, ['run', 'build'], { cwd: projectRoot, timeout: 120_000 });

  onProgress({ stage: 'done', percent: 100, message: 'Обновление готово! Перезапускаем...' });
  return {
    success: true,
    willRelaunch: true,
    message: 'Обновление установлено из GitHub! Приложение сейчас перезапустится.',
  };
}

export async function applyAppUpdate(
  info: AppUpdateInfo,
  opts: {
    projectRoot: string;
    isPackaged: boolean;
    downloadsDir: string;
    tempDir: string;
    openExternalUrl: (url: string) => Promise<void>;
    openWithOsShell: (filePath: string) => Promise<string>;
    onProgress: (p: AppUpdateProgress) => void;
  }
): Promise<ApplyUpdateResult> {
  try {
    if (info.installMode === 'git-source') {
      const gitOk = await isGitSourceCheckout(opts.projectRoot, opts.isPackaged);
      if (gitOk) {
        return await applyGitSourceUpdate(opts.projectRoot, opts.onProgress);
      }
    }

    if (!info.assetDownloadUrl || !info.assetName || info.installMode === 'manual-release') {
      await opts.openExternalUrl(info.releaseUrl || GITHUB_RELEASES_PAGE_URL);
      opts.onProgress({ stage: 'done', message: 'Страница релиза открыта в браузере.' });
      return {
        success: true,
        willRelaunch: false,
        message: 'Открыта страница нового релиза на GitHub.',
      };
    }

    // Download DMG/deb to Downloads so user can see it; download auto-installers to Temp
    const targetBaseDir =
      info.installMode === 'dmg-download' ? opts.downloadsDir : opts.tempDir;
    const safeName = path.basename(info.assetName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const destPath = path.join(targetBaseDir, safeName);

    opts.onProgress({
      stage: 'downloading',
      percent: 0,
      message: `Скачиваю ${info.assetName}...`,
    });
    await downloadAssetWithProgress(
      info.assetDownloadUrl,
      destPath,
      info.assetSizeBytes,
      opts.onProgress
    );

    opts.onProgress({
      stage: 'installing',
      percent: 100,
      message: 'Запускаю установку обновления...',
    });
    const execRes = await executeDownloadedUpdate(destPath, opts.openWithOsShell);
    opts.onProgress({
      stage: execRes.success ? 'done' : 'error',
      percent: 100,
      message: execRes.message,
    });

    return {
      success: execRes.success,
      willRelaunch: execRes.willRelaunch,
      message: execRes.message,
      downloadedPath: destPath,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    opts.onProgress({ stage: 'error', message: msg });
    return {
      success: false,
      message: `Ошибка обновления: ${msg}`,
    };
  }
}
