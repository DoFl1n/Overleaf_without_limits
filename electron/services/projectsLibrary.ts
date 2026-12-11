import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CreateTemplatedProjectRequest,
  LibraryProjectItem,
  ProjectInfo,
  ProjectsLibrarySnapshot,
  TexEngine,
} from '../../src/types/api';
import { resolveTemplateById } from './customTemplates';
import { loadProjectInfo } from './projectService';
import { arePathsEqual, isPathInside } from '../platform';

const PROJECT_META_FILE = '.owl-project.json';
const INDEX_FILE = 'projects-index.json';

interface ProjectMetaFile {
  name: string;
  templateId?: string;
  templateName?: string;
  engine?: TexEngine;
  mainFile?: string;
  createdAt: string;
  updatedAt: string;
}

interface ExternalIndexFile {
  externalPaths: string[];
}

function slugifyFolderName(name: string): string {
  const translitMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  const lowered = name.trim().toLowerCase();
  let out = '';
  for (const ch of lowered) {
    if (translitMap[ch] !== undefined) out += translitMap[ch];
    else if (/[a-z0-9_-]/.test(ch)) out += ch;
    else if (/\s/.test(ch)) out += '_';
  }
  const clean = out.replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  return clean || 'project';
}

async function readMeta(projectDir: string): Promise<ProjectMetaFile | null> {
  try {
    const raw = await fs.readFile(path.join(projectDir, PROJECT_META_FILE), 'utf8');
    return JSON.parse(raw) as ProjectMetaFile;
  } catch {
    return null;
  }
}

async function writeMeta(projectDir: string, meta: ProjectMetaFile): Promise<void> {
  await fs.writeFile(
    path.join(projectDir, PROJECT_META_FILE),
    JSON.stringify(meta, null, 2),
    'utf8'
  );
}

async function readExternalIndex(userDataDir: string): Promise<string[]> {
  try {
    const raw = await fs.readFile(path.join(userDataDir, INDEX_FILE), 'utf8');
    const parsed = JSON.parse(raw) as ExternalIndexFile;
    return Array.isArray(parsed.externalPaths) ? parsed.externalPaths : [];
  } catch {
    return [];
  }
}

async function writeExternalIndex(userDataDir: string, paths: string[]): Promise<void> {
  await fs.mkdir(userDataDir, { recursive: true });
  const unique = Array.from(new Set(paths.map((p) => path.resolve(p))));
  await fs.writeFile(
    path.join(userDataDir, INDEX_FILE),
    JSON.stringify({ externalPaths: unique }, null, 2),
    'utf8'
  );
}

export async function ensureWorkspaceDir(workspaceDir: string): Promise<string> {
  await fs.mkdir(workspaceDir, { recursive: true });
  return workspaceDir;
}

export async function registerExternalProject(
  userDataDir: string,
  workspaceDir: string,
  projectRoot: string
): Promise<void> {
  const absRoot = path.resolve(projectRoot);
  const absWorkspace = path.resolve(workspaceDir);
  if (isPathInside(absWorkspace, absRoot) && !arePathsEqual(absWorkspace, absRoot)) {
    // Already inside managed workspace; touch updatedAt if metadata exists
    const existing = await readMeta(absRoot);
    if (existing) {
      existing.updatedAt = new Date().toISOString();
      await writeMeta(absRoot, existing);
    }
    return;
  }

  const current = await readExternalIndex(userDataDir);
  if (!current.some((p) => arePathsEqual(p, absRoot))) {
    current.unshift(absRoot);
    await writeExternalIndex(userDataDir, current);
  }
}

async function detectMainFileFast(dirPath: string): Promise<string> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const texFiles = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.tex'))
      .map((e) => e.name);
    if (texFiles.includes('main.tex')) return 'main.tex';
    return texFiles[0] || 'main.tex';
  } catch {
    return 'main.tex';
  }
}

async function buildLibraryItem(
  dirPath: string,
  isManaged: boolean
): Promise<LibraryProjectItem | null> {
  try {
    const absRoot = path.resolve(dirPath);
    const st = await fs.stat(absRoot);
    if (!st.isDirectory()) return null;

    const meta = await readMeta(absRoot);
    const mainFile = meta?.mainFile || (await detectMainFileFast(absRoot));

    let latestMs = st.mtimeMs;
    try {
      const mainStat = await fs.stat(path.join(absRoot, mainFile));
      if (mainStat.mtimeMs > latestMs) latestMs = mainStat.mtimeMs;
    } catch {
      // ignore
    }
    if (meta?.updatedAt) {
      const metaMs = Date.parse(meta.updatedAt);
      if (!Number.isNaN(metaMs) && metaMs > latestMs) latestMs = metaMs;
    }

    return {
      rootPath: absRoot,
      name: meta?.name || path.basename(absRoot),
      mainFile,
      templateId: meta?.templateId,
      templateName: meta?.templateName,
      engine: meta?.engine || 'pdflatex',
      createdAt: meta?.createdAt || st.birthtime.toISOString(),
      updatedAt: new Date(latestMs).toISOString(),
      isManaged,
    };
  } catch {
    return null;
  }
}

export async function listLibraryProjects(
  userDataDir: string,
  workspaceDir: string
): Promise<ProjectsLibrarySnapshot> {
  await ensureWorkspaceDir(workspaceDir);
  const absWorkspace = path.resolve(workspaceDir);

  const itemsMap = new Map<string, LibraryProjectItem>();

  // 1. Scan all project folders inside the central managed workspace directory
  try {
    const entries = await fs.readdir(absWorkspace, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const fullPath = path.join(absWorkspace, entry.name);
      const item = await buildLibraryItem(fullPath, true);
      if (item) itemsMap.set(item.rootPath, item);
    }
  } catch {
    // ignore
  }

  // 2. Include externally opened projects that still exist on disk
  const externalPaths = await readExternalIndex(userDataDir);
  const validExternals: string[] = [];
  for (const extPath of externalPaths) {
    const abs = path.resolve(extPath);
    if (itemsMap.has(abs)) continue;
    const item = await buildLibraryItem(abs, false);
    if (item) {
      itemsMap.set(item.rootPath, item);
      validExternals.push(abs);
    }
  }
  if (validExternals.length !== externalPaths.length) {
    await writeExternalIndex(userDataDir, validExternals);
  }

  const projects = Array.from(itemsMap.values()).sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );

  return {
    workspaceDir: absWorkspace,
    projects,
  };
}

export async function createTemplatedProject(
  workspaceDir: string,
  req: CreateTemplatedProjectRequest
): Promise<ProjectInfo> {
  await ensureWorkspaceDir(workspaceDir);
  const template = await resolveTemplateById(workspaceDir, req.templateId);
  const displayName = req.name.trim() || template.name;
  const baseSlug = slugifyFolderName(displayName);

  let folderName = baseSlug;
  let counter = 2;
  while (true) {
    const candidate = path.join(workspaceDir, folderName);
    try {
      await fs.access(candidate);
      folderName = `${baseSlug}_${counter}`;
      counter++;
    } catch {
      break;
    }
  }

  const projectDir = path.join(workspaceDir, folderName);
  await fs.mkdir(projectDir, { recursive: true });

  const texContent = template.generateTex(displayName, req.author?.trim() || 'Автор');
  await fs.writeFile(path.join(projectDir, 'main.tex'), texContent, 'utf8');

  const now = new Date().toISOString();
  await writeMeta(projectDir, {
    name: displayName,
    templateId: template.id,
    templateName: template.name,
    engine: template.recommendedEngine,
    mainFile: 'main.tex',
    createdAt: now,
    updatedAt: now,
  });

  const info = await loadProjectInfo(projectDir);
  return {
    ...info,
    name: displayName,
    templateId: template.id,
    templateName: template.name,
    engine: template.recommendedEngine,
  };
}

export async function openProjectWithMeta(
  userDataDir: string,
  workspaceDir: string,
  projectRoot: string
): Promise<ProjectInfo> {
  const info = await loadProjectInfo(projectRoot);
  const meta = await readMeta(info.rootPath);
  await registerExternalProject(userDataDir, workspaceDir, info.rootPath);

  return {
    ...info,
    name: meta?.name || info.name,
    mainFile: meta?.mainFile || info.mainFile,
    templateId: meta?.templateId,
    templateName: meta?.templateName,
    engine: meta?.engine,
  };
}

export async function renameLibraryProject(
  projectRoot: string,
  newName: string
): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const absRoot = path.resolve(projectRoot);
  const existing = await readMeta(absRoot);
  const now = new Date().toISOString();
  await writeMeta(absRoot, {
    name: trimmed,
    templateId: existing?.templateId,
    templateName: existing?.templateName,
    engine: existing?.engine ?? 'pdflatex',
    mainFile: existing?.mainFile ?? 'main.tex',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  });
}

export async function deleteLibraryProject(
  userDataDir: string,
  workspaceDir: string,
  projectRoot: string,
  deleteFilesOnDisk: boolean
): Promise<void> {
  const absRoot = path.resolve(projectRoot);
  const absWorkspace = path.resolve(workspaceDir);

  const externals = await readExternalIndex(userDataDir);
  const filtered = externals.filter((p) => !arePathsEqual(p, absRoot));
  if (filtered.length !== externals.length) {
    await writeExternalIndex(userDataDir, filtered);
  }

  // Only allow disk deletion if user explicitly asked AND the folder lives inside our managed workspace
  if (deleteFilesOnDisk && isPathInside(absWorkspace, absRoot) && !arePathsEqual(absWorkspace, absRoot)) {
    await fs.rm(absRoot, { recursive: true, force: true });
  }
}

export async function touchProjectUpdated(projectRoot: string): Promise<void> {
  const absRoot = path.resolve(projectRoot);
  const existing = await readMeta(absRoot);
  if (existing) {
    existing.updatedAt = new Date().toISOString();
    await writeMeta(absRoot, existing);
  }
}
