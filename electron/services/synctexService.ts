import path from 'node:path';
import fs from 'node:fs/promises';
import { execTool, isPathInside } from '../platform';
import { BUILD_DIR_NAME, toPosixPath } from './projectService';
import type {
  SyncTexForwardBox,
  SyncTexForwardRequest,
  SyncTexForwardResult,
  SyncTexInverseRequest,
  SyncTexInverseResult,
} from '../../src/types/api';

export function getCompiledPaths(projectRoot: string, mainFile: string): {
  buildDir: string;
  pdfPath: string;
  relPdfPath: string;
  logPath: string;
  jobName: string;
} {
  const absRoot = path.resolve(projectRoot);
  const buildDir = path.join(absRoot, BUILD_DIR_NAME);
  const jobName = path.basename(mainFile, path.extname(mainFile));
  return {
    buildDir,
    pdfPath: path.join(buildDir, `${jobName}.pdf`),
    // Relative POSIX path avoids Windows drive-letter colon ("C:") conflicts in synctex -o page:x:y:file
    relPdfPath: `${BUILD_DIR_NAME}/${jobName}.pdf`,
    logPath: path.join(buildDir, `${jobName}.log`),
    jobName,
  };
}

export async function runSyncTexInverse(
  req: SyncTexInverseRequest
): Promise<SyncTexInverseResult> {
  const { pdfPath, relPdfPath } = getCompiledPaths(req.projectRoot, req.mainFile);
  try {
    await fs.access(pdfPath);
  } catch {
    return { found: false };
  }

  const page = Math.max(1, Math.round(req.page));
  const x = Math.max(0, Number(req.x.toFixed(2)));
  const y = Math.max(0, Number(req.y.toFixed(2)));

  try {
    const { stdout } = await execTool(
      'synctex',
      ['edit', '-o', `${page}:${x}:${y}:${relPdfPath}`, '-d', BUILD_DIR_NAME],
      {
        cwd: req.projectRoot,
        timeout: 5000,
      }
    );

    // Normalize Windows CRLF so /m anchors ($ after digits) match reliably on Win10/11
    const normalizedOut = stdout.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const inputMatch = normalizedOut.match(/^Input:(.+)$/m);
    const lineMatch = normalizedOut.match(/^Line:(\d+)$/m);
    const columnMatch = normalizedOut.match(/^Column:(-?\d+)$/m);

    if (!inputMatch || !lineMatch) {
      return { found: false };
    }

    const rawInput = inputMatch[1].trim();
    const resolvedInput = path.resolve(req.projectRoot, rawInput);
    const realRoot = await fs.realpath(req.projectRoot).catch(() => path.resolve(req.projectRoot));
    const realInput = await fs.realpath(resolvedInput).catch(() => resolvedInput);

    if (!isPathInside(realRoot, realInput)) {
      return { found: false };
    }

    const rel = path.relative(realRoot, realInput);

    return {
      found: true,
      file: realInput,
      relativeFile: toPosixPath(rel),
      line: parseInt(lineMatch[1], 10),
      column: columnMatch ? parseInt(columnMatch[1], 10) : 0,
    };
  } catch {
    return { found: false };
  }
}

function parseForwardBoxes(stdout: string): SyncTexForwardBox[] {
  const boxes: SyncTexForwardBox[] = [];
  const normalizedOut = stdout.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const startIdx = normalizedOut.indexOf('SyncTeX result begin');
  const endIdx = normalizedOut.indexOf('SyncTeX result end');
  if (startIdx === -1) return boxes;

  const body = normalizedOut.slice(startIdx, endIdx === -1 ? undefined : endIdx);
  const chunks = body.split(/(?=^Page:\d+)/m);

  for (const chunk of chunks) {
    const pageM = chunk.match(/^Page:(\d+)/m);
    const hM = chunk.match(/^h:([-+]?\d*\.?\d+)/m);
    const vM = chunk.match(/^v:([-+]?\d*\.?\d+)/m);
    const wM = chunk.match(/^W:([-+]?\d*\.?\d+)/m);
    const htM = chunk.match(/^H:([-+]?\d*\.?\d+)/m);
    const xM = chunk.match(/^x:([-+]?\d*\.?\d+)/m);
    const yM = chunk.match(/^y:([-+]?\d*\.?\d+)/m);

    if (pageM && hM && vM && wM && htM) {
      boxes.push({
        page: parseInt(pageM[1], 10),
        h: parseFloat(hM[1]),
        v: parseFloat(vM[1]),
        width: parseFloat(wM[1]),
        height: parseFloat(htM[1]),
        x: xM ? parseFloat(xM[1]) : parseFloat(hM[1]),
        y: yM ? parseFloat(yM[1]) : parseFloat(vM[1]),
      });
    }
  }

  return boxes;
}

export async function runSyncTexForward(
  req: SyncTexForwardRequest
): Promise<SyncTexForwardResult> {
  const { pdfPath, relPdfPath } = getCompiledPaths(req.projectRoot, req.mainFile);
  try {
    await fs.access(pdfPath);
  } catch {
    return { found: false, boxes: [] };
  }

  const line = Math.max(1, Math.round(req.line));
  const col = Math.max(0, Math.round(req.column ?? 0));
  const normalizedRel = toPosixPath(req.sourceFile).replace(/^\.\//, '');
  const absSource = path.resolve(req.projectRoot, req.sourceFile);

  // Prefer relative paths first so Windows drive-letter colons never interfere with -i line:col:input
  const candidates = [`./${normalizedRel}`, normalizedRel, absSource];

  for (const inputCandidate of candidates) {
    try {
      const { stdout } = await execTool(
        'synctex',
        ['view', '-i', `${line}:${col}:${inputCandidate}`, '-o', relPdfPath, '-d', BUILD_DIR_NAME],
        {
          cwd: req.projectRoot,
          timeout: 5000,
        }
      );
      const boxes = parseForwardBoxes(stdout);
      if (boxes.length > 0) {
        return { found: true, boxes };
      }
    } catch {
      // try next path format
    }
  }

  return { found: false, boxes: [] };
}
