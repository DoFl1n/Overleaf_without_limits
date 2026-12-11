import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { detectPlatformInfo } from './platform';
import type { AgentUiEvent, AppUpdateProgress, OverleafApi } from '../src/types/api';

const api: OverleafApi = {
  platform: detectPlatformInfo(),
  getToolStatus: () => ipcRenderer.invoke('tools:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  applyAppUpdate: (info) => ipcRenderer.invoke('update:apply', info),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:open-external', url),
  onUpdateProgress: (callback: (progress: AppUpdateProgress) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, progress: AppUpdateProgress) =>
      callback(progress);
    ipcRenderer.on('update:progress', handler);
    return () => {
      ipcRenderer.removeListener('update:progress', handler);
    };
  },
  getAgentApiInfo: () => ipcRenderer.invoke('agent-api:info'),
  setAgentApiEnabled: (enabled) => ipcRenderer.invoke('agent-api:set-enabled', enabled),
  setActiveProjectContext: (projectRoot, mainFile, engine) =>
    ipcRenderer.invoke('agent-api:set-active-project', projectRoot, mainFile, engine),
  onAgentEvent: (callback: (event: AgentUiEvent) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, event: AgentUiEvent) => callback(event);
    ipcRenderer.on('agent:event', handler);
    return () => {
      ipcRenderer.removeListener('agent:event', handler);
    };
  },
  getTemplates: () => ipcRenderer.invoke('templates:list'),
  saveCustomTemplate: (input) => ipcRenderer.invoke('templates:save-custom', input),
  deleteCustomTemplate: (id) => ipcRenderer.invoke('templates:delete-custom', id),
  pickPreambleFileDialog: () => ipcRenderer.invoke('templates:pick-preamble-file'),
  listLibraryProjects: () => ipcRenderer.invoke('library:list'),
  createTemplatedProject: (req) => ipcRenderer.invoke('library:create', req),
  openProjectAtPath: (projectRoot) => ipcRenderer.invoke('library:open-path', projectRoot),
  renameLibraryProject: (projectRoot, newName) =>
    ipcRenderer.invoke('library:rename', projectRoot, newName),
  deleteLibraryProject: (projectRoot, deleteFilesOnDisk) =>
    ipcRenderer.invoke('library:delete', projectRoot, deleteFilesOnDisk),
  revealInFinder: (targetPath) => ipcRenderer.invoke('shell:reveal', targetPath),
  getSampleProject: () => ipcRenderer.invoke('project:sample'),
  openProjectDialog: () => ipcRenderer.invoke('project:open-dialog'),
  createNewProjectDialog: () => ipcRenderer.invoke('project:create-dialog'),
  listProjectFiles: (projectRoot) => ipcRenderer.invoke('fs:list', projectRoot),
  readFile: (projectRoot, relativePath) =>
    ipcRenderer.invoke('fs:read', projectRoot, relativePath),
  readBinaryFile: (projectRoot, relativePath) =>
    ipcRenderer.invoke('fs:read-binary', projectRoot, relativePath),
  writeFile: (projectRoot, relativePath, content) =>
    ipcRenderer.invoke('fs:write', projectRoot, relativePath, content),
  createFile: (projectRoot, relativePath, kind) =>
    ipcRenderer.invoke('fs:create', projectRoot, relativePath, kind),
  deleteFile: (projectRoot, relativePath) =>
    ipcRenderer.invoke('fs:delete', projectRoot, relativePath),
  importFilesDialog: (projectRoot, targetSubdir) =>
    ipcRenderer.invoke('fs:import-dialog', projectRoot, targetSubdir),
  importFiles: (projectRoot, files, targetSubdir) =>
    ipcRenderer.invoke('fs:import-files', projectRoot, files, targetSubdir),
  pasteClipboardToProject: (projectRoot, targetSubdir) =>
    ipcRenderer.invoke('fs:paste-clipboard', projectRoot, targetSubdir),
  compile: (req) => ipcRenderer.invoke('latex:compile', req),
  synctexInverse: (req) => ipcRenderer.invoke('synctex:inverse', req),
  synctexForward: (req) => ipcRenderer.invoke('synctex:forward', req),
  insertImageAtPdf: (req) => ipcRenderer.invoke('latex:insert-image-at-pdf', req),
  insertTexBlock: (req) => ipcRenderer.invoke('latex:insert-block', req),
  saveHandwritingDraft: (draftJson) => ipcRenderer.invoke('handwriting:save-draft', draftJson),
  loadHandwritingDraft: () => ipcRenderer.invoke('handwriting:load-draft'),
  saveHandwritingFont: (req) => ipcRenderer.invoke('handwriting:save-font', req),
  installTexPackage: (packageName) =>
    ipcRenderer.invoke('latex:install-package', packageName),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
};

contextBridge.exposeInMainWorld('api', api);
