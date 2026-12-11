import fs from 'node:fs/promises';
import path from 'node:path';
import { getUserFontsDir, refreshOsFontCache } from '../platform';

export interface AutoFontInstallResult {
  installed: boolean;
  fontName: string;
  files: string[];
  message: string;
}

// Track attempted downloads during the current session so nonexistent fonts aren't re-fetched on every compile
const attemptedFonts = new Map<string, AutoFontInstallResult>();

const PROPRIETARY_FONT_HINTS: Record<string, string> = {
  'times new roman': 'Times New Roman — проприетарный шрифт Windows/macOS. На Linux используйте "Liberation Serif" или "Tinos" (метрически идентичны Times New Roman) либо установите пакет ttf-liberation.',
  arial: 'Arial — проприетарный шрифт Windows/macOS. На Linux используйте "Liberation Sans" или "Arimo" (метрически идентичны Arial).',
  'courier new': 'Courier New — проприетарный шрифт Windows/macOS. На Linux используйте "Liberation Mono" или "Cousine".',
  calibri: 'Calibri — проприетарный шрифт Microsoft. Используйте открытый аналог "Carlito" (есть на Google Fonts).',
  cambria: 'Cambria — проприетарный шрифт Microsoft. Используйте открытый аналог "Caladea" (есть на Google Fonts).',
  georgia: 'Georgia — проприетарный шрифт Microsoft. Используйте открытый аналог "Gelasio" или "PT Serif".',
};

function sanitizeFontName(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\.(ttf|otf|ttc|woff2?)$/i, '')
    .replace(/\s+/g, ' ');
}

function slugifyFont(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'font';
}

function isValidFontBuffer(buf: Buffer): boolean {
  if (buf.length < 256) return false;
  // TrueType (0x00010000 or 'true'), OpenType CFF ('OTTO'), TTC ('ttcf')
  const tag = buf.toString('ascii', 0, 4);
  if (tag === 'OTTO' || tag === 'true' || tag === 'ttcf') return true;
  if (buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00) return true;
  return false;
}

async function fetchGoogleFontsCss(family: string): Promise<string | null> {
  const encoded = encodeURIComponent(family).replace(/%20/g, '+');
  // Classic non-woff2 User-Agent tells Google Fonts CSS2 API to serve direct .ttf URLs!
  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; OverleafWithoutLimits/1.0)',
    Accept: 'text/css,*/*;q=0.1',
  };

  const urls = [
    `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,700;1,400;1,700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
  ];

  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      if (res.ok) {
        const css = await res.text();
        if (/url\(https:\/\/fonts\.gstatic\.com\/[^)]+\.(?:ttf|otf)\)/i.test(css)) {
          return css;
        }
      }
    } catch {
      // network unavailable or timed out -> try next variant or give up
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

interface ParsedFontFace {
  url: string;
  weight: string;
  style: string;
}

function parseFontFaceUrls(css: string): ParsedFontFace[] {
  const results: ParsedFontFace[] = [];
  const seenUrls = new Set<string>();
  const blocks = css.split('@font-face');

  for (const block of blocks) {
    const urlMatch = block.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+\.(?:ttf|otf))\)/i);
    if (!urlMatch) continue;
    const url = urlMatch[1];
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const weightMatch = block.match(/font-weight:\s*(\d+)/i);
    const styleMatch = block.match(/font-style:\s*(normal|italic)/i);
    results.push({
      url,
      weight: weightMatch ? weightMatch[1] : '400',
      style: styleMatch ? styleMatch[1].toLowerCase() : 'normal',
    });
    if (results.length >= 8) break;
  }

  return results;
}

export function getProprietaryFontHint(fontName: string): string | null {
  const key = sanitizeFontName(fontName).toLowerCase();
  return PROPRIETARY_FONT_HINTS[key] ?? null;
}

/**
 * Automatically downloads an unknown OpenType/TrueType font family from Google Fonts
 * into the zero-sudo user fonts directory and refreshes OS/LuaTeX font caches.
 */
export async function installFontFromGoogleFonts(
  rawFontName: string,
  opts?: { force?: boolean }
): Promise<AutoFontInstallResult> {
  const fontName = sanitizeFontName(rawFontName);
  if (!fontName || fontName.length < 2 || fontName.length > 80) {
    return {
      installed: false,
      fontName,
      files: [],
      message: 'Некорректное имя шрифта.',
    };
  }

  const cacheKey = fontName.toLowerCase();
  if (!opts?.force && attemptedFonts.has(cacheKey)) {
    return attemptedFonts.get(cacheKey)!;
  }

  const css = await fetchGoogleFontsCss(fontName);
  if (!css) {
    const hint = getProprietaryFontHint(fontName);
    const result: AutoFontInstallResult = {
      installed: false,
      fontName,
      files: [],
      message:
        hint ||
        `Шрифт «${fontName}» не найден в Google Fonts. Если это локальный шрифт (.ttf/.otf), перетащите файл в папку fonts/ проекта.`,
    };
    attemptedFonts.set(cacheKey, result);
    return result;
  }

  const faces = parseFontFaceUrls(css);
  if (faces.length === 0) {
    const result: AutoFontInstallResult = {
      installed: false,
      fontName,
      files: [],
      message: `Не удалось получить файлы .ttf/.otf для шрифта «${fontName}».`,
    };
    attemptedFonts.set(cacheKey, result);
    return result;
  }

  const targetDir = path.join(getUserFontsDir(), slugifyFont(fontName));
  await fs.mkdir(targetDir, { recursive: true });

  const downloadedFiles: string[] = [];
  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    const ext = face.url.toLowerCase().endsWith('.otf') ? '.otf' : '.ttf';
    const variantSuffix = `${face.weight}${face.style === 'italic' ? 'i' : ''}`;
    const fileName = `${slugifyFont(fontName)}-${variantSuffix}-${i + 1}${ext}`;
    const destPath = path.join(targetDir, fileName);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(face.url, { signal: controller.signal });
      if (!res.ok) continue;
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (!isValidFontBuffer(buf)) continue;
      await fs.writeFile(destPath, buf);
      downloadedFiles.push(destPath);
    } catch {
      // skip failed variant
    } finally {
      clearTimeout(timer);
    }
  }

  if (downloadedFiles.length === 0) {
    const result: AutoFontInstallResult = {
      installed: false,
      fontName,
      files: [],
      message: `Не удалось скачать файлы шрифта «${fontName}».`,
    };
    attemptedFonts.set(cacheKey, result);
    return result;
  }

  await refreshOsFontCache(getUserFontsDir());

  const result: AutoFontInstallResult = {
    installed: true,
    fontName,
    files: downloadedFiles,
    message: `Шрифт «${fontName}» загружен из Google Fonts (${downloadedFiles.length} начерт.) в ${targetDir}.`,
  };
  attemptedFonts.set(cacheKey, result);
  return result;
}
