import React, { useState } from 'react';
import {
  ChevronRight,
  ChevronDown,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Folder,
  FolderOpen,
  FilePlus,
  FolderPlus,
  RefreshCw,
  Trash2,
  Star,
  Upload,
  ClipboardPaste,
} from 'lucide-react';
import type { FileNode, ImportFileItem } from '../types/api';
import { getPlatform, shortcutLabel } from '../utils/platform';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.eps']);
const DRAGGABLE_TO_PDF_EXTS = new Set([...IMAGE_EXTS, '.pdf']);

export const OWL_PROJECT_FILE_MIME = 'application/x-owl-project-file';

interface FileTreeProps {
  files: FileNode[];
  activeFile: string | null;
  mainFile: string;
  dirtyFiles: Set<string>;
  onSelectFile: (relativePath: string) => void;
  onSetMainFile: (relativePath: string) => void;
  onCreateFile: (relativePath: string, kind: 'file' | 'directory') => Promise<void>;
  onDeleteFile: (relativePath: string) => Promise<void>;
  onImportFromDevice: (targetSubdir?: string) => Promise<void>;
  onImportDroppedFiles: (items: ImportFileItem[], targetSubdir?: string) => Promise<void>;
  onPasteFromClipboard: (targetSubdir?: string) => Promise<void>;
  onRefresh: () => void;
}

export const FileTree: React.FC<FileTreeProps> = React.memo(({
  files,
  activeFile,
  mainFile,
  dirtyFiles,
  onSelectFile,
  onSetMainFile,
  onCreateFile,
  onDeleteFile,
  onImportFromDevice,
  onImportDroppedFiles,
  onPasteFromClipboard,
  onRefresh,
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['images', 'fonts', 'sections'])
  );
  const [creatingKind, setCreatingKind] = useState<'file' | 'directory' | null>(null);
  const [newName, setNewName] = useState('');
  const [isDraggingOverTree, setIsDraggingOverTree] = useState(false);
  const [dragTargetFolder, setDragTargetFolder] = useState<string | null>(null);

  const toggleDir = (relPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) next.delete(relPath);
      else next.add(relPath);
      return next;
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || !creatingKind) return;
    await onCreateFile(trimmed, creatingKind);
    setNewName('');
    setCreatingKind(null);
  };

  const extractDroppedFiles = async (fileList: FileList): Promise<ImportFileItem[]> => {
    const items: ImportFileItem[] = [];
    for (const file of Array.from(fileList)) {
      const sourcePath = window.api.getPathForFile(file);
      if (sourcePath) {
        items.push({ fileName: file.name, sourcePath });
      } else {
        const buf = await file.arrayBuffer();
        items.push({ fileName: file.name, fileBytes: new Uint8Array(buf) });
      }
    }
    return items;
  };

  const handleTreeDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setIsDraggingOverTree(true);
  };

  const handleTreeDragLeave = (e: React.DragEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDraggingOverTree(false);
    setDragTargetFolder(null);
  };

  const handleTreeDrop = async (e: React.DragEvent<HTMLElement>, explicitFolder?: string) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOverTree(false);
    setDragTargetFolder(null);

    if (e.dataTransfer.files.length === 0) return;
    const items = await extractDroppedFiles(e.dataTransfer.files);
    if (items.length > 0) {
      await onImportDroppedFiles(items, explicitFolder);
      if (explicitFolder) {
        setExpanded((prev) => new Set(prev).add(explicitFolder));
      } else {
        setExpanded((prev) => new Set(prev).add('images'));
      }
    }
  };

  const renderIcon = (node: FileNode, isOpen: boolean) => {
    if (node.kind === 'directory') {
      return isOpen ? (
        <FolderOpen className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
      ) : (
        <Folder className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
      );
    }
    if (node.extension === '.tex' || node.extension === '.bib' || node.extension === '.sty') {
      return <FileCode2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    }
    if (node.extension && IMAGE_EXTS.has(node.extension)) {
      return <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    }
    return <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  };

  const renderNodes = (nodes: FileNode[], depth = 0) =>
    nodes.map((node) => {
      const isDir = node.kind === 'directory';
      const isOpen = expanded.has(node.relativePath);
      const isActive = activeFile === node.relativePath;
      const isMain = mainFile === node.relativePath;
      const isDirty = dirtyFiles.has(node.relativePath);
      const isFolderDropTarget = isDir && dragTargetFolder === node.relativePath;
      const canDragToPdf =
        !isDir && Boolean(node.extension && DRAGGABLE_TO_PDF_EXTS.has(node.extension));

      return (
        <div key={node.relativePath}>
          <div
            draggable={canDragToPdf}
            onDragStart={(e) => {
              if (!canDragToPdf) return;
              e.dataTransfer.setData(OWL_PROJECT_FILE_MIME, node.relativePath);
              e.dataTransfer.setData('text/plain', node.relativePath);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onDragOver={(e) => {
              if (!isDir || !e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'copy';
              setIsDraggingOverTree(true);
              setDragTargetFolder(node.relativePath);
            }}
            onDragLeave={(e) => {
              if (!isDir) return;
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setDragTargetFolder((curr) => (curr === node.relativePath ? null : curr));
            }}
            onDrop={(e) => {
              if (!isDir || !e.dataTransfer.types.includes('Files')) return;
              handleTreeDrop(e, node.relativePath);
            }}
            onClick={() => (isDir ? toggleDir(node.relativePath) : onSelectFile(node.relativePath))}
            title={
              canDragToPdf
                ? `${node.relativePath} — перетащите на PDF справа, чтобы вставить в код`
                : node.relativePath
            }
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center justify-between pr-2 py-1 text-xs cursor-pointer rounded-md mx-1 transition-colors ${
              isFolderDropTarget
                ? 'bg-emerald-500/25 ring-1 ring-emerald-400 text-white'
                : isActive
                  ? 'bg-emerald-500/18 text-white font-medium'
                  : 'text-slate-300 hover:bg-white/6 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isDir ? (
                isOpen ? (
                  <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                )
              ) : (
                <span className="w-3 shrink-0" />
              )}
              {renderIcon(node, isOpen)}
              <span className="truncate">{node.name}</span>
              {isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                  title="Не сохранено"
                />
              )}
            </div>

            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
              {isDir && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onImportFromDevice(node.relativePath);
                  }}
                  title={`Добавить файл в «${node.relativePath}/»`}
                  className="p-0.5 rounded text-slate-400 hover:text-emerald-300 hover:bg-white/10"
                >
                  <Upload className="w-3 h-3" />
                </button>
              )}
              {node.kind === 'file' && node.extension === '.tex' && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetMainFile(node.relativePath);
                  }}
                  title={isMain ? 'Главный файл проекта' : 'Сделать главным .tex файлом'}
                  className={`p-0.5 rounded hover:bg-white/10 ${
                    isMain ? 'text-amber-400 opacity-100' : 'text-slate-400 hover:text-amber-300'
                  }`}
                >
                  <Star className={`w-3 h-3 ${isMain ? 'fill-current' : ''}`} />
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`Удалить «${node.relativePath}»?`)) {
                    onDeleteFile(node.relativePath);
                  }
                }}
                title="Удалить"
                className="p-0.5 rounded text-slate-500 hover:text-rose-400 hover:bg-white/10"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {isDir && isOpen && node.children && node.children.length > 0 && (
            <div>{renderNodes(node.children, depth + 1)}</div>
          )}
        </div>
      );
    });

  return (
    <aside
      onDragOver={handleTreeDragOver}
      onDragLeave={handleTreeDragLeave}
      onDrop={(e) => handleTreeDrop(e)}
      className={`relative w-60 bg-[#13161e] border-r border-white/8 flex flex-col shrink-0 select-none transition-colors ${
        isDraggingOverTree ? 'bg-emerald-500/8' : ''
      }`}
    >
      {/* Header */}
      <div className="h-9 px-3 border-b border-white/8 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Файлы проекта
        </span>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => onImportFromDevice()}
            title="Добавить файл с устройства"
            className="p-1 rounded text-emerald-400 hover:text-emerald-300 hover:bg-white/8"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onPasteFromClipboard()}
            title={`Вставить изображение или файл из буфера обмена (${shortcutLabel('V')})`}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/8"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setCreatingKind('file');
              setNewName('');
            }}
            title="Создать пустой файл"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/8"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setCreatingKind('directory');
              setNewName('');
            }}
            title="Новая папка"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/8"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRefresh}
            title="Обновить список"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/8"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Prominent Add File button */}
      <div className="p-2 border-b border-white/8 flex gap-1.5">
        <button
          onClick={() => onImportFromDevice()}
          className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/6 hover:bg-emerald-500/18 text-slate-200 hover:text-emerald-200 border border-white/8 hover:border-emerald-500/35 transition-colors"
        >
          <Upload className="w-3.5 h-3.5 text-emerald-400" />
          <span>Добавить файл</span>
        </button>
      </div>

      {creatingKind && (
        <form onSubmit={handleCreateSubmit} className="p-2 border-b border-white/8 bg-[#0f1117]">
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCreatingKind(null);
            }}
            placeholder={creatingKind === 'file' ? 'sections/intro.tex' : 'sections'}
            className="w-full px-2 py-1 text-xs rounded bg-[#181c26] border border-emerald-500/40 text-white placeholder-slate-500 focus:outline-none"
          />
          <div className="flex justify-end gap-1 mt-1.5">
            <button
              type="button"
              onClick={() => setCreatingKind(null)}
              className="px-2 py-0.5 text-[11px] text-slate-400 hover:text-white"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-2 py-0.5 text-[11px] rounded bg-emerald-600 text-white hover:bg-emerald-500"
            >
              Создать
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 overflow-y-auto py-1.5">
        {files.length === 0 ? (
          <div className="px-3 py-4 text-xs text-slate-500 text-center">Папка пуста</div>
        ) : (
          renderNodes(files)
        )}
      </div>

      {/* Drop overlay when dragging files from Finder onto the tree */}
      {isDraggingOverTree && (
        <div className="pointer-events-none absolute inset-x-2 bottom-12 top-11 z-20 rounded-lg border-2 border-dashed border-emerald-400/80 bg-[#0f131b]/85 backdrop-blur-[1px] flex flex-col items-center justify-center p-4 text-center gap-1.5">
          <Upload className="w-6 h-6 text-emerald-400" />
          <p className="text-xs font-medium text-emerald-200">
            {dragTargetFolder
              ? `Добавить в папку «${dragTargetFolder}/»`
              : 'Отпустите, чтобы добавить в проект'}
          </p>
          <p className="text-[11px] text-slate-400">
            Картинки сохранятся в images/
          </p>
        </div>
      )}

      <div className="px-3 py-2 border-t border-white/8 text-[11px] text-slate-500 leading-relaxed space-y-0.5">
        <div>
          • Перетащите файлы сюда или нажмите{' '}
          <span className="text-slate-300 font-mono">{shortcutLabel('V')}</span>
        </div>
        <div>
          • Картинку можно бросить сразу на PDF (из {getPlatform().fileManagerName} или отсюда)
        </div>
      </div>
    </aside>
  );
});
