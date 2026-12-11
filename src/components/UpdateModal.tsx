import React, { useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  X,
  AlertCircle,
  Download,
} from 'lucide-react';
import type { AppUpdateInfo, AppUpdateProgress } from '../types/api';

interface UpdateModalProps {
  initialInfo: AppUpdateInfo | null;
  onUpdateInfoChange: (info: AppUpdateInfo) => void;
  onClose: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / 1048576).toFixed(1)} МБ`;
}

function getModeBadge(info: AppUpdateInfo): { label: string; desc: string } {
  switch (info.installMode) {
    case 'git-source':
      return {
        label: 'Автообновление через Git',
        desc: 'Выполнит git pull, обновит зависимости, пересоберёт и перезапустит приложение автоматически.',
      };
    case 'auto-installer':
      return {
        label: 'Автоматическая установка',
        desc: 'Скачает новую версию и сразу запустит установку / замену приложения.',
      };
    case 'dmg-download':
      return {
        label: 'Прямая загрузка установщика',
        desc: 'Скачает образ новой версии в папку «Загрузки» и откроет его автоматически.',
      };
    default:
      return {
        label: 'GitHub Releases',
        desc: 'Откроет страницу нового релиза на GitHub для скачивания.',
      };
  }
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  initialInfo,
  onUpdateInfoChange,
  onClose,
}) => {
  const [info, setInfo] = useState<AppUpdateInfo | null>(initialInfo);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<AppUpdateProgress | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [resultOk, setResultOk] = useState<boolean | null>(null);

  useEffect(() => {
    const unsub = window.api.onUpdateProgress((p) => {
      setProgress(p);
    });
    return unsub;
  }, []);

  const handleRecheck = async () => {
    setChecking(true);
    setResultMessage(null);
    setResultOk(null);
    try {
      const next = await window.api.checkForUpdates();
      setInfo(next);
      onUpdateInfoChange(next);
    } finally {
      setChecking(false);
    }
  };

  const handleApply = async () => {
    if (!info) return;
    setApplying(true);
    setResultMessage(null);
    setResultOk(null);
    setProgress({ stage: 'downloading', percent: 0, message: 'Подготовка обновления...' });
    try {
      const res = await window.api.applyAppUpdate(info);
      setResultOk(res.success);
      setResultMessage(res.message);
    } finally {
      setApplying(false);
    }
  };

  const badge = info ? getModeBadge(info) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-xl bg-[#161922] border border-white/12 shadow-2xl overflow-hidden text-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/8 bg-[#12151d]">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400">
              <ArrowUpCircle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Обновление приложения</h2>
              <p className="text-[11px] text-slate-400">
                GitHub Releases • Overleaf Without Limits
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={applying}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/8 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {!info ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Проверяем обновления...</span>
            </div>
          ) : (
            <>
              {/* Version comparison banner */}
              <div className="flex items-center justify-between p-3.5 rounded-lg bg-white/4 border border-white/8">
                <div>
                  <div className="text-[11px] text-slate-400">Текущая версия</div>
                  <div className="text-sm font-mono font-semibold text-slate-200">
                    v{info.currentVersion}
                  </div>
                </div>
                <div className="text-slate-500 text-xs">→</div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">Последний релиз</div>
                  <div
                    className={`text-sm font-mono font-semibold ${
                      info.hasUpdate ? 'text-emerald-400' : 'text-slate-200'
                    }`}
                  >
                    v{info.latestVersion}
                  </div>
                </div>
              </div>

              {info.error && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>{info.error}</span>
                </div>
              )}

              {!info.error && !info.hasUpdate && (
                <div className="flex items-center gap-2.5 p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>У вас установлена самая актуальная версия приложения.</span>
                </div>
              )}

              {info.hasUpdate && badge && (
                <>
                  <div className="p-3 rounded-lg bg-cyan-500/8 border border-cyan-500/20 space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
                      {info.installMode === 'git-source' ? (
                        <GitBranch className="w-3.5 h-3.5" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>{badge.label}</span>
                      {info.assetName && info.installMode !== 'git-source' && (
                        <span className="ml-auto text-[10px] font-mono text-slate-400">
                          {info.assetName} {formatBytes(info.assetSizeBytes)}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300/90 leading-relaxed">{badge.desc}</p>
                  </div>

                  {info.releaseNotes && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                        Что нового
                      </div>
                      <div className="max-h-40 overflow-y-auto p-3 rounded-lg bg-[#0f1219] border border-white/8 text-xs text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">
                        {info.releaseNotes}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Progress bar */}
              {progress && (applying || progress.stage === 'downloading' || progress.stage === 'installing') && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>{progress.message}</span>
                    {typeof progress.percent === 'number' && (
                      <span className="font-mono text-emerald-400">{progress.percent}%</span>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${progress.percent ?? 35}%` }}
                    />
                  </div>
                </div>
              )}

              {resultMessage && (
                <div
                  className={`flex items-start gap-2 p-3 rounded-lg text-xs border ${
                    resultOk
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                      : 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                  }`}
                >
                  {resultOk ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <span>{resultMessage}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/8 bg-[#12151d] gap-2">
          <button
            onClick={handleRecheck}
            disabled={checking || applying}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/8 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Проверить снова</span>
          </button>

          <div className="flex items-center gap-2">
            {info && (
              <button
                onClick={() => window.api.openExternalUrl(info.releaseUrl)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/8 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>GitHub</span>
              </button>
            )}

            {info?.hasUpdate && (
              <button
                onClick={handleApply}
                disabled={applying || checking}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow-sm transition-colors"
              >
                {applying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowUpCircle className="w-3.5 h-3.5" />
                )}
                <span>{applying ? 'Обновляем...' : 'Обновить сейчас'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
