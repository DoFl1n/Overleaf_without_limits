import fs from 'node:fs/promises';
import path from 'node:path';
import type { CustomTemplateInput, TemplateDescriptor, TexEngine } from '../../src/types/api';
import { getTemplateById, getTemplateDescriptors, type LatexTemplate } from './templates';

const CUSTOM_STYLES_FILE = '.owl-custom-styles.json';

const CATEGORY_LABELS: Record<TemplateDescriptor['category'], string> = {
  textbook: 'Учебник',
  notes: 'Конспект',
  article: 'Статья',
  report: 'ВУЗ / Отчёт',
  presentation: 'Презентация',
  basic: 'Свой стиль',
};

function escapeLatexText(input: string): string {
  return input
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([#$%&_{}])/g, '\\$1')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/~/g, '\\textasciitilde{}');
}

function extractTagsFromPreamble(source: string): string[] {
  const found = new Set<string>();
  const matches = source.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g);
  for (const m of matches) {
    for (const part of m[1].split(',')) {
      const pkg = part.trim();
      if (pkg && !['inputenc', 'fontenc', 'babel'].includes(pkg)) {
        found.add(pkg);
      }
      if (found.size >= 4) break;
    }
    if (found.size >= 4) break;
  }
  const tags = Array.from(found);
  return tags.length > 0 ? tags : ['custom', 'преамбула'];
}

export function buildTexFromCustomSource(
  rawSource: string,
  title: string,
  author: string
): string {
  const safeTitle = escapeLatexText(title || 'Новый документ');
  const safeAuthor = escapeLatexText(author || 'Автор');
  let source = rawSource.trim();

  // Substitute optional placeholders if user included them
  source = source
    .replace(/\{\{TITLE\}\}/g, safeTitle)
    .replace(/\{\{AUTHOR\}\}/g, safeAuthor);

  // If user pasted a full document containing \begin{document}, keep it as-is
  if (/\\begin\{document\}/.test(source)) {
    return source + '\n';
  }

  // Otherwise user provided a preamble (or raw \usepackage list) — wrap cleanly into a compilable document
  const hasDocClass = /\\documentclass(?:\[[^\]]*\])?\{/.test(source);
  const preamblePrefix = hasDocClass
    ? ''
    : `\\documentclass[12pt,a4paper]{article}\n\n`;

  const hasTitleCmd = /\\title\{/.test(source);
  const titleBlock = hasTitleCmd
    ? ''
    : `\n\\title{${safeTitle}}\n\\author{${safeAuthor}}\n\\date{\\today}\n`;

  return `${preamblePrefix}${source}
${titleBlock}
\\begin{document}

\\maketitle

\\section{Введение}
Начните писать документ здесь. Преамбула подключена из вашего пользовательского стиля.

\\end{document}
`;
}

async function readCustomTemplatesFile(workspaceDir: string): Promise<TemplateDescriptor[]> {
  try {
    const raw = await fs.readFile(path.join(workspaceDir, CUSTOM_STYLES_FILE), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TemplateDescriptor[]) : [];
  } catch {
    return [];
  }
}

async function writeCustomTemplatesFile(
  workspaceDir: string,
  list: TemplateDescriptor[]
): Promise<void> {
  await fs.mkdir(workspaceDir, { recursive: true });
  await fs.writeFile(
    path.join(workspaceDir, CUSTOM_STYLES_FILE),
    JSON.stringify(list, null, 2),
    'utf8'
  );
}

export async function listAllTemplates(workspaceDir: string): Promise<TemplateDescriptor[]> {
  const custom = await readCustomTemplatesFile(workspaceDir);
  return [...custom, ...getTemplateDescriptors()];
}

function detectRequiredEngine(sourceTex: string, requested?: TexEngine): TexEngine {
  // Strip % comments so commented-out fontspec lines do not trigger LuaLaTeX
  const uncommented = sourceTex
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^\\])%.*$/, '$1'))
    .join('\n');

  // If the document itself handles \ifPDFTeX branching, respect the requested engine
  const hasEngineBranch = /\\ifPDFTeX\b|\\ifluatex\b|\\ifxetex\b/.test(uncommented);
  if (hasEngineBranch) {
    return requested || 'pdflatex';
  }

  const needsLuaOnly = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bluacode\b[^}]*\}|\\directlua\b/.test(
    uncommented
  );
  if (needsLuaOnly) {
    return 'lualatex';
  }

  const needsUnicodeEngine =
    /\\usepackage(?:\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia)\b[^}]*\}|\\set(main|sans|mono|math)font\b/.test(
      uncommented
    );
  if (needsUnicodeEngine) {
    return requested === 'xelatex' ? 'xelatex' : 'lualatex';
  }

  return requested || 'pdflatex';
}

export async function saveCustomTemplate(
  workspaceDir: string,
  input: CustomTemplateInput
): Promise<TemplateDescriptor> {
  const existing = await readCustomTemplatesFile(workspaceDir);
  const id =
    input.id && input.id.startsWith('custom-')
      ? input.id
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const descriptor: TemplateDescriptor = {
    id,
    name: input.name.trim() || 'Мой стиль',
    subtitle: input.subtitle?.trim() || 'Пользовательская преамбула',
    category: input.category || 'basic',
    categoryLabel: CATEGORY_LABELS[input.category || 'basic'] || 'Свой стиль',
    description:
      input.description?.trim() ||
      'Пользовательский стиль оформления, созданный из вашей преамбулы LaTeX.',
    tags: extractTagsFromPreamble(input.sourceTex),
    accent: input.accent || '#10b981',
    recommendedEngine: detectRequiredEngine(input.sourceTex, input.recommendedEngine),
    isCustom: true,
    sourceTex: input.sourceTex,
    previewKind: 'custom',
  };

  const idx = existing.findIndex((t) => t.id === id);
  if (idx !== -1) {
    existing[idx] = descriptor;
  } else {
    existing.unshift(descriptor);
  }
  await writeCustomTemplatesFile(workspaceDir, existing);
  return descriptor;
}

export async function deleteCustomTemplate(
  workspaceDir: string,
  id: string
): Promise<void> {
  const existing = await readCustomTemplatesFile(workspaceDir);
  const next = existing.filter((t) => t.id !== id);
  await writeCustomTemplatesFile(workspaceDir, next);
}

export async function resolveTemplateById(
  workspaceDir: string,
  id: string
): Promise<LatexTemplate> {
  const custom = await readCustomTemplatesFile(workspaceDir);
  const found = custom.find((t) => t.id === id);
  if (found && found.sourceTex) {
    return {
      ...found,
      recommendedEngine: detectRequiredEngine(found.sourceTex, found.recommendedEngine),
      generateTex: (title, author) =>
        buildTexFromCustomSource(found.sourceTex!, title, author),
    };
  }
  return getTemplateById(id);
}
