import path from 'node:path';
import type { ImagePlacement } from '../../src/types/api';

export interface SmartInsertOptions {
  content: string;
  targetLine: number; // 1-based line returned by SyncTeX
  imageRelPath: string; // e.g., images/photo.png
  widthFraction?: number; // default 0.8
  placement?: ImagePlacement; // 'here' ([H]) | 'float' ([htbp])
  caption?: string;
}

export interface SmartBlockInsertOptions {
  content: string;
  targetLine: number; // 1-based cursor line
  snippet: string;
  requiredPackages: string[];
}

export interface SmartInsertOutput {
  updatedContent: string;
  insertedLine: number; // 1-based start line of inserted block
  insertedEndLine: number; // 1-based end line of inserted block
  addedPackages: string[];
}

const PROTECTED_ENVS = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'flalign',
  'flalign*',
  'eqnarray',
  'eqnarray*',
  'tabular',
  'tabular*',
  'table',
  'table*',
  'figure',
  'figure*',
  'tikzpicture',
  'lstlisting',
  'verbatim',
  'minted',
  'matrix',
  'pmatrix',
  'bmatrix',
  'cases',
]);

function hasPackage(preamble: string, pkgName: string): boolean {
  const activePreamble = preamble
    .split(/\r?\n/)
    .map((line) => stripComment(line))
    .join('\n');
  const regex = new RegExp(
    `\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b${pkgName}\\b[^}]*\\}`
  );
  return regex.test(activePreamble);
}

function makeLabelSlug(imageRelPath: string): string {
  const base = path.basename(imageRelPath, path.extname(imageRelPath));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'image';
}

function makeDefaultCaption(imageRelPath: string): string {
  const base = path.basename(imageRelPath, path.extname(imageRelPath));
  return base.replace(/[_-]+/g, ' ').trim() || 'Изображение';
}

/**
 * Strips LaTeX comments (unescaped %) from a line for structural inspection.
 * Uses exact backslash-run parity: `%` begins a comment iff preceded by an
 * EVEN number of consecutive backslashes (`%`, `\\%`, `\\\\%`, etc.).
 */
function stripComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) backslashes++;
      if (backslashes % 2 === 0) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

/**
 * Ensures required packages are present before \begin{document} and returns
 * updated document bounds plus how many lines were inserted into the preamble.
 */
function ensurePackagesInPreamble(
  lines: string[],
  requiredPackages: string[]
): {
  beginDocIdx: number;
  endDocIdx: number;
  preambleShift: number;
  addedPackages: string[];
} {
  let beginDocIdx = lines.findIndex((l) => /\\begin\{document\}/.test(stripComment(l)));
  let endDocIdx = lines.findIndex((l) => /\\end\{document\}/.test(stripComment(l)));
  let preambleShift = 0;
  const addedPackages: string[] = [];

  if (beginDocIdx !== -1 && requiredPackages.length > 0) {
    const preambleText = lines.slice(0, beginDocIdx).join('\n');
    const toAdd = requiredPackages.filter((pkg) => !hasPackage(preambleText, pkg));
    if (toAdd.length > 0) {
      let insertPkgIdx = beginDocIdx;
      for (let i = beginDocIdx - 1; i >= 0; i--) {
        if (/\\usepackage/.test(stripComment(lines[i]))) {
          insertPkgIdx = i + 1;
          break;
        }
      }
      const pkgLines = toAdd.map((pkg) => `\\usepackage{${pkg}}`);
      lines.splice(insertPkgIdx, 0, ...pkgLines);
      preambleShift = pkgLines.length;
      beginDocIdx += preambleShift;
      if (endDocIdx !== -1) endDocIdx += preambleShift;
      addedPackages.push(...toAdd);
    }
  }

  return { beginDocIdx, endDocIdx, preambleShift, addedPackages };
}

/**
 * Computes a safe 0-based insertion index at or after `targetIdx`,
 * never splitting protected environments (equations, tables, figures, etc.).
 * When `seekParagraphEnd` is true, also walks forward to the end of the current paragraph.
 */
function findSafeInsertionIndex(
  lines: string[],
  minBodyIdx: number,
  maxBodyIdx: number,
  targetIdx: number,
  seekParagraphEnd: boolean
): number {
  const envStack: string[] = [];
  let inBracketMath = false;
  let inDollarDisplay = false;

  const trackLine = (line: string) => {
    const code = stripComment(line);
    // Strict left-to-right Pushdown Automaton lexical scan:
    // distinguishes `\\[6pt]` (even backslashes = linebreak + skip) from `\[` (display math)
    // and processes same-line transitions like `\] text \[` in exact lexical order.
    let i = 0;
    while (i < code.length) {
      if (code[i] === '\\') {
        let bs = 0;
        while (i + bs < code.length && code[i + bs] === '\\') bs++;
        const afterBs = i + bs;
        if (bs % 2 === 0) {
          i = afterBs;
          continue;
        }
        const cmdStart = afterBs - 1;
        const nextChar = code[afterBs];
        if (nextChar === '[') {
          inBracketMath = true;
          i = afterBs + 1;
          continue;
        }
        if (nextChar === ']') {
          inBracketMath = false;
          i = afterBs + 1;
          continue;
        }
        const envMatch = code.slice(cmdStart).match(/^\\(begin|end)\{([^}]+)\}/);
        if (envMatch) {
          const kind = envMatch[1];
          const name = envMatch[2];
          if (kind === 'begin') {
            if (PROTECTED_ENVS.has(name)) envStack.push(name);
          } else {
            const idx = envStack.lastIndexOf(name);
            if (idx !== -1) envStack.splice(idx, 1);
          }
          i = cmdStart + envMatch[0].length;
          continue;
        }
        i = afterBs + 1;
        continue;
      }

      if (code[i] === '$' && code[i + 1] === '$') {
        inDollarDisplay = !inDollarDisplay;
        i += 2;
        continue;
      }

      i++;
    }
  };

  for (let i = minBodyIdx; i <= targetIdx && i < maxBodyIdx; i++) {
    trackLine(lines[i]);
  }

  if (envStack.length > 0 || inBracketMath || inDollarDisplay) {
    let cursor = targetIdx + 1;
    while (cursor < maxBodyIdx && (envStack.length > 0 || inBracketMath || inDollarDisplay)) {
      trackLine(lines[cursor]);
      cursor++;
    }
    return Math.min(maxBodyIdx, cursor);
  }

  if (!seekParagraphEnd) {
    return Math.min(maxBodyIdx, targetIdx + 1);
  }

  let insertAtIdx = Math.min(maxBodyIdx, targetIdx + 1);
  let cursor = targetIdx;
  const searchLimit = Math.min(maxBodyIdx, targetIdx + 25);
  while (cursor < searchLimit) {
    const trimmed = stripComment(lines[cursor]).trim();
    if (trimmed === '') {
      return cursor;
    }
    if (
      cursor > targetIdx &&
      /^\\(section|subsection|subsubsection|chapter|paragraph|begin\{|end\{document\})/.test(
        trimmed
      )
    ) {
      return cursor;
    }
    cursor++;
    insertAtIdx = cursor;
  }
  return Math.min(maxBodyIdx, insertAtIdx);
}

function spliceSnippetWithPadding(
  lines: string[],
  insertAtIdx: number,
  minBodyIdx: number,
  maxBodyIdx: number,
  snippetLines: string[]
): { insertedLine: number; insertedEndLine: number } {
  const needsLeadingBlank = insertAtIdx > minBodyIdx && lines[insertAtIdx - 1]?.trim() !== '';
  const needsTrailingBlank = insertAtIdx < maxBodyIdx && lines[insertAtIdx]?.trim() !== '';

  const toSplice: string[] = [
    ...(needsLeadingBlank ? [''] : []),
    ...snippetLines,
    ...(needsTrailingBlank ? [''] : []),
  ];

  lines.splice(insertAtIdx, 0, ...toSplice);

  const insertedLine = insertAtIdx + (needsLeadingBlank ? 1 : 0) + 1;
  return {
    insertedLine,
    insertedEndLine: insertedLine + snippetLines.length - 1,
  };
}

export function smartInsertImageInTex(options: SmartInsertOptions): SmartInsertOutput {
  const lineEnding = options.content.includes('\r\n') ? '\r\n' : '\n';
  const lines = options.content.split(/\r?\n/);

  const placement: ImagePlacement = options.placement ?? 'here';
  const widthFraction = Math.min(1, Math.max(0.1, options.widthFraction ?? 0.8));
  const reqPackages = placement === 'here' ? ['graphicx', 'float'] : ['graphicx'];

  const { beginDocIdx, endDocIdx, preambleShift, addedPackages } = ensurePackagesInPreamble(
    lines,
    reqPackages
  );

  const minBodyIdx = beginDocIdx !== -1 ? beginDocIdx + 1 : 0;
  const maxBodyIdx = endDocIdx !== -1 ? endDocIdx : lines.length;

  let targetIdx = Math.max(0, options.targetLine - 1 + preambleShift);
  if (targetIdx < minBodyIdx) {
    targetIdx = minBodyIdx;
    while (
      targetIdx < maxBodyIdx &&
      (lines[targetIdx].trim() === '' || /\\maketitle/.test(stripComment(lines[targetIdx])))
    ) {
      targetIdx++;
    }
  }
  if (targetIdx >= maxBodyIdx) {
    targetIdx = Math.max(minBodyIdx, maxBodyIdx - 1);
  }

  const insertAtIdx = findSafeInsertionIndex(lines, minBodyIdx, maxBodyIdx, targetIdx, true);

  const placementSpec = placement === 'here' ? '[H]' : '[htbp]';
  const captionText = options.caption?.trim() || makeDefaultCaption(options.imageRelPath);
  const labelSlug = makeLabelSlug(options.imageRelPath);

  const snippetLines = [
    `\\begin{figure}${placementSpec}`,
    `  \\centering`,
    `  \\includegraphics[width=${widthFraction}\\linewidth]{${options.imageRelPath}}`,
    `  \\caption{${captionText}}`,
    `  \\label{fig:${labelSlug}}`,
    `\\end{figure}`,
  ];

  const { insertedLine, insertedEndLine } = spliceSnippetWithPadding(
    lines,
    insertAtIdx,
    minBodyIdx,
    maxBodyIdx,
    snippetLines
  );

  return {
    updatedContent: lines.join(lineEnding),
    insertedLine,
    insertedEndLine,
    addedPackages,
  };
}

export function smartInsertBlockInTex(options: SmartBlockInsertOptions): SmartInsertOutput {
  const lineEnding = options.content.includes('\r\n') ? '\r\n' : '\n';
  const lines = options.content.split(/\r?\n/);

  const { beginDocIdx, endDocIdx, preambleShift, addedPackages } = ensurePackagesInPreamble(
    lines,
    options.requiredPackages
  );

  const minBodyIdx = beginDocIdx !== -1 ? beginDocIdx + 1 : 0;
  const maxBodyIdx = endDocIdx !== -1 ? endDocIdx : lines.length;

  const targetIdx = Math.max(
    minBodyIdx,
    Math.min(maxBodyIdx - 1, options.targetLine - 1 + preambleShift)
  );

  const insertAtIdx = findSafeInsertionIndex(lines, minBodyIdx, maxBodyIdx, targetIdx, false);
  const snippetLines = options.snippet.replace(/\r\n/g, '\n').split('\n');

  const { insertedLine, insertedEndLine } = spliceSnippetWithPadding(
    lines,
    insertAtIdx,
    minBodyIdx,
    maxBodyIdx,
    snippetLines
  );

  return {
    updatedContent: lines.join(lineEnding),
    insertedLine,
    insertedEndLine,
    addedPackages,
  };
}
