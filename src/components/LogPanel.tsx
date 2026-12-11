import React, { useState } from 'react';
import {
  AlertTriangle,
  XCircle,
  CheckCircle2,
  PackagePlus,
  Loader2,
  X,
  FileCode2,
} from 'lucide-react';
import type { LogEntry } from '../types/api';

interface LogPanelProps {
  logs: LogEntry[];
  rawLog: string;
  missingPackages: string[];
  installingPackage: string | null;
  installMessage: string | null;
  onInstallPackage: (pkg: string) => void;
  onJumpToLine: (file: string | undefined, line: number) => void;
  onClose: () => void;
}

export const LogPanel: React.FC<LogPanelProps> = ({
  logs,
  rawLog,
  missingPackages,
  installingPackage,
  installMessage,
  onInstallPackage,
  onJumpToLine,
  onClose,
}) => {
  const [tab, setTab] = useState<'parsed' | 'raw'>('parsed');

  const errors = logs.filter((l) => l.severity === 'error');
  const warnings = logs.filter((l) => l.severity === 'warning');

  return (
    <div className="h-56 bg-[#13161e] border-t border-white/10 flex flex-col shrink-0">
      <div className="h-8 px-3 border-b border-white/8 flex items-center justify-between bg-[#161a24] shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('parsed')}
            className={`px-2 py-0.5 text-xs rounded transition-colors ${
              tab === 'parsed'
                ? 'bg-white/10 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            События ({errors.length} ош. / {warnings.length} пред.)
          </button>
          <button
            onClick={() => setTab('raw')}
            className={`px-2 py-0.5 text-xs rounded transition-colors ${
              tab === 'raw'
                ? 'bg-white/10 text-white font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Полный лог
          </button>
        </div>

        <button
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/8"
          title="Закрыть панель логов"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Missing packages banner */}
      {missingPackages.length > 0 && (
        <div className="px-3 py-2 bg-sky-500/10 border-b border-sky-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-sky-200">
            <PackagePlus className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Не найдены пакеты / шрифты:</span>
            <div className="flex flex-wrap gap-1.5">
              {missingPackages.map((pkg) => (
                <button
                  key={pkg}
                  disabled={installingPackage !== null}
                  onClick={() => onInstallPackage(pkg)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-mono text-[11px]"
                >
                  {installingPackage === pkg ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <PackagePlus className="w-3 h-3" />
                  )}
                  <span>Установить {pkg}</span>
                </button>
              ))}
            </div>
          </div>
          {installMessage && (
            <span className="text-[11px] text-slate-300">{installMessage}</span>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2">
        {tab === 'raw' ? (
          <pre className="text-[11px] leading-relaxed font-mono text-slate-300 whitespace-pre-wrap break-words px-1">
            {rawLog || 'Лог пока пуст. Нажмите «Собрать».'}
          </pre>
        ) : logs.length === 0 ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-emerald-400/90">
            <CheckCircle2 className="w-4 h-4" />
            <span>Ошибок и предупреждений нет</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            {logs.map((entry, idx) => (
              <div
                key={`${entry.file ?? ''}-${entry.line ?? idx}-${idx}`}
                onClick={() => entry.line && onJumpToLine(entry.file, entry.line)}
                className={`p-2 rounded-md border text-xs flex items-start gap-2 transition-colors ${
                  entry.line ? 'cursor-pointer' : ''
                } ${
                  entry.severity === 'error'
                    ? 'bg-rose-500/8 border-rose-500/25 hover:bg-rose-500/14'
                    : 'bg-amber-500/8 border-amber-500/20 hover:bg-amber-500/14'
                }`}
              >
                {entry.severity === 'error' ? (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-slate-100 break-words">
                      {entry.message}
                    </span>
                    {entry.line && (
                      <span
                        title={entry.file ? `${entry.file}:${entry.line}` : `строка ${entry.line}`}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/30 text-[10px] font-mono text-slate-300 shrink-0"
                      >
                        <FileCode2 className="w-3 h-3" />
                        {entry.file
                          ? `${entry.file.split('/').pop() || entry.file}:`
                          : 'стр. '}
                        {entry.line}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
