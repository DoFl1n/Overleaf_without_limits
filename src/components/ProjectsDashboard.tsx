import React, { useState } from 'react';
import {
  Plus,
  FolderOpen,
  Search,
  Clock,
  FileCode2,
  Trash2,
  Pencil,
  ExternalLink,
  ArrowLeft,
  Folder,
  Check,
  X,
} from 'lucide-react';
import type { LibraryProjectItem } from '../types/api';
import { getPlatform } from '../utils/platform';

interface ProjectsDashboardProps {
  workspaceDir: string;
  projects: LibraryProjectItem[];
  currentProjectRoot: string | null;
  onOpenProject: (rootPath: string) => void;
  onNewProject: () => void;
  onOpenExternalFolder: () => void;
  onRenameProject: (rootPath: string, newName: string) => Promise<void>;
  onDeleteProject: (item: LibraryProjectItem) => Promise<void>;
  onRevealInFinder: (targetPath: string) => void;
  onBackToEditor: () => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const timeStr = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `Сегодня, ${timeStr}`;
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export const ProjectsDashboard: React.FC<ProjectsDashboardProps> = ({
  workspaceDir,
  projects,
  currentProjectRoot,
  onOpenProject,
  onNewProject,
  onOpenExternalFolder,
  onRenameProject,
  onDeleteProject,
  onRevealInFinder,
  onBackToEditor,
}) => {
  const [query, setQuery] = useState('');
  const [editingRoot, setEditingRoot] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const fileManager = getPlatform().fileManagerName;

  const filtered = projects.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.templateName || '').toLowerCase().includes(q) ||
      p.rootPath.toLowerCase().includes(q)
    );
  });

  const commitRename = async (rootPath: string) => {
    if (editingName.trim()) {
      await onRenameProject(rootPath, editingName.trim());
    }
    setEditingRoot(null);
  };

  return (
    <div className="flex-1 flex flex-col bg-[#111318] overflow-hidden">
      {/* Top dashboard bar */}
      <div className="px-8 py-6 border-b border-white/8 bg-[#141720] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            {currentProjectRoot && (
              <button
                onClick={onBackToEditor}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/8 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>В редактор</span>
              </button>
            )}
            <h1 className="text-xl font-bold text-white">Мои проекты</h1>
            <span className="px-2 py-0.5 rounded-full text-xs bg-white/8 text-slate-300">
              {projects.length}
            </span>
          </div>

          <div className="mt-2 flex items-center gap-2 text-xs text-slate-400">
            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Папка библиотеки:</span>
            <button
              onClick={() => onRevealInFinder(workspaceDir)}
              title={`Открыть папку всех проектов (${fileManager})`}
              className="font-mono text-slate-300 hover:text-emerald-300 inline-flex items-center gap-1 underline decoration-white/20 hover:decoration-emerald-400"
            >
              <span>{workspaceDir}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onOpenExternalFolder}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-white/6 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-slate-300" />
            <span>Открыть папку с диска</span>
          </button>

          <button
            onClick={onNewProject}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-950/40 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Новый проект</span>
          </button>
        </div>
      </div>

      {/* Search bar */}
      <div className="px-8 py-3.5 border-b border-white/6 bg-[#111318]">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по названию или стилю..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#161a24] border border-white/10 focus:border-emerald-500/50 text-xs text-white placeholder-slate-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Projects grid */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        {filtered.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center gap-3 text-slate-400">
            <Folder className="w-10 h-10 text-slate-600" />
            <p className="text-sm text-slate-200 font-medium">
              {projects.length === 0
                ? 'У вас пока нет созданных проектов'
                : 'Проекты по запросу не найдены'}
            </p>
            <button
              onClick={onNewProject}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Plus className="w-4 h-4" />
              <span>Создать первый проект</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 max-w-6xl">
            {filtered.map((item) => {
              const isCurrent = item.rootPath === currentProjectRoot;
              const isEditing = editingRoot === item.rootPath;

              return (
                <div
                  key={item.rootPath}
                  onClick={() => !isEditing && onOpenProject(item.rootPath)}
                  className={`group rounded-xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                    isCurrent
                      ? 'bg-emerald-500/10 border-emerald-500/45 shadow-lg shadow-emerald-950/20'
                      : 'bg-[#161923] border-white/8 hover:border-white/20 hover:bg-[#1a1e2b]'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      {isEditing ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1 flex-1"
                        >
                          <input
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(item.rootPath);
                              if (e.key === 'Escape') setEditingRoot(null);
                            }}
                            className="flex-1 px-2 py-0.5 rounded bg-[#0d1017] border border-emerald-500/50 text-sm text-white focus:outline-none"
                          />
                          <button
                            onClick={() => commitRename(item.rootPath)}
                            className="p-1 rounded text-emerald-400 hover:bg-white/10"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingRoot(null)}
                            className="p-1 rounded text-slate-400 hover:bg-white/10"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <h3 className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors line-clamp-1">
                          {item.name}
                        </h3>
                      )}

                      {!isEditing && (
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingRoot(item.rootPath);
                              setEditingName(item.name);
                            }}
                            title="Переименовать"
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onRevealInFinder(item.rootPath);
                            }}
                            title={`Показать папку (${fileManager})`}
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteProject(item);
                            }}
                            title={item.isManaged ? 'Удалить проект' : 'Убрать из списка'}
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-white/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.templateName && (
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                          {item.templateName}
                        </span>
                      )}
                      {!item.isManaged && (
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] bg-white/6 text-slate-400">
                          Внешняя папка
                        </span>
                      )}
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-md text-[10.5px] bg-emerald-500/20 text-emerald-300">
                          Открыт сейчас
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/6 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono truncate max-w-[140px]">
                      <FileCode2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      {item.mainFile}
                    </span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatDate(item.updatedAt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
