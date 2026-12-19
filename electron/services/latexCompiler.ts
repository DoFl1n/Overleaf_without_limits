import fs from 'node:fs/promises';
import path from 'node:path';
import { execTool, findExecutable, getEnhancedEnv, normalizeForCompare } from '../platform';
import { getCompiledPaths } from './synctexService';
import { BUILD_DIR_NAME } from './projectService';
import { getProprietaryFontHint, installFontFromGoogleFonts } from './fontInstaller';
import type {
  CompileRequest,
  CompileResult,
  InstallPackageResult,
  LogEntry,
  TexEngine,
} from '../../src/types/api';

const MAX_IPC_RAW_LOG_CHARS = 120_000;

interface PendingCompileSlot {
  latestReq: CompileRequest;
  waiters: Array<{
    resolve: (res: CompileResult) => void;
    reject: (err: unknown) => void;
  }>;
}

interface ProjectCompileChannel {
  running: boolean;
  pending: PendingCompileSlot | null;
}

const projectCompileChannels = new Map<string, ProjectCompileChannel>();

function trimLogForIpc(rawLog: string): string {
  if (rawLog.length <= MAX_IPC_RAW_LOG_CHARS) return rawLog;
  return `... [лог сокращён, показаны последние ${Math.round(MAX_IPC_RAW_LOG_CHARS / 1000)} КБ] ...\n` +
    rawLog.slice(-MAX_IPC_RAW_LOG_CHARS);
}

function getLatexmkEngineFlags(engine: TexEngine): string[] {
  switch (engine) {
    case 'xelatex':
      return ['-xelatex'];
    case 'lualatex':
      return ['-lualatex'];
    case 'pdflatex':
    default:
      return ['-pdf'];
  }
}

/**
 * Rejoins TeX's hard 79-column line wraps so long paths/error messages
 * (e.g. `fontspec.sty:101: Fatal Package fontspec Error: ...`) aren't cut off mid-word.
 */
function unwrapTexLogLines(rawLog: string): string[] {
  const rawLines = rawLog.split(/\r?\n/);
  const joined: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    let current = rawLines[i];
    // TeX wraps lines strictly at 79 chars (sometimes 78/80 depending on CR/build)
    while (
      current.length >= 78 &&
      current.length <= 80 &&
      i + 1 < rawLines.length &&
      rawLines[i + 1].length > 0 &&
      !rawLines[i + 1].startsWith('! ') &&
      !rawLines[i + 1].startsWith('l.') &&
      !/^--- /.test(rawLines[i + 1])
    ) {
      i++;
      current += rawLines[i];
    }
    joined.push(current);
  }
  return joined;
}

export function parseLatexLog(rawLog: string): {
  logs: LogEntry[];
  missingPackages: string[];
  missingFonts: string[];
  requiresUnicodeEngine: boolean;
  babelCdashConflict: boolean;
} {
  const logs: LogEntry[] = [];
  const missingSet = new Set<string>();
  const missingFontsSet = new Set<string>();
  const seenKeys = new Set<string>();
  let missingCyrillicGlyphs = 0;
  let requiresUnicodeEngine = false;
  let babelCdashConflict = false;

  const lines = unwrapTexLogLines(rawLog);

  const pushEntry = (entry: LogEntry) => {
    const key = `${entry.severity}|${entry.file ?? ''}|${entry.line ?? ''}|${entry.message}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    logs.push(entry);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect pdfLaTeX used on a fontspec / unicode-math / luacode document
    if (
      /fontspec package requires either XeTeX or LuaTeX|requires XeTeX or LuaTeX|luacode.*requires LuaTeX|unicode-math.*requires XeTeX or LuaTeX/i.test(
        line
      )
    ) {
      requiresUnicodeEngine = true;
    }

    // Detect Russian babel `"-` shorthand conflict with microtype in pdfLaTeX
    if (/Wrong usage of cdash|Invalid UTF-8 byte sequence.*"-/i.test(line)) {
      babelCdashConflict = true;
    }

    // Missing .sty / .cls package detection
    const missingFileMatch = line.match(/LaTeX Error:\s*File [`']([^'`]+)['`] not found/i);
    if (missingFileMatch) {
      const missingFile = missingFileMatch[1].trim();
      const pkgName = missingFile.replace(/\.(sty|cls|def|fd)$/i, '');
      missingSet.add(pkgName);
    }

    // Missing OpenType/TrueType font detection (fontspec / luaotfload / XeTeX)
    const fontspecMissing =
      line.match(/Package fontspec Error:\s*The font ["'`]([^"'`]+)["'`]\s*cannot be found/i) ||
      line.match(/Font ["']([^"']+)["'] not found/i) ||
      line.match(/Cannot find font ["'`]([^"'`]+)["'`]/i) ||
      line.match(/Font .*?=name:([^:;[\]]+).* not loadable/i);
    if (fontspecMissing) {
      const fontName = fontspecMissing[1].trim();
      if (fontName && !fontName.startsWith('\\')) {
        missingFontsSet.add(fontName);
        missingSet.add(fontName);
      }
    } else {
      // Classic TeX TFM font detection
      const fontMatch = line.match(/Font .*?=([^\s:;[\]]+) at .* not loadable/i);
      if (fontMatch) {
        const name = fontMatch[1].trim().replace(/^\[|\]$/g, '');
        if (name && !name.startsWith('\\')) {
          missingSet.add(name);
        }
      }
    }

    // Missing Cyrillic glyphs (common when compiling a pdfLaTeX T2A doc with LuaLaTeX/XeLaTeX)
    if (/Missing character:\s*There is no .*\(U\+04[0-9A-F]{2}\)/i.test(line)) {
      missingCyrillicGlyphs++;
    }

    // 1. Cross-platform file-line-error style (Unix ./main.tex:42: or Windows C:/.../main.tex:42:)
    const fleMatch = line.match(/^((?:[a-zA-Z]:)?[^\r\n:]+\.(?:tex|sty|cls|bib)):(\d+):\s*(.+)$/);
    if (fleMatch) {
      const file = fleMatch[1].replace(/\\/g, '/').replace(/^\.\//, '');
      const lineNum = parseInt(fleMatch[2], 10);
      let message = fleMatch[3].trim();
      // Pull next continuation line if message looks like a multi-line LaTeX/fontspec error
      const nextLine = lines[i + 1]?.trim();
      if (
        nextLine &&
        (nextLine.startsWith('(') ||
          /The font |requires either XeTeX|cannot be found/i.test(nextLine))
      ) {
        message = `${message} ${nextLine.replace(/^\([^)]+\)\s*/, '')}`.trim();
      }
      pushEntry({
        severity: 'error',
        file,
        line: lineNum,
        message,
        raw: nextLine ? `${line}\n${nextLine}` : line,
      });
      continue;
    }

    // 2. Classic TeX error: ! LaTeX Error: ...
    if (line.startsWith('! ')) {
      let message = line.slice(2).trim();
      let lineNum: number | undefined;
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const sub = lines[j].trim();
        if (/The font |requires either XeTeX|cannot be found/i.test(sub) && !message.includes(sub)) {
          message = `${message} ${sub.replace(/^\([^)]+\)\s*/, '')}`.trim();
        }
        const lMatch = lines[j].match(/^l\.(\d+)\b/);
        if (lMatch) {
          lineNum = parseInt(lMatch[1], 10);
          break;
        }
      }
      pushEntry({
        severity: 'error',
        line: lineNum,
        message,
        raw: lines.slice(i, Math.min(i + 4, lines.length)).join('\n'),
      });
      continue;
    }

    // 3. LaTeX / Package warnings
    const warnMatch = line.match(/^(LaTeX|Package\s+[^\s]+|Class\s+[^\s]+)\s+Warning:\s*(.+)$/);
    if (warnMatch) {
      let msg = `${warnMatch[1]}: ${warnMatch[2].trim()}`;
      const lineRef = line.match(/on input line (\d+)/);
      let lineNum = lineRef ? parseInt(lineRef[1], 10) : undefined;
      if (!lineNum && lines[i + 1]) {
        const nextRef = lines[i + 1].match(/on input line (\d+)/);
        if (nextRef) {
          lineNum = parseInt(nextRef[1], 10);
          msg += ' ' + lines[i + 1].trim();
        }
      }
      pushEntry({
        severity: 'warning',
        line: lineNum,
        message: msg,
        raw: line,
      });
      continue;
    }

    // 4. Overfull / Underfull hbox warnings
    const boxMatch = line.match(/^(Overfull|Underfull)\s+\\hbox.*at lines (\d+)--(\d+)/);
    if (boxMatch) {
      pushEntry({
        severity: 'warning',
        line: parseInt(boxMatch[2], 10),
        message: line.trim(),
        raw: line,
      });
    }
  }

  if (missingCyrillicGlyphs > 0) {
    pushEntry({
      severity: 'warning',
      message: `В текущем шрифте отсутствуют кириллические символы (${missingCyrillicGlyphs} шт.): движок LuaLaTeX/XeLaTeX не использует T2A/paratype. Переключите движок на pdfLaTeX или задайте кириллический шрифт через fontspec.`,
      raw: `Missing character: ${missingCyrillicGlyphs} Cyrillic glyphs missing in selected font.`,
    });
  }

  if (babelCdashConflict) {
    pushEntry({
      severity: 'warning',
      message:
        'Сокращение babel «"-» конфликтует с пакетом microtype в pdfLaTeX. Замените «"-» на обычный дефис «-» или переключите движок на LuaLaTeX / XeLaTeX.',
      raw: 'Russian babel "- shorthand conflicts with microtype under pdfLaTeX.',
    });
  }

  for (const fontName of missingFontsSet) {
    const hint = getProprietaryFontHint(fontName);
    if (hint) {
      pushEntry({
        severity: 'warning',
        message: hint,
        raw: hint,
      });
    }
  }

  return {
    logs,
    missingPackages: Array.from(missingSet),
    missingFonts: Array.from(missingFontsSet),
    requiresUnicodeEngine,
    babelCdashConflict,
  };
}

export async function installTexPackage(packageName: string): Promise<InstallPackageResult> {
  const trimmed = packageName.trim();
  const looksLikeFontFamily = /[\sA-Z]/.test(trimmed) || /\.(ttf|otf)$/i.test(trimmed);

  // 1. For font names (e.g. "Montserrat", "PT Serif", "JetBrains Mono"), try zero-sudo Google Fonts first
  if (looksLikeFontFamily) {
    const fontRes = await installFontFromGoogleFonts(trimmed, { force: true });
    if (fontRes.installed) {
      return {
        success: true,
        packageName: trimmed,
        output: fontRes.message,
      };
    }
  }

  const cleanName = trimmed.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanName) {
    return {
      success: false,
      packageName,
      output: 'Некорректное имя пакета или шрифта.',
    };
  }

  const hasTlmgr = Boolean(await findExecutable('tlmgr'));
  const hasMpm = !hasTlmgr && Boolean(await findExecutable('mpm'));

  if (hasTlmgr || hasMpm) {
    const cmd = hasTlmgr ? 'tlmgr' : 'mpm';
    const args = hasTlmgr ? ['install', cleanName] : [`--install=${cleanName}`];

    try {
      const { stdout, stderr } = await execTool(cmd, args, { timeout: 120000 });
      return {
        success: true,
        packageName: cleanName,
        output: `${stdout}\n${stderr}`.trim(),
      };
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      const combined = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim();

      // Fallback to Google Fonts for single-word lowercase font names (e.g. "inter", "roboto", "lora")
      if (!looksLikeFontFamily) {
        const fontRes = await installFontFromGoogleFonts(trimmed, { force: true });
        if (fontRes.installed) {
          return {
            success: true,
            packageName: trimmed,
            output: fontRes.message,
          };
        }
      }

      const needsElevation = /permission denied|not writable|administrator|sudo|access is denied/i.test(
        combined
      );
      return {
        success: false,
        packageName: cleanName,
        output: combined,
        needsElevation,
      };
    }
  }

  // Fallback when neither tlmgr nor mpm is available (e.g. Arch Linux pacman-managed TeX Live)
  const fontRes = await installFontFromGoogleFonts(trimmed, { force: true });
  if (fontRes.installed) {
    return {
      success: true,
      packageName: trimmed,
      output: fontRes.message,
    };
  }

  return {
    success: false,
    packageName: trimmed,
    output:
      fontRes.message ||
      'На Arch Linux пакеты TeX Live устанавливаются через pacman (например: sudo pacman -S texlive-fontsextra texlive-latexextra), а пользовательские .ttf/.otf шрифты можно перетащить в папку fonts/ проекта.',
  };
}

async function runSingleCompile(req: CompileRequest): Promise<{
  success: boolean;
  rawLog: string;
  pdfPath: string;
  pdfData?: Uint8Array;
}> {
  const { buildDir, pdfPath, logPath, jobName } = getCompiledPaths(req.projectRoot, req.mainFile);
  await fs.mkdir(buildDir, { recursive: true });

  // latexmk requires Perl (Windows MiKTeX often ships latexmk.exe stub without perl.exe)
  const [latexmkBin, perlBin] = await Promise.all([
    findExecutable('latexmk'),
    findExecutable('perl'),
  ]);
  const hasLatexmk = Boolean(latexmkBin && perlBin);
  let combinedOutput = '';
  let exitOk = false;

  const runDirectEngine = async (): Promise<{ ok: boolean; out: string }> => {
    const directArgs = [
      '-interaction=nonstopmode',
      '-halt-on-error',
      '-file-line-error',
      '-synctex=1',
      `-output-directory=${BUILD_DIR_NAME}`,
      req.mainFile,
    ];
    const runPass = async () => {
      try {
        const { stdout, stderr } = await execTool(req.engine, directArgs, {
          cwd: req.projectRoot,
          timeout: 120000,
          maxBuffer: 20 * 1024 * 1024,
        });
        return { ok: true, out: `${stdout}\n${stderr}` };
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        return { ok: false, out: `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}` };
      }
    };

    const pass1 = await runPass();
    let out = pass1.out;
    let ok = pass1.ok;
    let needsExtraPasses = false;

    if (ok) {
      // Bibliography support (biblatex/biber or classic bibtex) without latexmk/Perl
      const bcfPath = path.join(buildDir, `${jobName}.bcf`);
      const auxPath = path.join(buildDir, `${jobName}.aux`);
      const idxPath = path.join(buildDir, `${jobName}.idx`);

      let hasBcf = false;
      try {
        await fs.access(bcfPath);
        hasBcf = true;
      } catch {
        hasBcf = false;
      }

      if (hasBcf && (await findExecutable('biber'))) {
        try {
          const bibRes = await execTool(
            'biber',
            ['--input-directory', BUILD_DIR_NAME, '--output-directory', BUILD_DIR_NAME, jobName],
            { cwd: req.projectRoot, timeout: 60000 }
          );
          out += `\n--- BIBER ---\n${bibRes.stdout}\n${bibRes.stderr}`;
          needsExtraPasses = true;
        } catch (err: unknown) {
          const e = err as { stdout?: string; stderr?: string; message?: string };
          out += `\n--- BIBER WARNING ---\n${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`;
        }
      } else {
        try {
          const auxText = await fs.readFile(auxPath, 'utf8');
          if (/\\bibdata\{|\\citation\{/.test(auxText) && (await findExecutable('bibtex'))) {
            const baseEnv = getEnhancedEnv();
            const absRoot = path.resolve(req.projectRoot);
            const bibInputs = baseEnv.BIBINPUTS
              ? `${absRoot}${path.delimiter}${baseEnv.BIBINPUTS}`
              : `${absRoot}${path.delimiter}`;
            const bstInputs = baseEnv.BSTINPUTS
              ? `${absRoot}${path.delimiter}${baseEnv.BSTINPUTS}`
              : `${absRoot}${path.delimiter}`;
            try {
              const bibRes = await execTool('bibtex', [jobName], {
                cwd: buildDir,
                env: { ...baseEnv, BIBINPUTS: bibInputs, BSTINPUTS: bstInputs },
                timeout: 60000,
              });
              out += `\n--- BIBTEX ---\n${bibRes.stdout}\n${bibRes.stderr}`;
              needsExtraPasses = true;
            } catch (err: unknown) {
              const e = err as { stdout?: string; stderr?: string; message?: string };
              out += `\n--- BIBTEX WARNING ---\n${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`;
            }
          }
        } catch {
          // .aux not present
        }
      }

      // Subject index (makeindex)
      try {
        await fs.access(idxPath);
        if (await findExecutable('makeindex')) {
          const idxRes = await execTool('makeindex', [`${jobName}.idx`], {
            cwd: buildDir,
            timeout: 60000,
          });
          out += `\n--- MAKEINDEX ---\n${idxRes.stdout}\n${idxRes.stderr}`;
          needsExtraPasses = true;
        }
      } catch {
        // no index file or makeindex error
      }
    }

    if (ok && needsExtraPasses) {
      const pass2 = await runPass();
      out += `\n--- PASS 2 (after bib/idx) ---\n${pass2.out}`;
      ok = pass2.ok;
      if (ok) {
        const pass3 = await runPass();
        out += `\n--- PASS 3 (refs settle) ---\n${pass3.out}`;
        ok = pass3.ok;
      }
    } else if (ok && /Rerun to get|Label\(s\) may have changed|Table of contents/i.test(pass1.out)) {
      // Run a second pass if TOC/labels/cross-references need stabilization
      const pass2 = await runPass();
      out += `\n--- PASS 2 ---\n${pass2.out}`;
      ok = pass2.ok;
    }
    return { ok, out };
  };

  if (hasLatexmk) {
    const args = [
      ...getLatexmkEngineFlags(req.engine),
      '-interaction=nonstopmode',
      '-halt-on-error',
      '-file-line-error',
      '-synctex=1',
      `-outdir=${BUILD_DIR_NAME}`,
      req.mainFile,
    ];
    try {
      const { stdout, stderr } = await execTool('latexmk', args, {
        cwd: req.projectRoot,
        timeout: 120000,
        maxBuffer: 20 * 1024 * 1024,
      });
      combinedOutput = `${stdout}\n${stderr}`;
      exitOk = true;
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      combinedOutput = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`;
      exitOk = false;

      // Fallback to direct TeX engine if latexmk failed due to missing Perl / script engine
      if (/script engine could not be found|perl.*not found|cannot execute.*perl/i.test(combinedOutput)) {
        const direct = await runDirectEngine();
        combinedOutput = `${combinedOutput}\n--- Fallback to ${req.engine} ---\n${direct.out}`;
        exitOk = direct.ok;
      }
    }
  } else {
    // Minimal Windows MiKTeX / Linux installations without latexmk or Perl
    const direct = await runDirectEngine();
    combinedOutput = direct.out;
    exitOk = direct.ok;
  }

  let fileLog = '';
  try {
    fileLog = await fs.readFile(logPath, 'utf8');
  } catch {
    // log file may not exist if engine failed to start
  }

  const rawLog = fileLog ? `${combinedOutput}\n--- TeX LOG ---\n${fileLog}` : combinedOutput;

  let pdfData: Uint8Array | undefined;
  try {
    const buf = await fs.readFile(pdfPath);
    pdfData = new Uint8Array(buf);
  } catch {
    pdfData = undefined;
  }

  return {
    success: exitOk && Boolean(pdfData),
    rawLog,
    pdfPath,
    pdfData,
  };
}

async function compileLatexProjectInternal(req: CompileRequest): Promise<CompileResult> {
  const startedAt = Date.now();
  let activeEngine: TexEngine = req.engine;
  let run = await runSingleCompile({ ...req, engine: activeEngine });
  let parsed = parseLatexLog(run.rawLog);
  const installedPackages: string[] = [];

  // 1. Auto-switch from pdfLaTeX to LuaLaTeX/XeLaTeX when style requires Unicode TeX
  //    or hits the pdfLaTeX babel `"-` + microtype UTF-8 conflict on a Unicode-capable document
  let shouldTryUnicodeEngine = parsed.requiresUnicodeEngine;
  if (!run.success && activeEngine === 'pdflatex' && !shouldTryUnicodeEngine) {
    const hasUtf8CdashIssue =
      parsed.babelCdashConflict || /Invalid UTF-8 byte sequence/i.test(run.rawLog);
    if (hasUtf8CdashIssue) {
      try {
        const mainTexSrc = await fs.readFile(path.resolve(req.projectRoot, req.mainFile), 'utf8');
        if (/\\ifTUTeX\b|\\usepackage(?:\[[^\]]*\])?\{fontspec\}/.test(mainTexSrc)) {
          shouldTryUnicodeEngine = true;
        }
      } catch {
        // ignore unreadable source
      }
    }
  }

  if (!run.success && activeEngine === 'pdflatex' && shouldTryUnicodeEngine) {
    const [hasLua, hasXe] = await Promise.all([
      findExecutable('lualatex'),
      findExecutable('xelatex'),
    ]);
    const nextEngine: TexEngine | null = hasLua ? 'lualatex' : hasXe ? 'xelatex' : null;
    if (nextEngine) {
      activeEngine = nextEngine;
      run = await runSingleCompile({ ...req, engine: activeEngine });
      parsed = parseLatexLog(run.rawLog);
    }
  }

  // 2. Automatically download missing OpenType/TrueType fonts from Google Fonts (zero sudo!)
  if (!run.success && parsed.missingFonts.length > 0) {
    let anyFontInstalled = false;
    for (const fontName of parsed.missingFonts) {
      const res = await installFontFromGoogleFonts(fontName);
      if (res.installed) {
        installedPackages.push(`шрифт ${fontName}`);
        anyFontInstalled = true;
      }
    }
    if (anyFontInstalled) {
      run = await runSingleCompile({ ...req, engine: activeEngine });
      parsed = parseLatexLog(run.rawLog);
    }
  }

  // 3. Auto-install missing TeX .sty/.cls packages via tlmgr/mpm when enabled
  if (!run.success && req.autoInstallPackages && parsed.missingPackages.length > 0) {
    let anyInstalled = false;
    for (const pkg of parsed.missingPackages) {
      const res = await installTexPackage(pkg);
      if (res.success) {
        installedPackages.push(pkg);
        anyInstalled = true;
      }
    }
    if (anyInstalled) {
      run = await runSingleCompile({ ...req, engine: activeEngine });
      parsed = parseLatexLog(run.rawLog);
    }
  }

  return {
    success: run.success,
    pdfPath: run.pdfData ? run.pdfPath : undefined,
    pdfData: run.pdfData,
    logs: parsed.logs,
    rawLog: trimLogForIpc(run.rawLog),
    missingPackages: parsed.missingPackages,
    installedPackages: installedPackages.length > 0 ? installedPackages : undefined,
    durationMs: Date.now() - startedAt,
    mainFile: req.mainFile,
    engine: activeEngine,
  };
}

/**
 * Coalescing single-slot per-project compile scheduler:
 *   - Mutual Exclusion: at most 1 compile runs per projectRoot (`running <= 1`),
 *     preventing concurrent writes to `.owl-build/.aux` and `.synctex.gz`.
 *   - Bounded Pending Depth: at most 1 pending slot (`pending <= 1`), coalescing
 *     rapid burst edits so only the latest snapshot compiles next without backlog starvation.
 */
export function compileLatexProject(req: CompileRequest): Promise<CompileResult> {
  const key = normalizeForCompare(req.projectRoot);
  let channel = projectCompileChannels.get(key);
  if (!channel) {
    channel = { running: false, pending: null };
    projectCompileChannels.set(key, channel);
  }

  const runLoop = (firstReq: CompileRequest, firstResolve: (r: CompileResult) => void, firstReject: (e: unknown) => void) => {
    const ch = channel!;
    ch.running = true;

    const execute = (
      currentReq: CompileRequest,
      waiters: Array<{ resolve: (r: CompileResult) => void; reject: (e: unknown) => void }>
    ) => {
      compileLatexProjectInternal(currentReq)
        .then((res) => {
          for (const w of waiters) w.resolve(res);
        })
        .catch((err) => {
          for (const w of waiters) w.reject(err);
        })
        .finally(() => {
          const nextSlot = ch.pending;
          if (nextSlot) {
            ch.pending = null;
            execute(nextSlot.latestReq, nextSlot.waiters);
          } else {
            ch.running = false;
            if (projectCompileChannels.get(key) === ch) {
              projectCompileChannels.delete(key);
            }
          }
        });
    };

    execute(firstReq, [{ resolve: firstResolve, reject: firstReject }]);
  };

  return new Promise<CompileResult>((resolve, reject) => {
    if (!channel!.running) {
      runLoop(req, resolve, reject);
      return;
    }
    if (!channel!.pending) {
      channel!.pending = { latestReq: req, waiters: [{ resolve, reject }] };
    } else {
      channel!.pending.latestReq = req;
      channel!.pending.waiters.push({ resolve, reject });
    }
  });
}
