import fs from 'node:fs/promises';
import path from 'node:path';
import { arePathsEqual, isPathInside } from '../platform';
import type { FileNode, ImportFileItem, ProjectInfo } from '../../src/types/api';

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.bmp',
  '.eps',
]);

const FONT_EXTENSIONS = new Set(['.ttf', '.otf', '.ttc']);

export const BUILD_DIR_NAME = '.owl-build';

const IGNORED_NAMES = new Set([
  '.git',
  '.DS_Store',
  'node_modules',
  BUILD_DIR_NAME,
  '.owl-project.json',
]);

const IGNORED_EXTENSIONS = new Set([
  '.aux',
  '.fls',
  '.fdb_latexmk',
  '.synctex',
  '.gz',
  '.out',
  '.toc',
  '.lof',
  '.lot',
  '.nav',
  '.snm',
  '.vrb',
  '.bbl',
  '.blg',
  '.bcf',
  '.run.xml',
]);

export function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function safeResolve(projectRoot: string, relativePath: string): string {
  const root = path.resolve(projectRoot);
  const resolved = path.resolve(root, relativePath);
  if (!isPathInside(root, resolved)) {
    throw new Error(`Access denied outside project root: ${relativePath}`);
  }
  return resolved;
}

export async function listProjectFiles(projectRoot: string, relBase = ''): Promise<FileNode[]> {
  const currentDir = relBase ? safeResolve(projectRoot, relBase) : path.resolve(projectRoot);
  const entries = await fs.readdir(currentDir, { withFileTypes: true });

  const nodes: FileNode[] = [];
  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      const children = await listProjectFiles(projectRoot, relPath);
      nodes.push({
        name: entry.name,
        relativePath: relPath,
        kind: 'directory',
        children,
      });
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (IGNORED_EXTENSIONS.has(ext)) continue;
      nodes.push({
        name: entry.name,
        relativePath: relPath,
        kind: 'file',
        extension: ext,
      });
    }
  }

  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return nodes;
}

export async function detectMainTexFile(projectRoot: string, files: FileNode[]): Promise<string> {
  const texFiles: string[] = [];
  const walk = (list: FileNode[]) => {
    for (const node of list) {
      if (node.kind === 'file' && node.extension === '.tex') {
        texFiles.push(node.relativePath);
      } else if (node.children) {
        walk(node.children);
      }
    }
  };
  walk(files);

  if (texFiles.includes('main.tex')) return 'main.tex';

  for (const rel of texFiles) {
    try {
      const text = await fs.readFile(safeResolve(projectRoot, rel), 'utf8');
      if (/\\documentclass(\[.*?\])?\{/.test(text)) {
        return rel;
      }
    } catch {
      // ignore unreadable files
    }
  }

  return texFiles[0] || 'main.tex';
}

export async function loadProjectInfo(projectRoot: string): Promise<ProjectInfo> {
  const absRoot = path.resolve(projectRoot);
  const files = await listProjectFiles(absRoot);
  const mainFile = await detectMainTexFile(absRoot, files);
  return {
    rootPath: absRoot,
    name: path.basename(absRoot),
    mainFile,
    files,
  };
}

export function sanitizeImageFileName(rawName: string): string {
  const ext = path.extname(rawName).toLowerCase() || '.png';
  const base = path.basename(rawName, path.extname(rawName));
  const cleanBase = base
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${cleanBase || 'image'}${ext}`;
}

export async function importSingleFileToProject(
  projectRoot: string,
  item: ImportFileItem,
  targetSubdir?: string
): Promise<string> {
  const ext = path.extname(item.fileName).toLowerCase();
  const isImage = IMAGE_EXTENSIONS.has(ext);
  const isFont = FONT_EXTENSIONS.has(ext);

  // If no explicit folder was chosen: images -> images/, fonts -> fonts/, others -> project root
  const subdir =
    targetSubdir !== undefined
      ? targetSubdir.replace(/^\/+|\/+$/g, '')
      : isImage
        ? 'images'
        : isFont
          ? 'fonts'
          : '';
  const destDir = subdir ? safeResolve(projectRoot, subdir) : path.resolve(projectRoot);
  await fs.mkdir(destDir, { recursive: true });

  const cleanName =
    isImage || isFont ? sanitizeImageFileName(item.fileName) : path.basename(item.fileName);
  const fileExt = path.extname(cleanName);
  const stem = path.basename(cleanName, fileExt);

  let candidateName = cleanName;
  let counter = 2;
  while (true) {
    const destAbs = path.join(destDir, candidateName);
    try {
      await fs.access(destAbs);
      if (item.sourcePath && arePathsEqual(item.sourcePath, destAbs)) {
        return toPosixPath(subdir ? `${subdir}/${candidateName}` : candidateName);
      }
      candidateName = `${stem}_${counter}${fileExt}`;
      counter++;
    } catch {
      break;
    }
  }

  const destAbs = path.join(destDir, candidateName);
  if (item.sourcePath) {
    await fs.copyFile(item.sourcePath, destAbs);
  } else if (item.fileBytes && item.fileBytes.byteLength > 0) {
    await fs.writeFile(destAbs, Buffer.from(item.fileBytes));
  } else {
    throw new Error(`No sourcePath or fileBytes provided for ${item.fileName}`);
  }

  return toPosixPath(subdir ? `${subdir}/${candidateName}` : candidateName);
}

export async function importFilesToProject(
  projectRoot: string,
  items: ImportFileItem[],
  targetSubdir?: string
): Promise<string[]> {
  const saved: string[] = [];
  for (const item of items) {
    const rel = await importSingleFileToProject(projectRoot, item, targetSubdir);
    saved.push(rel);
  }
  return saved;
}

export async function saveImageToProject(
  projectRoot: string,
  fileName: string,
  sourcePath?: string,
  fileBytes?: Uint8Array
): Promise<string> {
  return importSingleFileToProject(
    projectRoot,
    { fileName, sourcePath, fileBytes },
    'images'
  );
}

export const STARTER_TEX_CONTENT = `\\documentclass[12pt,a4paper]{article}

\\usepackage{iftex}
\\ifPDFTeX
  \\usepackage{paratype}
  \\usepackage[utf8]{inputenc}
  \\usepackage[T2A]{fontenc}
  \\usepackage[english,russian]{babel}
\\else
  \\usepackage{fontspec}
  \\usepackage[english,russian]{babel}
  \\IfFontExistsTF{PT Serif}{\\setmainfont{PT Serif}}{%
    \\IfFontExistsTF{Times New Roman}{\\setmainfont{Times New Roman}}{%
      \\IfFontExistsTF{Liberation Serif}{\\setmainfont{Liberation Serif}}{\\setmainfont{DejaVu Serif}}%
    }%
  }
\\fi
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{geometry}
\\usepackage{hyperref}

\\geometry{margin=2.2cm}

\\title{Overleaf Without Limits}
\\author{Локальный LaTeX-редактор}
\\date{\\today}

\\begin{document}

\\maketitle

\\section{Введение}
Добро пожаловать в \\textbf{Overleaf Without Limits} — локальный десктоп-редактор для LaTeX без лимитов на время компиляции и размер проекта.

Попробуйте дважды кликнуть на любое слово в PDF-документе справа — редактор мгновенно перенесёт курсор на соответствующую строку исходного кода слева с помощью \\texttt{SyncTeX}.

\\section{Математика и формулы}
Редактор поддерживает все стандартные движки (\\texttt{pdflatex}, \\texttt{xelatex}, \\texttt{lualatex}), а также автоматическую перекомпиляцию при сохранении. Например, интеграл Гаусса:
\\begin{equation}
  \\int_{-\\infty}^{+\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
\\end{equation}

А для линейной регрессии в матричном виде нормальное уравнение записывается так:
\\begin{equation}
  \\hat{\\beta} = (X^\\top X)^{-1} X^\\top y
\\end{equation}

\\section{Перетаскивание изображений в PDF}
Перетащите любую картинку (\\texttt{.png}, \\texttt{.jpg} или \\texttt{.pdf}) с вашего компьютера прямо на нужный абзац в окне PDF справа.

Редактор определит точное место через SyncTeX, скопирует файл в папку \\texttt{images/}, добавит нужные пакеты в преамбулу и аккуратно вставит блок \\texttt{\\textbackslash begin\\{figure\\}} в код, после чего сразу пересоберёт документ.

\\section{Заключение}
Все файлы хранятся локально на вашем компьютере. Вы можете открыть любую существующую папку с LaTeX-проектом через кнопку \\textbf{Открыть проект} на верхней панели.

\\end{document}
`;

export async function ensureStarterProject(targetDir: string): Promise<ProjectInfo> {
  await fs.mkdir(targetDir, { recursive: true });
  const mainTexPath = path.join(targetDir, 'main.tex');
  try {
    await fs.access(mainTexPath);
  } catch {
    await fs.writeFile(mainTexPath, STARTER_TEX_CONTENT, 'utf8');
  }
  return loadProjectInfo(targetDir);
}
