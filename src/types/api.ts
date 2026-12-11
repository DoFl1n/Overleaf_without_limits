export type TexEngine = 'pdflatex' | 'xelatex' | 'lualatex';

export type ImagePlacement = 'here' | 'float';

export interface FileNode {
  name: string;
  relativePath: string;
  kind: 'file' | 'directory';
  extension?: string;
  children?: FileNode[];
}

export type PlatformOS = 'macos' | 'windows' | 'linux';

export interface PlatformInfo {
  os: PlatformOS;
  isMac: boolean;
  isWindows: boolean;
  isLinux: boolean;
  modKey: string; // '⌘' on macOS, 'Ctrl+' on Windows/Linux
  fileManagerName: string; // 'Finder' | 'Проводник' | 'Файловый менеджер'
  hasInsetTitlebar: boolean;
}

export interface ToolStatus {
  latexmk: boolean;
  pdflatex: boolean;
  xelatex: boolean;
  lualatex: boolean;
  synctex: boolean;
  tlmgr: boolean;
  mpm?: boolean; // MiKTeX package manager on Windows
}

export interface LogEntry {
  severity: 'error' | 'warning' | 'info';
  message: string;
  file?: string;
  line?: number;
  raw?: string;
}

export interface CompileRequest {
  projectRoot: string;
  mainFile: string;
  engine: TexEngine;
  autoInstallPackages?: boolean;
}

export interface CompileResult {
  success: boolean;
  pdfPath?: string;
  pdfData?: Uint8Array;
  logs: LogEntry[];
  rawLog: string;
  missingPackages: string[];
  installedPackages?: string[];
  durationMs: number;
  mainFile: string;
  engine: TexEngine;
}

export interface SyncTexInverseRequest {
  projectRoot: string;
  mainFile: string;
  page: number; // 1-based
  x: number; // big points (72 dpi) from top-left
  y: number; // big points (72 dpi) from top-left
}

export interface SyncTexInverseResult {
  found: boolean;
  file?: string;
  relativeFile?: string;
  line?: number;
  column?: number;
}

export interface SyncTexForwardRequest {
  projectRoot: string;
  mainFile: string;
  sourceFile: string; // relative path inside project
  line: number; // 1-based
  column?: number;
}

export interface SyncTexForwardBox {
  page: number; // 1-based
  h: number;
  v: number;
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface SyncTexForwardResult {
  found: boolean;
  boxes: SyncTexForwardBox[];
}

export interface InsertImageAtPdfRequest {
  projectRoot: string;
  mainFile: string;
  page: number;
  x: number;
  y: number;
  fileName: string;
  existingRelPath?: string; // if dragged from inside the project FileTree
  sourcePath?: string;
  fileBytes?: Uint8Array;
  widthFraction?: number;
  placement?: ImagePlacement;
  caption?: string;
}

export interface ImportFileItem {
  fileName: string;
  sourcePath?: string;
  fileBytes?: Uint8Array;
}

export interface ClipboardPasteResult {
  savedPaths: string[];
  source: 'image' | 'files' | 'none';
}

export interface InsertImageAtPdfResult {
  success: boolean;
  error?: string;
  targetFile?: string; // relative path of edited .tex file
  insertedLine?: number; // 1-based start line
  insertedEndLine?: number; // 1-based end line
  savedImageRelPath?: string;
  updatedContent?: string;
  addedPackages?: string[];
}

export interface InstallPackageResult {
  success: boolean;
  packageName: string;
  output: string;
  needsElevation?: boolean;
}

export interface ProjectInfo {
  rootPath: string;
  name: string;
  mainFile: string;
  files: FileNode[];
  templateId?: string;
  templateName?: string;
  engine?: TexEngine;
}

export interface TemplateDescriptor {
  id: string;
  name: string;
  subtitle: string;
  category: 'textbook' | 'notes' | 'article' | 'report' | 'presentation' | 'basic';
  categoryLabel: string;
  description: string;
  tags: string[];
  accent: string;
  recommendedEngine: TexEngine;
  isCustom?: boolean;
  sourceTex?: string;
  previewKind:
    | 'kostrikin'
    | 'shiryaev'
    | 'textbook'
    | 'modern-notes'
    | 'article'
    | 'gost'
    | 'beamer'
    | 'handwritten'
    | 'minimal'
    | 'custom';
}

export interface CustomTemplateInput {
  id?: string;
  name: string;
  subtitle?: string;
  description?: string;
  category: TemplateDescriptor['category'];
  recommendedEngine: TexEngine;
  accent: string;
  sourceTex: string;
}

export interface InsertTexBlockRequest {
  projectRoot: string;
  relativePath: string;
  targetLine: number;
  snippet: string;
  requiredPackages: string[];
}

export interface InsertTexBlockResult {
  success: boolean;
  error?: string;
  updatedContent?: string;
  insertedLine?: number;
  insertedEndLine?: number;
  addedPackages?: string[];
}

export interface LibraryProjectItem {
  rootPath: string;
  name: string;
  mainFile: string;
  templateId?: string;
  templateName?: string;
  engine: TexEngine;
  createdAt: string;
  updatedAt: string;
  isManaged: boolean; // true if stored in the app's central projects folder
}

export interface ProjectsLibrarySnapshot {
  workspaceDir: string;
  projects: LibraryProjectItem[];
}

export interface CreateTemplatedProjectRequest {
  name: string;
  author?: string;
  templateId: string;
}

export interface AgentApiInfo {
  enabled: boolean;
  port: number;
  baseUrl: string;
  token: string;
  configPath: string;
  mcpServerPath: string;
}

export interface AgentUiEvent {
  type: 'project-opened' | 'file-updated' | 'compiled' | 'templates-updated' | 'files-changed';
  projectRoot?: string;
  project?: ProjectInfo;
  relativePath?: string;
  content?: string;
  compileResult?: CompileResult;
  insertedLine?: number;
  insertedEndLine?: number;
  message?: string;
}

export interface SaveHandwritingFontRequest {
  projectRoot?: string;
  fontName: string;
  otfBytes: Uint8Array;
  createNewNotebookProject?: boolean;
  projectTitle?: string;
  author?: string;
}

export interface SaveHandwritingFontResult {
  success: boolean;
  error?: string;
  savedRelPath?: string;
  libraryFontPath?: string;
  updatedMainTex?: string;
  createdProject?: ProjectInfo;
}

export type UpdateInstallMode =
  | 'git-source'
  | 'auto-installer'
  | 'dmg-download'
  | 'manual-release';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt?: string;
  assetName?: string;
  assetDownloadUrl?: string;
  assetSizeBytes?: number;
  installMode: UpdateInstallMode;
  checkedAt: string;
  error?: string;
}

export interface AppUpdateProgress {
  stage: 'idle' | 'checking' | 'downloading' | 'installing' | 'done' | 'error';
  percent?: number;
  message: string;
}

export interface ApplyUpdateResult {
  success: boolean;
  message: string;
  willRelaunch?: boolean;
  downloadedPath?: string;
}

export interface OverleafApi {
  platform: PlatformInfo;
  getToolStatus: () => Promise<ToolStatus>;
  checkForUpdates: () => Promise<AppUpdateInfo>;
  applyAppUpdate: (info: AppUpdateInfo) => Promise<ApplyUpdateResult>;
  openExternalUrl: (url: string) => Promise<void>;
  onUpdateProgress: (callback: (progress: AppUpdateProgress) => void) => () => void;
  getAgentApiInfo: () => Promise<AgentApiInfo>;
  setAgentApiEnabled: (enabled: boolean) => Promise<AgentApiInfo>;
  setActiveProjectContext: (projectRoot: string, mainFile: string, engine: TexEngine) => Promise<void>;
  onAgentEvent: (callback: (event: AgentUiEvent) => void) => () => void;
  getTemplates: () => Promise<TemplateDescriptor[]>;
  saveCustomTemplate: (input: CustomTemplateInput) => Promise<TemplateDescriptor>;
  deleteCustomTemplate: (id: string) => Promise<void>;
  pickPreambleFileDialog: () => Promise<{ fileName: string; content: string } | null>;
  listLibraryProjects: () => Promise<ProjectsLibrarySnapshot>;
  createTemplatedProject: (req: CreateTemplatedProjectRequest) => Promise<ProjectInfo>;
  openProjectAtPath: (projectRoot: string) => Promise<ProjectInfo>;
  renameLibraryProject: (projectRoot: string, newName: string) => Promise<void>;
  deleteLibraryProject: (projectRoot: string, deleteFilesOnDisk: boolean) => Promise<void>;
  revealInFinder: (targetPath: string) => Promise<void>;
  getSampleProject: () => Promise<ProjectInfo>;
  openProjectDialog: () => Promise<ProjectInfo | null>;
  createNewProjectDialog: () => Promise<ProjectInfo | null>;
  listProjectFiles: (projectRoot: string) => Promise<FileNode[]>;
  readFile: (projectRoot: string, relativePath: string) => Promise<string>;
  readBinaryFile: (projectRoot: string, relativePath: string) => Promise<Uint8Array>;
  writeFile: (projectRoot: string, relativePath: string, content: string) => Promise<void>;
  createFile: (projectRoot: string, relativePath: string, kind: 'file' | 'directory') => Promise<void>;
  deleteFile: (projectRoot: string, relativePath: string) => Promise<void>;
  importFilesDialog: (projectRoot: string, targetSubdir?: string) => Promise<string[]>;
  importFiles: (
    projectRoot: string,
    files: ImportFileItem[],
    targetSubdir?: string
  ) => Promise<string[]>;
  pasteClipboardToProject: (
    projectRoot: string,
    targetSubdir?: string
  ) => Promise<ClipboardPasteResult>;
  compile: (req: CompileRequest) => Promise<CompileResult>;
  synctexInverse: (req: SyncTexInverseRequest) => Promise<SyncTexInverseResult>;
  synctexForward: (req: SyncTexForwardRequest) => Promise<SyncTexForwardResult>;
  insertImageAtPdf: (req: InsertImageAtPdfRequest) => Promise<InsertImageAtPdfResult>;
  insertTexBlock: (req: InsertTexBlockRequest) => Promise<InsertTexBlockResult>;
  saveHandwritingDraft: (draftJson: string) => Promise<void>;
  loadHandwritingDraft: () => Promise<string | null>;
  saveHandwritingFont: (req: SaveHandwritingFontRequest) => Promise<SaveHandwritingFontResult>;
  installTexPackage: (packageName: string) => Promise<InstallPackageResult>;
  getPathForFile: (file: File) => string;
}

declare global {
  interface Window {
    api: OverleafApi;
  }
}
