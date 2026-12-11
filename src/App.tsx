import React, { Suspense, lazy, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { Toolbar } from './components/Toolbar';
import { FileTree } from './components/FileTree';
import {
  LatexEditor,
  type JumpRequest,
  type SelectionPlotAction,
} from './components/LatexEditor';
import {
  generateQuickTikzFromSelection,
  type ParsedFunctionSelection,
  type ParsedOdeSelection,
} from './utils/latexFormulaParser';
import {
  PdfViewer,
  type DroppedImagePayload,
  type ForwardSyncHighlight,
} from './components/PdfViewer';
import { LogPanel } from './components/LogPanel';
import type {
  AppUpdateInfo,
  CustomTemplateInput,
  ImportFileItem,
  LibraryProjectItem,
  LogEntry,
  ProjectInfo,
  TemplateDescriptor,
  TexEngine,
  ToolStatus,
} from './types/api';

const ProjectsDashboard = lazy(() =>
  import('./components/ProjectsDashboard').then((m) => ({ default: m.ProjectsDashboard }))
);
const NewProjectModal = lazy(() =>
  import('./components/NewProjectModal').then((m) => ({ default: m.NewProjectModal }))
);
const GraphStudioModal = lazy(() =>
  import('./components/GraphStudioModal').then((m) => ({ default: m.GraphStudioModal }))
);
const OdeVisualizerModal = lazy(() =>
  import('./components/OdeVisualizerModal').then((m) => ({ default: m.OdeVisualizerModal }))
);
const HandwritingFontModal = lazy(() =>
  import('./components/HandwritingFontModal').then((m) => ({ default: m.HandwritingFontModal }))
);
const AgentAccessModal = lazy(() =>
  import('./components/AgentAccessModal').then((m) => ({ default: m.AgentAccessModal }))
);
const UpdateModal = lazy(() =>
  import('./components/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp']);

function isImagePath(relPath: string | null): boolean {
  if (!relPath) return false;
  const dot = relPath.lastIndexOf('.');
  if (dot === -1) return false;
  return IMAGE_EXTS.has(relPath.slice(dot).toLowerCase());
}

export default function App() {
  const [toolStatus, setToolStatus] = useState<ToolStatus | null>(null);
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileBuffers, setFileBuffers] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Set<string>>(() => new Set());
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [engine, setEngine] = useState<TexEngine>('pdflatex');
  const [autoCompile, setAutoCompile] = useState<boolean>(true);
  const [autoInstallPackages, setAutoInstallPackages] = useState<boolean>(false);

  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [isInsertingImage, setIsInsertingImage] = useState<boolean>(false);
  const [pdfData, setPdfData] = useState<Uint8Array | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [rawLog, setRawLog] = useState<string>('');
  const [missingPackages, setMissingPackages] = useState<string[]>([]);
  const [lastCompileSuccess, setLastCompileSuccess] = useState<boolean | null>(null);
  const [lastCompileDurationMs, setLastCompileDurationMs] = useState<number | null>(null);

  const [installingPackage, setInstallingPackage] = useState<string | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [logsOpen, setLogsOpen] = useState<boolean>(false);
  const [showDashboard, setShowDashboard] = useState<boolean>(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState<boolean>(false);
  const [showGraphStudio, setShowGraphStudio] = useState<boolean>(false);
  const [showOdeVisualizer, setShowOdeVisualizer] = useState<boolean>(false);
  const [showHandwritingStudio, setShowHandwritingStudio] = useState<boolean>(false);
  const [prefillFormula, setPrefillFormula] = useState<ParsedFunctionSelection | null>(null);
  const [prefillOde, setPrefillOde] = useState<ParsedOdeSelection | null>(null);
  const [studioInsertLineOverride, setStudioInsertLineOverride] = useState<number | null>(null);
  const [showAgentAccess, setShowAgentAccess] = useState<boolean>(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState<boolean>(false);
  const [templates, setTemplates] = useState<TemplateDescriptor[]>([]);
  const [workspaceDir, setWorkspaceDir] = useState<string>('');
  const [libraryProjects, setLibraryProjects] = useState<LibraryProjectItem[]>([]);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);
  const [toast, setToast] = useState<string | null>(null);

  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const [forwardSync, setForwardSync] = useState<ForwardSyncHighlight | null>(null);

  const cursorPosRef = useRef<{ line: number; column: number }>({ line: 1, column: 0 });
  const autoCompileTimerRef = useRef<number | null>(null);
  const projectSessionRef = useRef<number>(0);
  const compileSeqRef = useRef<number>(0);
  const openFileSeqRef = useRef<number>(0);
  const deletedFilesRef = useRef<Set<string>>(new Set());
  const lastPasteAtRef = useRef<number>(0);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const isResizingRef = useRef<boolean>(false);
  const buffersRef = useRef(fileBuffers);
  const dirtyRef = useRef(dirtyFiles);
  const projectRef = useRef(project);

  buffersRef.current = fileBuffers;
  dirtyRef.current = dirtyFiles;
  projectRef.current = project;

  const cancelAutoCompileTimer = useCallback(() => {
    if (autoCompileTimerRef.current !== null) {
      window.clearTimeout(autoCompileTimerRef.current);
      autoCompileTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const openFile = useCallback(
    async (projectRoot: string, relPath: string) => {
      const mySession = projectSessionRef.current;
      const myOpenSeq = ++openFileSeqRef.current;
      setActiveFile(relPath);
      if (isImagePath(relPath)) {
        // Clear previous preview immediately so stale image is never shown while loading
        setImagePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        try {
          const bytes = await window.api.readBinaryFile(projectRoot, relPath);
          if (
            projectSessionRef.current !== mySession ||
            openFileSeqRef.current !== myOpenSeq
          ) {
            return;
          }
          const ext = relPath.slice(relPath.lastIndexOf('.') + 1).toLowerCase();
          const mime =
            ext === 'svg'
              ? 'image/svg+xml'
              : ext === 'jpg'
                ? 'image/jpeg'
                : `image/${ext}`;
          const blob = new Blob([new Uint8Array(bytes)], { type: mime });
          const url = URL.createObjectURL(blob);
          setImagePreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return url;
          });
        } catch {
          if (
            projectSessionRef.current === mySession &&
            openFileSeqRef.current === myOpenSeq
          ) {
            setImagePreviewUrl(null);
          }
        }
        return;
      }

      if (buffersRef.current[relPath] === undefined) {
        const text = await window.api.readFile(projectRoot, relPath);
        if (projectSessionRef.current !== mySession || deletedFilesRef.current.has(relPath)) {
          return;
        }
        setFileBuffers((prev) => {
          if (prev[relPath] !== undefined) return prev;
          return { ...prev, [relPath]: text };
        });
      }
    },
    []
  );

  const saveAllDirty = useCallback(async (proj: ProjectInfo) => {
    const mySession = projectSessionRef.current;
    const snapshots: Array<{ rel: string; content: string }> = [];
    for (const rel of dirtyRef.current) {
      if (deletedFilesRef.current.has(rel)) continue;
      const content = buffersRef.current[rel];
      if (content !== undefined) {
        snapshots.push({ rel, content });
      }
    }
    if (snapshots.length === 0) return;

    await Promise.all(
      snapshots.map(async ({ rel, content }) => {
        if (projectSessionRef.current !== mySession || deletedFilesRef.current.has(rel)) return;
        await window.api.writeFile(proj.rootPath, rel, content);
        if (projectSessionRef.current !== mySession) return;
        // Clear dirty flag ONLY if buffer has not been modified again while writeFile was in flight
        if (buffersRef.current[rel] === content || deletedFilesRef.current.has(rel)) {
          setDirtyFiles((prev) => {
            if (!prev.has(rel)) return prev;
            const next = new Set(prev);
            next.delete(rel);
            return next;
          });
        }
      })
    );
  }, []);

  const runCompile = useCallback(
    async (targetProject?: ProjectInfo, overrideEngine?: TexEngine) => {
      const proj = targetProject ?? projectRef.current;
      if (!proj) return;

      cancelAutoCompileTimer();
      const mySession = projectSessionRef.current;
      const myCompileSeq = ++compileSeqRef.current;

      await saveAllDirty(proj);
      if (projectSessionRef.current !== mySession || compileSeqRef.current !== myCompileSeq) {
        return;
      }

      setIsCompiling(true);
      try {
        const requestedEngine = overrideEngine ?? engine;
        const res = await window.api.compile({
          projectRoot: proj.rootPath,
          mainFile: proj.mainFile,
          engine: requestedEngine,
          autoInstallPackages,
        });
        // Discard stale compile results if user switched projects or started a newer compile
        if (projectSessionRef.current !== mySession || compileSeqRef.current !== myCompileSeq) {
          return;
        }
        if (res.engine && res.engine !== requestedEngine) {
          setEngine(res.engine);
          showToast(
            `Стиль требует ${res.engine === 'lualatex' ? 'LuaLaTeX' : 'XeLaTeX'} — движок переключён автоматически`
          );
        }
        setLogs(res.logs);
        setRawLog(res.rawLog);
        setMissingPackages(res.missingPackages);
        setLastCompileSuccess(res.success);
        setLastCompileDurationMs(res.durationMs);
        if (res.pdfData && res.pdfData.byteLength > 0) {
          setPdfData(new Uint8Array(res.pdfData));
        }
        if (!res.success) {
          setLogsOpen(true);
        }
        if (res.installedPackages && res.installedPackages.length > 0) {
          showToast(`Установлены пакеты: ${res.installedPackages.join(', ')}`);
        }
      } finally {
        if (projectSessionRef.current === mySession && compileSeqRef.current === myCompileSeq) {
          setIsCompiling(false);
        }
      }
    },
    [engine, autoInstallPackages, cancelAutoCompileTimer, saveAllDirty, showToast]
  );

  const refreshLibrary = useCallback(async () => {
    const snap = await window.api.listLibraryProjects();
    setWorkspaceDir(snap.workspaceDir);
    setLibraryProjects(snap.projects);
  }, []);

  const loadProject = useCallback(
    async (info: ProjectInfo) => {
      cancelAutoCompileTimer();
      const mySession = ++projectSessionRef.current;
      compileSeqRef.current++;
      openFileSeqRef.current++;
      deletedFilesRef.current.clear();

      const targetEngine = info.engine ?? engine;
      if (info.engine) setEngine(info.engine);
      projectRef.current = info;
      setProject(info);
      setShowDashboard(false);
      setIsCompiling(false);
      setFileBuffers({});
      buffersRef.current = {};
      setDirtyFiles(new Set());
      dirtyRef.current = new Set();
      setImagePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPdfData(null);
      setLogs([]);
      setRawLog('');
      setMissingPackages([]);
      setLastCompileSuccess(null);
      setLastCompileDurationMs(null);

      if (info.mainFile) {
        try {
          const text = await window.api.readFile(info.rootPath, info.mainFile);
          if (projectSessionRef.current !== mySession) return;
          setFileBuffers({ [info.mainFile]: text });
          setActiveFile(info.mainFile);
          buffersRef.current = { [info.mainFile]: text };
        } catch {
          if (projectSessionRef.current !== mySession) return;
          setActiveFile(null);
        }
      }
      refreshLibrary().catch(() => {});
      if (projectSessionRef.current !== mySession) return;
      await runCompile(info, targetEngine);
    },
    [cancelAutoCompileTimer, engine, refreshLibrary, runCompile]
  );

  // Sync active project context to Electron main so local AI agents know what is currently open
  useEffect(() => {
    if (!project) return;
    window.api.setActiveProjectContext(project.rootPath, project.mainFile, engine).catch(() => {});
  }, [project, engine]);

  // Subscribe to live events pushed from the local AI Agent HTTP API / MCP server
  useEffect(() => {
    const refreshActiveFiles = async () => {
      const proj = projectRef.current;
      if (!proj) return;
      const files = await window.api.listProjectFiles(proj.rootPath);
      setProject((prev) => (prev ? { ...prev, files } : prev));
    };

    const unsubscribe = window.api.onAgentEvent(async (evt) => {
      if (evt.message) showToast(evt.message);

      if (evt.type === 'project-opened' && evt.project) {
        await loadProject(evt.project);
        return;
      }

      if (evt.type === 'templates-updated') {
        const updated = await window.api.getTemplates();
        setTemplates(updated);
        return;
      }

      if (evt.type === 'files-changed') {
        if (evt.projectRoot && projectRef.current?.rootPath !== evt.projectRoot) return;
        await refreshActiveFiles();
        return;
      }

      if (evt.type === 'file-updated' && evt.relativePath && evt.content !== undefined) {
        if (evt.projectRoot && projectRef.current?.rootPath !== evt.projectRoot) return;
        deletedFilesRef.current.delete(evt.relativePath);
        setFileBuffers((prev) => ({ ...prev, [evt.relativePath!]: evt.content! }));
        buffersRef.current = { ...buffersRef.current, [evt.relativePath!]: evt.content! };
        setDirtyFiles((prev) => {
          const next = new Set(prev);
          next.delete(evt.relativePath!);
          return next;
        });
        setActiveFile(evt.relativePath);
        setShowDashboard(false);
        if (evt.insertedLine) {
          setJumpRequest({
            line: evt.insertedLine,
            endLine: evt.insertedEndLine,
            nonce: Date.now(),
          });
        }
        await refreshActiveFiles();
        return;
      }

      if (evt.type === 'compiled' && evt.compileResult) {
        if (evt.projectRoot && projectRef.current?.rootPath !== evt.projectRoot) return;
        const res = evt.compileResult;
        setLogs(res.logs);
        setRawLog(res.rawLog);
        setMissingPackages(res.missingPackages);
        setLastCompileSuccess(res.success);
        setLastCompileDurationMs(res.durationMs);
        if (res.pdfData && res.pdfData.byteLength > 0) {
          setPdfData(new Uint8Array(res.pdfData));
        }
        if (!res.success) setLogsOpen(true);
      }
    });
    return unsubscribe;
  }, [loadProject, showToast]);

  // Boot: check tools, load templates + projects library, open most recent or starter project
  useEffect(() => {
    (async () => {
      const [status, tplList] = await Promise.all([
        window.api.getToolStatus(),
        window.api.getTemplates(),
      ]);
      setToolStatus(status);
      setTemplates(tplList);
      const starter = await window.api.getSampleProject();
      await loadProject(starter);
      await refreshLibrary();
    })();
  }, []);

  // Quietly check GitHub Releases for app updates 3 seconds after startup
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.api
        .checkForUpdates()
        .then((info) => {
          setUpdateInfo(info);
        })
        .catch(() => {});
    }, 3000);
    return () => window.clearTimeout(timer);
  }, []);

  // Cleanup Blob URLs and pending timers on unmount
  useEffect(() => {
    return () => {
      if (autoCompileTimerRef.current) {
        window.clearTimeout(autoCompileTimerRef.current);
      }
      setImagePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  // Resizable split pane pointer handling
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizingRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / rect.width;
      setSplitRatio(Math.max(0.25, Math.min(0.75, ratio)));
    };
    const onUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const handleEditorChange = useCallback(
    (nextContent: string) => {
      if (!activeFile) return;
      deletedFilesRef.current.delete(activeFile);
      buffersRef.current = { ...buffersRef.current, [activeFile]: nextContent };
      setFileBuffers((prev) => ({ ...prev, [activeFile]: nextContent }));
      setDirtyFiles((prev) => {
        if (prev.has(activeFile)) return prev;
        const next = new Set(prev);
        next.add(activeFile);
        return next;
      });

      if (autoCompile) {
        cancelAutoCompileTimer();
        const armedSession = projectSessionRef.current;
        autoCompileTimerRef.current = window.setTimeout(() => {
          autoCompileTimerRef.current = null;
          if (projectSessionRef.current !== armedSession) return;
          runCompile();
        }, 1200);
      }
    },
    [activeFile, autoCompile, cancelAutoCompileTimer, runCompile]
  );

  const handleInverseSync = useCallback(
    async (page: number, x: number, y: number) => {
      const proj = projectRef.current;
      if (!proj) return;
      const mySession = projectSessionRef.current;
      const res = await window.api.synctexInverse({
        projectRoot: proj.rootPath,
        mainFile: proj.mainFile,
        page,
        x,
        y,
      });
      if (projectSessionRef.current !== mySession) return;
      if (!res.found || !res.relativeFile || !res.line) {
        showToast('SyncTeX: не удалось найти соответствующую строку');
        return;
      }
      await openFile(proj.rootPath, res.relativeFile);
      if (projectSessionRef.current !== mySession) return;
      setJumpRequest({ line: res.line, nonce: Date.now() });
    },
    [openFile, showToast]
  );

  const handleForwardSync = useCallback(
    async (line?: number, column?: number) => {
      const proj = projectRef.current;
      if (!proj || !activeFile || isImagePath(activeFile)) return;
      const mySession = projectSessionRef.current;
      const targetLine = line ?? cursorPosRef.current.line;
      const targetCol = column ?? cursorPosRef.current.column;

      const res = await window.api.synctexForward({
        projectRoot: proj.rootPath,
        mainFile: proj.mainFile,
        sourceFile: activeFile,
        line: targetLine,
        column: targetCol,
      });
      if (projectSessionRef.current !== mySession) return;
      if (res.found && res.boxes.length > 0) {
        setForwardSync({ boxes: res.boxes, nonce: Date.now() });
      } else {
        showToast('SyncTeX: сначала скомпилируйте документ');
      }
    },
    [activeFile, showToast]
  );

  const handleDropImageOnPdf = useCallback(
    async (payload: DroppedImagePayload) => {
      const proj = projectRef.current;
      if (!proj) return;
      const mySession = projectSessionRef.current;

      // Save pending edits first so line numbers match disk
      await saveAllDirty(proj);
      if (projectSessionRef.current !== mySession) return;
      setIsInsertingImage(true);
      try {
        const res = await window.api.insertImageAtPdf({
          projectRoot: proj.rootPath,
          mainFile: proj.mainFile,
          page: payload.page,
          x: payload.x,
          y: payload.y,
          fileName: payload.fileName,
          existingRelPath: payload.existingRelPath,
          sourcePath: payload.sourcePath,
          fileBytes: payload.fileBytes,
          widthFraction: payload.widthFraction,
          placement: payload.placement,
        });
        if (projectSessionRef.current !== mySession) return;

        if (!res.success || !res.targetFile || !res.updatedContent) {
          showToast(`Не удалось вставить изображение: ${res.error || 'ошибка'}`);
          return;
        }

        // Update file tree (new images/... file) and editor buffer immediately
        const updatedFiles = await window.api.listProjectFiles(proj.rootPath);
        if (projectSessionRef.current !== mySession) return;
        setProject((prev) => (prev ? { ...prev, files: updatedFiles } : prev));
        setFileBuffers((prev) => ({ ...prev, [res.targetFile!]: res.updatedContent! }));
        buffersRef.current = { ...buffersRef.current, [res.targetFile!]: res.updatedContent! };
        setActiveFile(res.targetFile);

        if (res.insertedLine) {
          setJumpRequest({
            line: res.insertedLine,
            endLine: res.insertedEndLine,
            nonce: Date.now(),
          });
        }

        const extraPkgNote =
          res.addedPackages && res.addedPackages.length > 0
            ? ` (+${res.addedPackages.join(', ')})`
            : '';
        showToast(
          `Вставлено ${res.savedImageRelPath} в ${res.targetFile}:${res.insertedLine}${extraPkgNote}`
        );

        await runCompile();
      } finally {
        if (projectSessionRef.current === mySession) {
          setIsInsertingImage(false);
        }
      }
    },
    [saveAllDirty, runCompile, showToast]
  );

  const handleInstallPackage = async (pkg: string) => {
    setInstallingPackage(pkg);
    setInstallMessage(null);
    try {
      const res = await window.api.installTexPackage(pkg);
      if (res.success) {
        setInstallMessage(`Пакет ${pkg} установлен! Пересобираем...`);
        await runCompile();
      } else if (res.needsElevation) {
        setInstallMessage(
          `Нужны права администратора: выполните в терминале «sudo tlmgr install ${pkg}»`
        );
      } else {
        setInstallMessage(`Ошибка tlmgr: ${res.output.slice(0, 140)}`);
      }
    } finally {
      setInstallingPackage(null);
    }
  };

  const handleOpenProject = async () => {
    const info = await window.api.openProjectDialog();
    if (info) await loadProject(info);
  };

  const handleOpenProjectAtPath = async (rootPath: string) => {
    const info = await window.api.openProjectAtPath(rootPath);
    await loadProject(info);
  };

  const handleCreateProject = () => {
    setShowNewProjectModal(true);
  };

  const handleCreateTemplatedProject = async (
    name: string,
    author: string,
    templateId: string
  ) => {
    const info = await window.api.createTemplatedProject({
      name,
      author,
      templateId,
    });
    await loadProject(info);
    showToast(`Создан проект «${info.name}»`);
  };

  const handleSaveCustomTemplate = async (input: CustomTemplateInput) => {
    const saved = await window.api.saveCustomTemplate(input);
    const updated = await window.api.getTemplates();
    setTemplates(updated);
    showToast(`Стиль «${saved.name}» сохранён`);
    return saved;
  };

  const handleDeleteCustomTemplate = async (id: string) => {
    await window.api.deleteCustomTemplate(id);
    const updated = await window.api.getTemplates();
    setTemplates(updated);
    showToast('Пользовательский стиль удалён');
  };

  const handleInsertTikzFromStudio = async (
    tikzCode: string,
    requiredPackages: string[],
    overrideLine?: number
  ) => {
    const proj = projectRef.current;
    if (!proj) return;
    const mySession = projectSessionRef.current;
    const targetFile =
      activeFile && activeFile.endsWith('.tex') ? activeFile : proj.mainFile;
    await saveAllDirty(proj);
    if (projectSessionRef.current !== mySession) return;
    const targetLine = overrideLine ?? studioInsertLineOverride ?? cursorPosRef.current.line;
    setStudioInsertLineOverride(null);
    const res = await window.api.insertTexBlock({
      projectRoot: proj.rootPath,
      relativePath: targetFile,
      targetLine,
      snippet: tikzCode,
      requiredPackages,
    });
    if (projectSessionRef.current !== mySession) return;
    if (!res.success || !res.updatedContent) {
      showToast(`Ошибка вставки графика: ${res.error || 'неизвестная ошибка'}`);
      return;
    }
    setFileBuffers((prev) => ({ ...prev, [targetFile]: res.updatedContent! }));
    buffersRef.current = { ...buffersRef.current, [targetFile]: res.updatedContent! };
    setActiveFile(targetFile);
    setShowDashboard(false);
    if (res.insertedLine) {
      setJumpRequest({
        line: res.insertedLine,
        endLine: res.insertedEndLine,
        nonce: Date.now(),
      });
    }
    const pkgNote =
      res.addedPackages && res.addedPackages.length > 0
        ? ` (+${res.addedPackages.join(', ')})`
        : '';
    showToast(`График TikZ вставлен в ${targetFile}:${res.insertedLine}${pkgNote}`);
    await runCompile();
  };

  const handleQuickPlotSelection = async (action: SelectionPlotAction) => {
    const tikz = generateQuickTikzFromSelection(action.parsed);
    await handleInsertTikzFromStudio(tikz, ['tikz', 'float'], action.endLine);
  };

  const handleOpenStudioWithSelection = (action: SelectionPlotAction) => {
    setStudioInsertLineOverride(action.endLine);
    if (action.parsed.kind === 'ode') {
      setPrefillOde(action.parsed);
      setShowOdeVisualizer(true);
    } else {
      setPrefillFormula(action.parsed);
      setShowGraphStudio(true);
    }
  };

  const handleApplyHandwritingFont = async (fontName: string, otfBytes: Uint8Array) => {
    const proj = projectRef.current;
    if (!proj) return;
    await saveAllDirty(proj);
    const res = await window.api.saveHandwritingFont({
      projectRoot: proj.rootPath,
      fontName,
      otfBytes,
      createNewNotebookProject: false,
    });
    if (!res.success) {
      showToast(`Ошибка сохранения шрифта: ${res.error || 'ошибка'}`);
      return;
    }
    await handleRefreshFiles();
    if (res.updatedMainTex) {
      setFileBuffers((prev) => ({ ...prev, [proj.mainFile]: res.updatedMainTex! }));
      buffersRef.current = { ...buffersRef.current, [proj.mainFile]: res.updatedMainTex! };
      setEngine('lualatex');
      showToast(`Шрифт ${res.savedRelPath} подключён! Компилируем LuaLaTeX...`);
      await runCompile(proj, 'lualatex');
    } else {
      showToast(`Шрифт сохранён в ${res.savedRelPath}`);
    }
  };

  const handleCreateNotebookWithFont = async (fontName: string, otfBytes: Uint8Array) => {
    const res = await window.api.saveHandwritingFont({
      fontName,
      otfBytes,
      createNewNotebookProject: true,
      projectTitle: `Тетрадь (${fontName})`,
      author: localStorage.getItem('owl:author') || 'Автор',
    });
    if (!res.success || !res.createdProject) {
      showToast(`Ошибка создания тетради: ${res.error || 'ошибка'}`);
      return;
    }
    await loadProject(res.createdProject);
    showToast(`Создана рукописная тетрадь с вашим шрифтом ${res.savedRelPath}!`);
  };

  const handleRenameLibraryProject = async (rootPath: string, newName: string) => {
    await window.api.renameLibraryProject(rootPath, newName);
    if (project?.rootPath === rootPath) {
      setProject((prev) => (prev ? { ...prev, name: newName } : prev));
    }
    await refreshLibrary();
    showToast(`Переименовано в «${newName}»`);
  };

  const handleDeleteLibraryProject = async (item: LibraryProjectItem) => {
    const promptMsg = item.isManaged
      ? `Удалить проект «${item.name}» и его папку с диска? Это действие необратимо.`
      : `Убрать «${item.name}» из списка проектов? (Файлы на диске останутся нетронутыми.)`;
    if (!confirm(promptMsg)) return;
    await window.api.deleteLibraryProject(item.rootPath, item.isManaged);
    if (project?.rootPath === item.rootPath) {
      cancelAutoCompileTimer();
      projectSessionRef.current++;
      compileSeqRef.current++;
      openFileSeqRef.current++;
      deletedFilesRef.current.clear();
      projectRef.current = null;
      setProject(null);
      setActiveFile(null);
      setFileBuffers({});
      buffersRef.current = {};
      setDirtyFiles(new Set());
      dirtyRef.current = new Set();
      setIsCompiling(false);
      setPdfData(null);
      setShowDashboard(true);
    }
    await refreshLibrary();
    showToast(item.isManaged ? `Проект «${item.name}» удалён` : `Проект убран из списка`);
  };

  const handleRefreshFiles = useCallback(async () => {
    const proj = projectRef.current;
    if (!proj) return;
    const files = await window.api.listProjectFiles(proj.rootPath);
    setProject((prev) => (prev ? { ...prev, files } : prev));
  }, []);

  const handleImportFromDevice = useCallback(
    async (targetSubdir?: string) => {
      const proj = projectRef.current;
      if (!proj) return;
      const saved = await window.api.importFilesDialog(proj.rootPath, targetSubdir);
      if (saved.length === 0) return;
      await handleRefreshFiles();
      showToast(
        saved.length === 1
          ? `Файл добавлен: ${saved[0]}`
          : `Добавлено файлов: ${saved.length}`
      );
    },
    [handleRefreshFiles, showToast]
  );

  const handleImportDroppedFiles = useCallback(
    async (items: ImportFileItem[], targetSubdir?: string) => {
      const proj = projectRef.current;
      if (!proj || items.length === 0) return;
      const saved = await window.api.importFiles(proj.rootPath, items, targetSubdir);
      if (saved.length === 0) return;
      await handleRefreshFiles();
      showToast(
        saved.length === 1
          ? `Файл добавлен: ${saved[0]}`
          : `Добавлено файлов: ${saved.length}`
      );
    },
    [handleRefreshFiles, showToast]
  );

  const handlePasteFromClipboard = useCallback(
    async (targetSubdir?: string) => {
      const now = Date.now();
      if (now - lastPasteAtRef.current < 250) return;
      lastPasteAtRef.current = now;

      const proj = projectRef.current;
      if (!proj) return;
      const res = await window.api.pasteClipboardToProject(proj.rootPath, targetSubdir);
      if (res.savedPaths.length === 0) {
        showToast('В буфере обмена нет изображения или файла');
        return;
      }
      await handleRefreshFiles();
      showToast(
        res.savedPaths.length === 1
          ? `Вставлено в проект: ${res.savedPaths[0]}`
          : `Вставлено файлов: ${res.savedPaths.length}`
      );
    },
    [handleRefreshFiles, showToast]
  );

  // Global Cmd+V support for pasting screenshots, copied images, or Finder-copied files into project
  useEffect(() => {
    const isEditableElement = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
      return Boolean(target.closest('.cm-editor'));
    };

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      const dt = e.clipboardData;
      const hasFiles = Boolean(dt && dt.files && dt.files.length > 0);
      const hasImageItem = Boolean(
        dt &&
          Array.from(dt.items || []).some(
            (item) => item.kind === 'file' && item.type.startsWith('image/')
          )
      );

      if (hasFiles || hasImageItem) {
        e.preventDefault();
        e.stopPropagation();
        handlePasteFromClipboard();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'v') return;
      // Inside text editor or input, let the paste event above distinguish text vs image/file
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      handlePasteFromClipboard();
    };

    window.addEventListener('paste', onPaste, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handlePasteFromClipboard]);

  // Prevent external files dropped outside FileTree/PdfViewer from navigating away from the app
  useEffect(() => {
    const preventFileNav = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventFileNav);
    window.addEventListener('drop', preventFileNav);
    return () => {
      window.removeEventListener('dragover', preventFileNav);
      window.removeEventListener('drop', preventFileNav);
    };
  }, []);

  const handleCreateFile = async (relPath: string, kind: 'file' | 'directory') => {
    if (!project) return;
    deletedFilesRef.current.delete(relPath);
    await window.api.createFile(project.rootPath, relPath, kind);
    await handleRefreshFiles();
    if (kind === 'file') {
      await openFile(project.rootPath, relPath);
    }
  };

  const handleDeleteFile = async (relPath: string) => {
    if (!project) return;
    // Mark deleted & purge dirty/buffer entries BEFORE awaiting disk delete
    // so an in-flight or subsequent saveAllDirty can never resurrect the file!
    deletedFilesRef.current.add(relPath);
    if (dirtyRef.current.has(relPath)) {
      const nextDirty = new Set(dirtyRef.current);
      nextDirty.delete(relPath);
      dirtyRef.current = nextDirty;
      setDirtyFiles(nextDirty);
    }
    if (buffersRef.current[relPath] !== undefined) {
      const nextBuffers = { ...buffersRef.current };
      delete nextBuffers[relPath];
      buffersRef.current = nextBuffers;
      setFileBuffers(nextBuffers);
    }
    await window.api.deleteFile(project.rootPath, relPath);
    if (activeFile === relPath) setActiveFile(null);
    await handleRefreshFiles();
  };

  const handleDownloadPdf = useCallback(() => {
    if (!pdfData || !project) return;
    const blob = new Blob([new Uint8Array(pdfData)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.mainFile.replace(/\.tex$/i, '')}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  }, [pdfData, project]);

  const handleEngineChange = useCallback(
    (next: TexEngine) => {
      setEngine(next);
      const proj = projectRef.current;
      if (proj) runCompile(proj, next);
    },
    [runCompile]
  );
  const handleToggleAutoCompile = useCallback(() => setAutoCompile((v) => !v), []);
  const handleToggleAutoInstall = useCallback(() => setAutoInstallPackages((v) => !v), []);
  const handleToggleSidebar = useCallback(() => setSidebarOpen((v) => !v), []);
  const handleToggleDashboard = useCallback(() => {
    setShowDashboard((v) => {
      const next = !v;
      if (next) refreshLibrary();
      return next;
    });
  }, [refreshLibrary]);
  const handleToggleLogs = useCallback(() => setLogsOpen((v) => !v), []);
  const handleToolbarCompile = useCallback(() => {
    runCompile();
  }, [runCompile]);
  const handleToolbarForwardSync = useCallback(() => {
    handleForwardSync();
  }, [handleForwardSync]);
  const handleOpenGraphStudio = useCallback(() => {
    setPrefillFormula(null);
    setStudioInsertLineOverride(null);
    setShowGraphStudio(true);
  }, []);
  const handleOpenOdeVisualizer = useCallback(() => {
    setPrefillOde(null);
    setStudioInsertLineOverride(null);
    setShowOdeVisualizer(true);
  }, []);
  const handleOpenHandwritingStudio = useCallback(() => setShowHandwritingStudio(true), []);
  const handleOpenAgentAccess = useCallback(() => setShowAgentAccess(true), []);
  const handleOpenUpdateModal = useCallback(() => setShowUpdateModal(true), []);
  const handleSelectFile = useCallback(
    (rel: string) => {
      const proj = projectRef.current;
      if (proj) openFile(proj.rootPath, rel);
    },
    [openFile]
  );
  const handleSetMainFile = useCallback(
    (rel: string) => {
      const proj = projectRef.current;
      if (!proj) return;
      const updated = { ...proj, mainFile: rel };
      setProject(updated);
      runCompile(updated);
    },
    [runCompile]
  );
  const handleCursorLineChange = useCallback((line: number, col: number) => {
    cursorPosRef.current = { line, column: col };
  }, []);
  const handleEditorForwardSync = useCallback(
    (line: number, col: number) => handleForwardSync(line, col),
    [handleForwardSync]
  );

  const handleJumpFromLog = useCallback(
    async (file: string | undefined, line: number) => {
      const proj = projectRef.current;
      if (!proj) return;
      const target = file || proj.mainFile;
      await openFile(proj.rootPath, target);
      setJumpRequest({ line, nonce: Date.now() });
    },
    [openFile]
  );

  const { errorCount, warningCount } = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const entry of logs) {
      if (entry.severity === 'error') errors++;
      else warnings++;
    }
    return { errorCount: errors, warningCount: warnings };
  }, [logs]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#111318] text-slate-200 overflow-hidden">
      <Toolbar
        projectName={project?.name ?? 'Загрузка...'}
        mainFile={project?.mainFile ?? 'main.tex'}
        engine={engine}
        onEngineChange={handleEngineChange}
        autoCompile={autoCompile}
        onToggleAutoCompile={handleToggleAutoCompile}
        autoInstallPackages={autoInstallPackages}
        onToggleAutoInstall={handleToggleAutoInstall}
        isCompiling={isCompiling}
        lastCompileSuccess={lastCompileSuccess}
        lastCompileDurationMs={lastCompileDurationMs}
        errorCount={errorCount}
        warningCount={warningCount}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={handleToggleSidebar}
        showDashboard={showDashboard}
        onToggleDashboard={handleToggleDashboard}
        logsOpen={logsOpen}
        onToggleLogs={handleToggleLogs}
        onCompile={handleToolbarCompile}
        onForwardSync={handleToolbarForwardSync}
        onOpenProject={handleOpenProject}
        onCreateProject={handleCreateProject}
        onOpenGraphStudio={handleOpenGraphStudio}
        onOpenOdeVisualizer={handleOpenOdeVisualizer}
        onOpenHandwritingStudio={handleOpenHandwritingStudio}
        onOpenAgentAccess={handleOpenAgentAccess}
        updateInfo={updateInfo}
        onOpenUpdateModal={handleOpenUpdateModal}
        onDownloadPdf={handleDownloadPdf}
        hasPdf={Boolean(pdfData)}
        toolStatus={toolStatus}
      />

      {showDashboard ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              Загрузка библиотеки проектов...
            </div>
          }
        >
          <ProjectsDashboard
            workspaceDir={workspaceDir}
            projects={libraryProjects}
            currentProjectRoot={project?.rootPath ?? null}
            onOpenProject={handleOpenProjectAtPath}
            onNewProject={() => setShowNewProjectModal(true)}
            onOpenExternalFolder={handleOpenProject}
            onRenameProject={handleRenameLibraryProject}
            onDeleteProject={handleDeleteLibraryProject}
            onRevealInFinder={(target) => window.api.revealInFinder(target)}
            onBackToEditor={() => setShowDashboard(false)}
          />
        </Suspense>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {sidebarOpen && project && (
            <FileTree
              files={project.files}
              activeFile={activeFile}
              mainFile={project.mainFile}
              dirtyFiles={dirtyFiles}
              onSelectFile={handleSelectFile}
              onSetMainFile={handleSetMainFile}
              onCreateFile={handleCreateFile}
              onDeleteFile={handleDeleteFile}
              onImportFromDevice={handleImportFromDevice}
              onImportDroppedFiles={handleImportDroppedFiles}
              onPasteFromClipboard={handlePasteFromClipboard}
              onRefresh={handleRefreshFiles}
            />
          )}

          {/* Split Editor + PDF container */}
          <div ref={splitContainerRef} className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
            {/* Left pane: Editor + optional Log drawer */}
            <div
              style={{ width: `${splitRatio * 100}%` }}
              className="flex flex-col min-w-[260px] h-full overflow-hidden"
            >
              <div className="flex-1 min-h-0 overflow-hidden">
                {!activeFile ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    Выберите файл в дереве проекта слева
                  </div>
                ) : isImagePath(activeFile) ? (
                  <div className="h-full flex flex-col items-center justify-center p-6 bg-[#111318] gap-3">
                    <span className="text-xs font-mono text-slate-400">{activeFile}</span>
                    {imagePreviewUrl && (
                      <img
                        src={imagePreviewUrl}
                        alt={activeFile}
                        className="max-h-[75%] max-w-[90%] rounded-lg border border-white/10 shadow-xl object-contain"
                      />
                    )}
                  </div>
                ) : (
                  <LatexEditor
                    filePath={activeFile}
                    content={fileBuffers[activeFile] ?? ''}
                    logs={logs}
                    jumpRequest={jumpRequest}
                    onChange={handleEditorChange}
                    onSaveAndCompile={handleToolbarCompile}
                    onForwardSync={handleEditorForwardSync}
                    onCursorLineChange={handleCursorLineChange}
                    onQuickPlotSelection={handleQuickPlotSelection}
                    onOpenStudioWithSelection={handleOpenStudioWithSelection}
                  />
                )}
              </div>

              {logsOpen && (
                <LogPanel
                  logs={logs}
                  rawLog={rawLog}
                  missingPackages={missingPackages}
                  installingPackage={installingPackage}
                  installMessage={installMessage}
                  onInstallPackage={handleInstallPackage}
                  onJumpToLine={handleJumpFromLog}
                  onClose={() => setLogsOpen(false)}
                />
              )}
            </div>

            {/* Drag handle */}
            <div
              onMouseDown={() => {
                isResizingRef.current = true;
                document.body.style.cursor = 'col-resize';
              }}
              className="w-1.5 bg-[#0d0f14] hover:bg-emerald-500/50 cursor-col-resize transition-colors shrink-0 border-x border-white/6"
              title="Потяните, чтобы изменить ширину панелей"
            />

            {/* Right pane: Interactive PDF Viewer */}
            <div
              style={{ width: `${(1 - splitRatio) * 100}%` }}
              className="flex-1 min-w-[260px] h-full overflow-hidden"
            >
              <PdfViewer
                pdfData={pdfData}
                isCompiling={isCompiling}
                isInsertingImage={isInsertingImage}
                forwardSync={forwardSync}
                onInverseSync={handleInverseSync}
                onDropImage={handleDropImageOnPdf}
              />
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {showNewProjectModal && (
          <NewProjectModal
            templates={templates}
            workspaceDir={workspaceDir}
            currentTexContent={
              activeFile && activeFile.endsWith('.tex') ? fileBuffers[activeFile] : undefined
            }
            onClose={() => setShowNewProjectModal(false)}
            onCreate={handleCreateTemplatedProject}
            onSaveCustomTemplate={handleSaveCustomTemplate}
            onDeleteCustomTemplate={handleDeleteCustomTemplate}
          />
        )}

        {showGraphStudio && (
          <GraphStudioModal
            initialFormula={prefillFormula}
            onClose={() => {
              setShowGraphStudio(false);
              setPrefillFormula(null);
              setStudioInsertLineOverride(null);
            }}
            onInsertTikz={handleInsertTikzFromStudio}
          />
        )}

        {showOdeVisualizer && (
          <OdeVisualizerModal
            initialOde={prefillOde}
            onClose={() => {
              setShowOdeVisualizer(false);
              setPrefillOde(null);
              setStudioInsertLineOverride(null);
            }}
            onInsertTikz={handleInsertTikzFromStudio}
          />
        )}

        {showHandwritingStudio && (
          <HandwritingFontModal
            activeProjectRoot={project?.rootPath ?? null}
            onClose={() => setShowHandwritingStudio(false)}
            onApplyToCurrentProject={handleApplyHandwritingFont}
            onCreateNotebookWithFont={handleCreateNotebookWithFont}
          />
        )}

        {showAgentAccess && (
          <AgentAccessModal onClose={() => setShowAgentAccess(false)} />
        )}

        {showUpdateModal && (
          <UpdateModal
            initialInfo={updateInfo}
            onUpdateInfoChange={setUpdateInfo}
            onClose={() => setShowUpdateModal(false)}
          />
        )}
      </Suspense>

      {/* Floating toast notification */}
      {toast && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-lg bg-[#161a24]/95 border border-emerald-500/40 text-xs text-slate-100 shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}
    </div>
  );
}
