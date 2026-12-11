import React from 'react';
import {
  FolderOpen,
  FolderPlus,
  Play,
  Loader2,
  PanelLeft,
  Terminal,
  ArrowRightCircle,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  LayoutGrid,
  FunctionSquare,
  Bot,
  Activity,
  PenTool,
  ArrowUpCircle,
} from 'lucide-react';
import type { AppUpdateInfo, TexEngine, ToolStatus } from '../types/api';
import { getPlatform, shortcutLabel } from '../utils/platform';

interface ToolbarProps {
  projectName: string;
  mainFile: string;
  engine: TexEngine;
  onEngineChange: (engine: TexEngine) => void;
  autoCompile: boolean;
  onToggleAutoCompile: () => void;
  autoInstallPackages: boolean;
  onToggleAutoInstall: () => void;
  isCompiling: boolean;
  lastCompileSuccess: boolean | null;
  lastCompileDurationMs: number | null;
  errorCount: number;
  warningCount: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  showDashboard: boolean;
  onToggleDashboard: () => void;
  logsOpen: boolean;
  onToggleLogs: () => void;
  onCompile: () => void;
  onForwardSync: () => void;
  onOpenProject: () => void;
  onCreateProject: () => void;
  onOpenGraphStudio: () => void;
  onOpenOdeVisualizer: () => void;
  onOpenHandwritingStudio: () => void;
  onOpenAgentAccess: () => void;
  updateInfo: AppUpdateInfo | null;
  onOpenUpdateModal: () => void;
  onDownloadPdf: () => void;
  hasPdf: boolean;
  toolStatus: ToolStatus | null;
}

export const Toolbar: React.FC<ToolbarProps> = React.memo(({
  projectName,
  mainFile,
  engine,
  onEngineChange,
  autoCompile,
  onToggleAutoCompile,
  autoInstallPackages,
  onToggleAutoInstall,
  isCompiling,
  lastCompileSuccess,
  lastCompileDurationMs,
  errorCount,
  warningCount,
  sidebarOpen,
  onToggleSidebar,
  showDashboard,
  onToggleDashboard,
  logsOpen,
  onToggleLogs,
  onCompile,
  onForwardSync,
  onOpenProject,
  onCreateProject,
  onOpenGraphStudio,
  onOpenOdeVisualizer,
  onOpenHandwritingStudio,
  onOpenAgentAccess,
  updateInfo,
  onOpenUpdateModal,
  onDownloadPdf,
  hasPdf,
  toolStatus,
}) => {
  const platform = getPlatform();
  const hasPkgManager = Boolean(toolStatus?.tlmgr || toolStatus?.mpm);

  return (
    <header
      className={`titlebar-drag h-12 bg-[#161922] border-b border-white/8 flex items-center justify-between ${
        platform.hasInsetTitlebar ? 'pl-[78px]' : 'pl-3'
      } pr-3 gap-2 select-none shrink-0`}
    >
      {/* Left: projects dashboard + sidebar + project controls */}
      <div className="titlebar-no-drag flex items-center gap-1.5 min-w-0">
        <button
          onClick={onToggleDashboard}
          title="Все проекты приложения"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
            showDashboard
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
              : 'text-slate-200 bg-white/5 hover:bg-white/10 border-white/8'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
          <span>Проекты</span>
        </button>

        {!showDashboard && (
          <button
            onClick={onToggleSidebar}
            title="Панель файлов"
            className={`p-1.5 rounded-md transition-colors ${
              sidebarOpen
                ? 'bg-white/10 text-white'
                : 'text-slate-400 hover:text-white hover:bg-white/6'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        <div className="h-4 w-px bg-white/10 mx-0.5" />

        <button
          onClick={onCreateProject}
          title="Создать новый проект с выбором стиля"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-emerald-200 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
          <span>Новый</span>
        </button>

        <button
          onClick={onOpenProject}
          title="Открыть существующую папку LaTeX-проекта с диска"
          className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
          <span>Открыть</span>
        </button>

        {!showDashboard && (
          <div className="ml-2 flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-white truncate max-w-[170px]">
              {projectName}
            </span>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300 border border-emerald-500/20 font-mono truncate max-w-[110px]">
              {mainFile}
            </span>
          </div>
        )}
      </div>

      {/* Right: engine, toggles, SyncTeX, Compile */}
      <div className="titlebar-no-drag flex items-center gap-2 shrink-0">
        {/* Engine selector */}
        <select
          value={engine}
          onChange={(e) => onEngineChange(e.target.value as TexEngine)}
          title="Движок LaTeX"
          className="bg-[#0f1117] text-slate-200 text-xs px-2 py-1 rounded-md border border-white/10 focus:outline-none focus:border-emerald-500/60"
        >
          <option value="pdflatex" disabled={toolStatus ? !toolStatus.pdflatex : false}>
            pdfLaTeX
          </option>
          <option value="xelatex" disabled={toolStatus ? !toolStatus.xelatex : false}>
            XeLaTeX
          </option>
          <option value="lualatex" disabled={toolStatus ? !toolStatus.lualatex : false}>
            LuaLaTeX
          </option>
        </select>

        {/* Auto-compile toggle */}
        <button
          onClick={onToggleAutoCompile}
          title="Автоматическая перекомпиляция при редактировании"
          className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors ${
            autoCompile
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : 'bg-white/4 text-slate-400 border-white/8 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Авто</span>
        </button>

        {/* Auto-install packages toggle */}
        {hasPkgManager && (
          <button
            onClick={onToggleAutoInstall}
            title={`Автоматически догружать недостающие пакеты через ${toolStatus?.tlmgr ? 'tlmgr' : 'MiKTeX mpm'}`}
            className={`px-2 py-1 rounded-md text-xs border transition-colors ${
              autoInstallPackages
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                : 'bg-white/4 text-slate-400 border-white/8 hover:text-slate-200'
            }`}
          >
            {toolStatus?.tlmgr ? 'tlmgr' : 'MiKTeX'}
          </button>
        )}

        {/* Graph & Geometry Studio */}
        <button
          onClick={onOpenGraphStudio}
          title="Конструктор графиков и чертежей (формулы, от руки, прямые, окружности → TikZ)"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 transition-colors"
        >
          <FunctionSquare className="w-3.5 h-3.5 text-sky-400" />
          <span>График</span>
        </button>

        {/* ODE / Cauchy Problem Visualizer */}
        <button
          onClick={onOpenOdeVisualizer}
          title="Визуализатор ОДУ и задачи Коши (численное решение, поле направлений, особые решения → TikZ)"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition-colors"
        >
          <Activity className="w-3.5 h-3.5 text-amber-400" />
          <span>ОДУ</span>
        </button>

        {/* Personal Handwriting Font Generator */}
        <button
          onClick={onOpenHandwritingStudio}
          title="Генератор своего рукописного шрифта (.otf) из рисования или скана А4"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-blue-200 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 transition-colors"
        >
          <PenTool className="w-3.5 h-3.5 text-blue-400" />
          <span>Почерк</span>
        </button>

        {/* AI Agent MCP / Local API Access */}
        <button
          onClick={onOpenAgentAccess}
          title="Доступ для локальных ИИ-агентов (MCP и Local HTTP API)"
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-violet-200 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 transition-colors"
        >
          <Bot className="w-3.5 h-3.5 text-violet-400" />
          <span>AI</span>
        </button>

        {/* App Update notification pill (shown when a newer GitHub Release is available) */}
        {updateInfo?.hasUpdate && (
          <button
            onClick={onOpenUpdateModal}
            title={`Доступна новая версия v${updateInfo.latestVersion} (у вас v${updateInfo.currentVersion})`}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-emerald-200 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 transition-colors"
          >
            <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-300" />
            <span>v{updateInfo.latestVersion}</span>
          </button>
        )}

        {/* SyncTeX Forward */}
        <button
          onClick={onForwardSync}
          disabled={!hasPdf}
          title={`Перейти от текущей строки кода к месту в PDF (${shortcutLabel('J')})`}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/8 transition-colors"
        >
          <ArrowRightCircle className="w-3.5 h-3.5 text-emerald-400" />
          <span>В PDF</span>
        </button>

        {/* Logs toggle with badges */}
        <button
          onClick={onToggleLogs}
          title="Показать / скрыть логи компиляции"
          className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs border transition-colors ${
            logsOpen
              ? 'bg-white/12 text-white border-white/15'
              : 'bg-white/4 text-slate-300 border-white/8 hover:bg-white/8'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          {errorCount > 0 && (
            <span className="flex items-center gap-0.5 text-rose-400 font-semibold">
              <XCircle className="w-3 h-3" />
              {errorCount}
            </span>
          )}
          {warningCount > 0 && (
            <span className="flex items-center gap-0.5 text-amber-400 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {warningCount}
            </span>
          )}
          {errorCount === 0 && warningCount === 0 && lastCompileSuccess && (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          )}
        </button>

        {/* Download / Export PDF */}
        <button
          onClick={onDownloadPdf}
          disabled={!hasPdf}
          title="Сохранить PDF"
          className="p-1.5 rounded-md text-slate-300 hover:text-white bg-white/4 hover:bg-white/10 disabled:opacity-40 border border-white/8 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
        </button>

        {/* Compile button */}
        <button
          onClick={onCompile}
          disabled={isCompiling}
          title={`Скомпилировать документ (${shortcutLabel('S')})`}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:opacity-60 text-white shadow-sm shadow-emerald-950/40 transition-colors"
        >
          {isCompiling ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
          <span>{isCompiling ? 'Сборка...' : 'Собрать'}</span>
          {!isCompiling && lastCompileDurationMs !== null && (
            <span className="text-[10px] text-emerald-100/80 font-normal">
              {(lastCompileDurationMs / 1000).toFixed(1)}с
            </span>
          )}
        </button>
      </div>
    </header>
  );
});
