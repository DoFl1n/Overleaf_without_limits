import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import {
  getWindowChromeOptions,
  readClipboardFilePaths,
  shouldQuitOnAllWindowsClosed,
} from './platform';
import { detectToolStatus } from './services/env';
import {
  ensureStarterProject,
  importFilesToProject,
  listProjectFiles,
  safeResolve,
  saveImageToProject,
} from './services/projectService';
import {
  deleteCustomTemplate,
  listAllTemplates,
  saveCustomTemplate,
} from './services/customTemplates';
import {
  createTemplatedProject,
  deleteLibraryProject,
  ensureWorkspaceDir,
  listLibraryProjects,
  openProjectWithMeta,
  renameLibraryProject,
  touchProjectUpdated,
} from './services/projectsLibrary';
import { compileLatexProject, installTexPackage } from './services/latexCompiler';
import { runSyncTexForward, runSyncTexInverse } from './services/synctexService';
import { smartInsertBlockInTex, smartInsertImageInTex } from './services/texInserter';
import { AgentApiServer } from './services/agentApiServer';
import { applyAppUpdate, checkForAppUpdates } from './services/updateService';
import type {
  AgentUiEvent,
  AppUpdateInfo,
  AppUpdateProgress,
  ClipboardPasteResult,
  CompileRequest,
  CreateTemplatedProjectRequest,
  CustomTemplateInput,
  ImportFileItem,
  InsertImageAtPdfRequest,
  InsertImageAtPdfResult,
  InsertTexBlockRequest,
  InsertTexBlockResult,
  SaveHandwritingFontRequest,
  SaveHandwritingFontResult,
  SyncTexForwardRequest,
  SyncTexInverseRequest,
  TexEngine,
} from '../src/types/api';

let mainWindow: BrowserWindow | null = null;
let activeProjectContext: {
  projectRoot: string;
  mainFile: string;
  engine: TexEngine;
} | null = null;
let agentApiServer: AgentApiServer | null = null;
let lastCheckedUpdate: AppUpdateInfo | null = null;

function isAllowedAppNavigation(targetUrl: string): boolean {
  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    try {
      return new URL(targetUrl).origin === new URL(devUrl).origin;
    } catch {
      return false;
    }
  }
  const indexUrl = pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
  return targetUrl === indexUrl || targetUrl.startsWith(`${indexUrl}#`);
}

function createWindow() {
  const iconPath = path.resolve(__dirname, '../assets/AppIcon.png');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'Overleaf Without Limits',
    icon: iconPath,
    ...getWindowChromeOptions(),
    backgroundColor: '#111318',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedAppNavigation(url)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function getProjectsWorkspaceDir(): string {
  return path.join(app.getPath('documents'), 'Overleaf Without Limits');
}

function getMcpServerPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'mcp', 'server.mjs');
  }
  return path.resolve(__dirname, '../mcp/server.mjs');
}

function initAgentApiServer(): AgentApiServer {
  if (!agentApiServer) {
    agentApiServer = new AgentApiServer({
      getUserDataDir: () => app.getPath('userData'),
      getWorkspaceDir: () => getProjectsWorkspaceDir(),
      getMcpServerPath: () => getMcpServerPath(),
      getActiveProject: () => activeProjectContext,
      setActiveProject: (projectRoot, mainFile, engine) => {
        activeProjectContext = { projectRoot, mainFile, engine };
      },
      emitUiEvent: (event: AgentUiEvent) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('agent:event', event);
        }
      },
    });
  }
  return agentApiServer;
}

function registerIpcHandlers() {
  ipcMain.handle('tools:status', () => detectToolStatus());

  ipcMain.handle('update:check', async () => {
    const appRoot = app.getAppPath();
    lastCheckedUpdate = await checkForAppUpdates(app.getVersion(), appRoot, app.isPackaged);
    return lastCheckedUpdate;
  });

  ipcMain.handle('update:apply', async (_e, _clientInfo?: AppUpdateInfo) => {
    const appRoot = app.getAppPath();
    // Always re-use main-process-verified update metadata (never trust arbitrary URLs from renderer)
    const verifiedInfo =
      lastCheckedUpdate ??
      (await checkForAppUpdates(app.getVersion(), appRoot, app.isPackaged));
    lastCheckedUpdate = verifiedInfo;

    const emitProgress = (progress: AppUpdateProgress) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update:progress', progress);
      }
    };

    const result = await applyAppUpdate(verifiedInfo, {
      projectRoot: appRoot,
      isPackaged: app.isPackaged,
      downloadsDir: app.getPath('downloads'),
      tempDir: path.join(app.getPath('temp'), 'overleaf-without-limits-updates'),
      openExternalUrl: async (url) => {
        if (/^https?:\/\//i.test(url)) {
          await shell.openExternal(url);
        }
      },
      openWithOsShell: (filePath) => shell.openPath(filePath),
      onProgress: emitProgress,
    });

    if (result.success && result.willRelaunch) {
      const isWindowsExeInstaller =
        verifiedInfo.installMode === 'auto-installer' &&
        Boolean(result.downloadedPath?.toLowerCase().endsWith('.exe'));
      setTimeout(() => {
        if (!isWindowsExeInstaller) {
          app.relaunch();
        }
        app.quit();
      }, 900);
    }

    return result;
  });

  ipcMain.handle('shell:open-external', async (_e, rawUrl: string) => {
    if (typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl.trim())) {
      await shell.openExternal(rawUrl.trim());
    }
  });

  ipcMain.handle('agent-api:info', () => initAgentApiServer().getInfo());

  ipcMain.handle('agent-api:set-enabled', async (_e, enabled: boolean) => {
    const srv = initAgentApiServer();
    return enabled ? srv.start() : srv.stop();
  });

  ipcMain.handle(
    'agent-api:set-active-project',
    (_e, projectRoot: string, mainFile: string, engine: TexEngine) => {
      activeProjectContext = { projectRoot, mainFile, engine };
    }
  );

  ipcMain.handle('templates:list', () => listAllTemplates(getProjectsWorkspaceDir()));

  ipcMain.handle('templates:save-custom', (_e, input: CustomTemplateInput) =>
    saveCustomTemplate(getProjectsWorkspaceDir(), input)
  );

  ipcMain.handle('templates:delete-custom', (_e, id: string) =>
    deleteCustomTemplate(getProjectsWorkspaceDir(), id)
  );

  ipcMain.handle('templates:pick-preamble-file', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите файл с преамбулой или шаблон LaTeX',
      buttonLabel: 'Загрузить',
      properties: ['openFile'],
      filters: [
        { name: 'LaTeX файлы', extensions: ['tex', 'sty', 'cls', 'txt'] },
        { name: 'Все файлы', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const picked = result.filePaths[0];
    const content = await fs.readFile(picked, 'utf8');
    return {
      fileName: path.basename(picked),
      content,
    };
  });

  ipcMain.handle('library:list', () =>
    listLibraryProjects(app.getPath('userData'), getProjectsWorkspaceDir())
  );

  ipcMain.handle('library:create', (_e, req: CreateTemplatedProjectRequest) =>
    createTemplatedProject(getProjectsWorkspaceDir(), req)
  );

  ipcMain.handle('library:open-path', (_e, projectRoot: string) =>
    openProjectWithMeta(app.getPath('userData'), getProjectsWorkspaceDir(), projectRoot)
  );

  ipcMain.handle('library:rename', (_e, projectRoot: string, newName: string) =>
    renameLibraryProject(projectRoot, newName)
  );

  ipcMain.handle(
    'library:delete',
    (_e, projectRoot: string, deleteFilesOnDisk: boolean) =>
      deleteLibraryProject(
        app.getPath('userData'),
        getProjectsWorkspaceDir(),
        projectRoot,
        deleteFilesOnDisk
      )
  );

  ipcMain.handle('shell:reveal', async (_e, targetPath: string) => {
    if (typeof targetPath !== 'string' || !targetPath.trim()) {
      await shell.openPath(getProjectsWorkspaceDir());
      return;
    }
    const cleanPath = path.resolve(targetPath.trim());
    try {
      const st = await fs.stat(cleanPath);
      // Never execute files or macOS bundles (.app/.bundle/.pkg/.framework) via shell.openPath
      if (st.isDirectory() && !/\.(app|bundle|pkg|framework)$/i.test(cleanPath)) {
        await shell.openPath(cleanPath);
      } else {
        shell.showItemInFolder(cleanPath);
      }
    } catch {
      await shell.openPath(getProjectsWorkspaceDir());
    }
  });

  ipcMain.handle('project:sample', async () => {
    const workspaceDir = await ensureWorkspaceDir(getProjectsWorkspaceDir());
    const lib = await listLibraryProjects(app.getPath('userData'), workspaceDir);
    if (lib.projects.length > 0) {
      return openProjectWithMeta(
        app.getPath('userData'),
        workspaceDir,
        lib.projects[0].rootPath
      );
    }
    return createTemplatedProject(workspaceDir, {
      name: 'Введение в Overleaf Without Limits',
      author: 'Автор',
      templateId: 'modern-notes',
    });
  });

  ipcMain.handle('project:open-dialog', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Открыть папку LaTeX-проекта',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return openProjectWithMeta(
      app.getPath('userData'),
      getProjectsWorkspaceDir(),
      result.filePaths[0]
    );
  });

  ipcMain.handle('project:create-dialog', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите или создайте папку для нового LaTeX-проекта',
      buttonLabel: 'Создать здесь',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const info = await ensureStarterProject(result.filePaths[0]);
    return openProjectWithMeta(
      app.getPath('userData'),
      getProjectsWorkspaceDir(),
      info.rootPath
    );
  });

  ipcMain.handle('fs:list', (_e, projectRoot: string) => listProjectFiles(projectRoot));

  ipcMain.handle('fs:read', async (_e, projectRoot: string, relativePath: string) => {
    const abs = safeResolve(projectRoot, relativePath);
    return fs.readFile(abs, 'utf8');
  });

  ipcMain.handle('fs:read-binary', async (_e, projectRoot: string, relativePath: string) => {
    const abs = safeResolve(projectRoot, relativePath);
    const buf = await fs.readFile(abs);
    return new Uint8Array(buf);
  });

  ipcMain.handle(
    'fs:write',
    async (_e, projectRoot: string, relativePath: string, content: string) => {
      const abs = safeResolve(projectRoot, relativePath);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf8');
      await touchProjectUpdated(projectRoot);
    }
  );

  ipcMain.handle(
    'fs:create',
    async (_e, projectRoot: string, relativePath: string, kind: 'file' | 'directory') => {
      const abs = safeResolve(projectRoot, relativePath);
      if (kind === 'directory') {
        await fs.mkdir(abs, { recursive: true });
      } else {
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, '', { flag: 'wx' });
      }
    }
  );

  ipcMain.handle('fs:delete', async (_e, projectRoot: string, relativePath: string) => {
    const abs = safeResolve(projectRoot, relativePath);
    await fs.rm(abs, { recursive: true, force: true });
  });

  ipcMain.handle(
    'fs:import-dialog',
    async (_e, projectRoot: string, targetSubdir?: string): Promise<string[]> => {
      if (!mainWindow) return [];
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Добавить файлы в проект',
        buttonLabel: 'Добавить',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: 'LaTeX, изображения и шрифты',
            extensions: [
              'tex',
              'bib',
              'sty',
              'cls',
              'png',
              'jpg',
              'jpeg',
              'pdf',
              'svg',
              'webp',
              'gif',
              'eps',
              'ttf',
              'otf',
            ],
          },
          { name: 'Все файлы', extensions: ['*'] },
        ],
      });
      if (result.canceled || result.filePaths.length === 0) return [];
      const items: ImportFileItem[] = result.filePaths.map((p) => ({
        fileName: path.basename(p),
        sourcePath: p,
      }));
      return importFilesToProject(projectRoot, items, targetSubdir);
    }
  );

  ipcMain.handle(
    'fs:import-files',
    async (
      _e,
      projectRoot: string,
      files: ImportFileItem[],
      targetSubdir?: string
    ): Promise<string[]> => {
      return importFilesToProject(projectRoot, files, targetSubdir);
    }
  );

  ipcMain.handle(
    'fs:paste-clipboard',
    async (
      _e,
      projectRoot: string,
      targetSubdir?: string
    ): Promise<ClipboardPasteResult> => {
      // 1. Check for file paths copied in the OS file manager (Finder / Explorer / Linux FM)
      const filePaths = readClipboardFilePaths(clipboard);

      if (filePaths.length > 0) {
        const validItems: ImportFileItem[] = [];
        for (const p of filePaths) {
          try {
            const st = await fs.stat(p);
            if (st.isFile()) {
              validItems.push({ fileName: path.basename(p), sourcePath: p });
            }
          } catch {
            // skip missing or unreadable
          }
        }
        if (validItems.length > 0) {
          const savedPaths = await importFilesToProject(projectRoot, validItems, targetSubdir);
          return { savedPaths, source: 'files' };
        }
      }

      // 2. Fall back to raw clipboard bitmap image (screenshots, browser "Copy Image", Preview, etc.)
      const nativeImg = clipboard.readImage();
      if (!nativeImg.isEmpty()) {
        const pngBuffer = nativeImg.toPNG();
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const rel = await importFilesToProject(
          projectRoot,
          [{ fileName: `pasted_${stamp}.png`, fileBytes: new Uint8Array(pngBuffer) }],
          targetSubdir ?? 'images'
        );
        return { savedPaths: rel, source: 'image' };
      }

      return { savedPaths: [], source: 'none' };
    }
  );

  ipcMain.handle('latex:compile', (_e, req: CompileRequest) => compileLatexProject(req));

  ipcMain.handle('synctex:inverse', (_e, req: SyncTexInverseRequest) =>
    runSyncTexInverse(req)
  );

  ipcMain.handle('synctex:forward', (_e, req: SyncTexForwardRequest) =>
    runSyncTexForward(req)
  );

  ipcMain.handle('latex:install-package', (_e, packageName: string) =>
    installTexPackage(packageName)
  );

  ipcMain.handle(
    'latex:insert-block',
    async (_e, req: InsertTexBlockRequest): Promise<InsertTexBlockResult> => {
      try {
        const targetAbs = safeResolve(req.projectRoot, req.relativePath);
        const existingContent = await fs.readFile(targetAbs, 'utf8');
        const inserted = smartInsertBlockInTex({
          content: existingContent,
          targetLine: req.targetLine,
          snippet: req.snippet,
          requiredPackages: req.requiredPackages,
        });
        await fs.writeFile(targetAbs, inserted.updatedContent, 'utf8');
        await touchProjectUpdated(req.projectRoot);
        return {
          success: true,
          updatedContent: inserted.updatedContent,
          insertedLine: inserted.insertedLine,
          insertedEndLine: inserted.insertedEndLine,
          addedPackages: inserted.addedPackages,
        };
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle('handwriting:save-draft', async (_e, draftJson: string) => {
    const dir = path.join(getProjectsWorkspaceDir(), '.owl-fonts');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'draft.json'), draftJson, 'utf8');
  });

  ipcMain.handle('handwriting:load-draft', async (): Promise<string | null> => {
    try {
      const file = path.join(getProjectsWorkspaceDir(), '.owl-fonts', 'draft.json');
      return await fs.readFile(file, 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'handwriting:save-font',
    async (_e, req: SaveHandwritingFontRequest): Promise<SaveHandwritingFontResult> => {
      try {
        const hasFontExt = /\.(otf|ttf)$/i.test(req.fontName);
        const cleanBase =
          req.fontName
            .replace(/\.(otf|ttf)$/i, '')
            .normalize('NFKD')
            .replace(/[^\w-]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 48) || 'my_handwriting';
        const ext = hasFontExt && /\.ttf$/i.test(req.fontName) ? '.ttf' : '.otf';
        const fileName = `${cleanBase}${ext}`;
        const buf = Buffer.from(req.otfBytes);

        // 1. Save reusable copy in central workspace/.owl-fonts/
        const libFontsDir = path.join(getProjectsWorkspaceDir(), '.owl-fonts');
        await fs.mkdir(libFontsDir, { recursive: true });
        const libraryFontPath = path.join(libFontsDir, fileName);
        await fs.writeFile(libraryFontPath, buf);

        // 2. Optionally create a brand-new Handwritten Notebook project wired to this font
        if (req.createNewNotebookProject || !req.projectRoot) {
          const created = await createTemplatedProject(getProjectsWorkspaceDir(), {
            name: req.projectTitle?.trim() || `Тетрадь (${req.fontName})`,
            author: req.author?.trim() || 'Автор',
            templateId: 'handwritten-notebook',
          });
          const projFontsDir = safeResolve(created.rootPath, 'fonts');
          await fs.mkdir(projFontsDir, { recursive: true });
          await fs.writeFile(path.join(projFontsDir, fileName), buf);

          const mainAbs = safeResolve(created.rootPath, created.mainFile);
          const mainContent = await fs.readFile(mainAbs, 'utf8');
          const updatedMain = mainContent.replace(
            /\\newcommand\{\\CustomHandFont\}\{[^}]*\}/,
            `\\newcommand{\\CustomHandFont}{${fileName}}`
          );
          await fs.writeFile(mainAbs, updatedMain, 'utf8');
          const refreshed = await openProjectWithMeta(
            app.getPath('userData'),
            getProjectsWorkspaceDir(),
            created.rootPath
          );
          return {
            success: true,
            savedRelPath: `fonts/${fileName}`,
            libraryFontPath,
            createdProject: refreshed,
          };
        }

        // 3. Attach font to the currently active project
        const projFontsDir = safeResolve(req.projectRoot, 'fonts');
        await fs.mkdir(projFontsDir, { recursive: true });
        await fs.writeFile(path.join(projFontsDir, fileName), buf);
        const savedRelPath = `fonts/${fileName}`;

        // If main.tex already uses \CustomHandFont, auto-update it!
        let updatedMainTex: string | undefined;
        try {
          const mainFile = activeProjectContext?.mainFile || 'main.tex';
          const mainAbs = safeResolve(req.projectRoot, mainFile);
          const current = await fs.readFile(mainAbs, 'utf8');
          if (/\\newcommand\{\\CustomHandFont\}\{[^}]*\}/.test(current)) {
            updatedMainTex = current.replace(
              /\\newcommand\{\\CustomHandFont\}\{[^}]*\}/,
              `\\newcommand{\\CustomHandFont}{${fileName}}`
            );
            await fs.writeFile(mainAbs, updatedMainTex, 'utf8');
          }
        } catch {
          // active project may not have \CustomHandFont
        }

        await touchProjectUpdated(req.projectRoot);
        return {
          success: true,
          savedRelPath,
          libraryFontPath,
          updatedMainTex,
        };
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );

  ipcMain.handle(
    'latex:insert-image-at-pdf',
    async (_e, req: InsertImageAtPdfRequest): Promise<InsertImageAtPdfResult> => {
      try {
        // 1. Reuse existing project file (dragged from FileTree) or copy external file into images/
        const savedImageRelPath = req.existingRelPath
          ? req.existingRelPath
          : await saveImageToProject(
              req.projectRoot,
              req.fileName,
              req.sourcePath,
              req.fileBytes
            );

        // 2. Resolve drop coordinates on PDF to target .tex file & line via SyncTeX
        const sync = await runSyncTexInverse({
          projectRoot: req.projectRoot,
          mainFile: req.mainFile,
          page: req.page,
          x: req.x,
          y: req.y,
        });

        const targetFile = sync.found && sync.relativeFile ? sync.relativeFile : req.mainFile;
        const targetAbs = safeResolve(req.projectRoot, targetFile);
        const existingContent = await fs.readFile(targetAbs, 'utf8');
        const fallbackLine = existingContent.split(/\r?\n/).length;
        const targetLine = sync.found && sync.line ? sync.line : fallbackLine;

        // 3. Smart insert into the .tex source
        const inserted = smartInsertImageInTex({
          content: existingContent,
          targetLine,
          imageRelPath: savedImageRelPath,
          widthFraction: req.widthFraction ?? 0.8,
          placement: req.placement ?? 'here',
          caption: req.caption,
        });

        await fs.writeFile(targetAbs, inserted.updatedContent, 'utf8');

        return {
          success: true,
          targetFile,
          insertedLine: inserted.insertedLine,
          insertedEndLine: inserted.insertedEndLine,
          savedImageRelPath,
          updatedContent: inserted.updatedContent,
          addedPackages: inserted.addedPackages,
        };
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  );
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (app.isReady()) {
      createWindow();
    }
  });

  app.whenReady().then(async () => {
    if (app.dock) {
      const dockIcon = path.resolve(__dirname, '../assets/AppIcon.png');
      try {
        app.dock.setIcon(dockIcon);
      } catch {
        // ignore if icon unavailable
      }
    }
    registerIpcHandlers();
    createWindow();
    await initAgentApiServer().start().catch((err) => {
      console.error('Failed to start local Agent API server:', err);
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('before-quit', () => {
  agentApiServer?.stop().catch(() => {});
});

app.on('window-all-closed', () => {
  if (shouldQuitOnAllWindowsClosed()) {
    app.quit();
  }
});
