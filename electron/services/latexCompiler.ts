import fs from 'node:fs/promises';
import { execTool, findExecutable, normalizeForCompare } from '../platform';
import { getCompiledPaths } from './synctexService';
import { BUILD_DIR_NAME } from './projectService';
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

export function parseLatexLog(rawLog: string): {
  logs: LogEntry[];
  missingPackages: string[];
} {
  const logs: LogEntry[] = [];
  const missingSet = new Set<string>();
  const seenKeys = new Set<string>();
  let missingCyrillicGlyphs = 0;

  const lines = rawLog.split(/\r?\n/);

  const pushEntry = (entry: LogEntry) => {
    const key = `${entry.severity}|${entry.file ?? ''}|${entry.line ?? ''}|${entry.message}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    logs.push(entry);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Missing .sty / .cls package detection
    const missingFileMatch = line.match(/LaTeX Error:\s*File [`']([^'`]+)['`] not found/i);
    if (missingFileMatch) {
      const missingFile = missingFileMatch[1].trim();
      const pkgName = missingFile.replace(/\.(sty|cls|def|fd)$/i, '');
      missingSet.add(pkgName);
    }

    // Missing font detection
    const fontMatch = line.match(/Font .*?=([^\s]+) at .* not loadable/i);
    if (fontMatch) {
      missingSet.add(fontMatch[1].trim());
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
      const message = fleMatch[3].trim();
      const nextLine = lines[i + 1]?.trim();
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
      const message = line.slice(2).trim();
      let lineNum: number | undefined;
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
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

  return {
    logs,
    missingPackages: Array.from(missingSet),
  };
}

export async function installTexPackage(packageName: string): Promise<InstallPackageResult> {
  const cleanName = packageName.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanName) {
    return {
      success: false,
      packageName,
      output: 'Некорректное имя пакета.',
    };
  }

  const hasTlmgr = Boolean(await findExecutable('tlmgr'));
  const hasMpm = !hasTlmgr && Boolean(await findExecutable('mpm'));

  if (!hasTlmgr && !hasMpm) {
    return {
      success: false,
      packageName: cleanName,
      output: 'Не найден менеджер пакетов TeX (tlmgr или MiKTeX mpm).',
    };
  }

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

async function runSingleCompile(req: CompileRequest): Promise<{
  success: boolean;
  rawLog: string;
  pdfPath: string;
  pdfData?: Uint8Array;
}> {
  const { buildDir, pdfPath, logPath } = getCompiledPaths(req.projectRoot, req.mainFile);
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

    // Run a second pass if TOC/labels/cross-references need stabilization
    if (ok && /Rerun to get|Label\(s\) may have changed|Table of contents/i.test(pass1.out)) {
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
  let run = await runSingleCompile(req);
  let parsed = parseLatexLog(run.rawLog);
  const installedPackages: string[] = [];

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
      run = await runSingleCompile(req);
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
    engine: req.engine,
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
