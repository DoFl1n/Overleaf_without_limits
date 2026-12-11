import React, { useEffect, useState } from 'react';
import {
  X,
  Bot,
  Copy,
  Check,
  ShieldCheck,
  Power,
  Terminal,
  Sparkles,
} from 'lucide-react';
import type { AgentApiInfo } from '../types/api';

interface AgentAccessModalProps {
  onClose: () => void;
}

export const AgentAccessModal: React.FC<AgentAccessModalProps> = ({ onClose }) => {
  const [info, setInfo] = useState<AgentApiInfo | null>(null);
  const [toggling, setToggling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    window.api.getAgentApiInfo().then(setInfo);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleToggle = async () => {
    if (!info || toggling) return;
    setToggling(true);
    try {
      const updated = await window.api.setAgentApiEnabled(!info.enabled);
      setInfo(updated);
    } finally {
      setToggling(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1800);
  };

  const mcpConfigJson = info
    ? JSON.stringify(
        {
          mcpServers: {
            'overleaf-without-limits': {
              command: 'node',
              args: [info.mcpServerPath],
            },
          },
        },
        null,
        2
      )
    : '';

  const curlExample = info
    ? `curl -H "Authorization: Bearer ${info.token}" ${info.baseUrl}/api/health`
    : '';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-[#151822] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between bg-[#12151d]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center">
              <Bot className="w-4 h-4 text-violet-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Доступ для локальных ИИ-агентов (MCP + Local API)
              </h2>
              <p className="text-[11px] text-slate-400">
                Позволяет ИИ создавать проекты, редактировать .tex, вставлять TikZ и компилировать PDF в реальном времени
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Status + Toggle */}
          <div className="p-4 rounded-xl bg-[#1a1e2b] border border-white/8 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    info?.enabled ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-slate-500'
                  }`}
                />
                <span className="text-sm font-semibold text-white">
                  {info?.enabled ? 'Локальный API активен' : 'Локальный API остановлен'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  Слушает только <code className="text-slate-200">127.0.0.1</code> (локально) + Bearer-токен с правами 0600
                </span>
              </div>
            </div>

            <button
              onClick={handleToggle}
              disabled={toggling || !info}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                info?.enabled
                  ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{info?.enabled ? 'Отключить' : 'Включить'}</span>
            </button>
          </div>

          {info && (
            <>
              {/* MCP Config block */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                    Подключение через MCP (Antigravity / Claude / Cursor / локальные агенты)
                  </span>
                  <button
                    onClick={() => copyText('mcp', mcpConfigJson)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/6 hover:bg-white/12 text-[11px] text-slate-200"
                  >
                    {copiedKey === 'mcp' ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'mcp' ? 'Скопировано' : 'Копировать JSON'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-[#0c0f16] border border-white/10 text-[11px] font-mono text-emerald-200/90 overflow-x-auto leading-relaxed">
                  {mcpConfigJson}
                </pre>
              </div>

              {/* HTTP API details */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-sky-400" />
                    Прямой HTTP + JSON API (для Python / Node / Ollama / curl)
                  </span>
                  <button
                    onClick={() => copyText('curl', curlExample)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/6 hover:bg-white/12 text-[11px] text-slate-200"
                  >
                    {copiedKey === 'curl' ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'curl' ? 'Скопировано' : 'Копировать curl'}</span>
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#0c0f16] border border-white/10 space-y-1.5 text-[11px] font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Endpoint:</span>
                    <span className="text-sky-300">{info.baseUrl}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Файл доступа:</span>
                    <span className="text-slate-200 truncate">{info.configPath}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Bearer Token:</span>
                    <button
                      onClick={() => copyText('token', info.token)}
                      className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
                    >
                      <span>{info.token.slice(0, 12)}••••••••</span>
                      {copiedKey === 'token' ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/8 text-[11.5px] text-slate-300 leading-relaxed">
                Подробная инструкция со всеми эндпоинтами, инструментами MCP и примерами сценариев
                сохранена в файлах <code className="text-emerald-300">AGENTS.md</code> и{' '}
                <code className="text-emerald-300">docs/AI_AGENT_GUIDE.md</code> в папке приложения.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
