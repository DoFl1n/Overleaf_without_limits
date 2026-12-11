import React, { useEffect, useState } from 'react';
import {
  X,
  Check,
  Sparkles,
  Folder,
  Loader2,
  Plus,
  Upload,
  FileCode2,
  Pencil,
  Trash2,
  ArrowLeft,
  Wand2,
} from 'lucide-react';
import type { CustomTemplateInput, TemplateDescriptor, TexEngine } from '../types/api';

interface NewProjectModalProps {
  templates: TemplateDescriptor[];
  workspaceDir: string;
  currentTexContent?: string;
  onClose: () => void;
  onCreate: (name: string, author: string, templateId: string) => Promise<void>;
  onSaveCustomTemplate: (input: CustomTemplateInput) => Promise<TemplateDescriptor>;
  onDeleteCustomTemplate: (id: string) => Promise<void>;
}

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все стили' },
  { id: 'custom', label: 'Мои стили' },
  { id: 'textbook', label: 'Учебники' },
  { id: 'notes', label: 'Конспекты' },
  { id: 'article', label: 'Статьи' },
  { id: 'report', label: 'ГОСТ / ВУЗ' },
  { id: 'presentation', label: 'Презентации' },
  { id: 'basic', label: 'Базовый' },
];

const ACCENT_COLORS = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#d97706',
  '#e11d48',
  '#0d9488',
  '#64748b',
];

const DEFAULT_CUSTOM_PREAMBLE = `\\documentclass[12pt,a4paper]{article}

\\usepackage{paratype}
\\usepackage[utf8]{inputenc}
\\usepackage[T2A]{fontenc}
\\usepackage[english,russian]{babel}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{geometry}
\\usepackage{hyperref}

\\geometry{margin=2.2cm}

% Ваши теоремы и макросы:
\\newtheorem{theorem}{Теорема}[section]
\\newtheorem{definition}{Определение}[section]
\\newcommand{\\R}{\\mathbb{R}}
`;

function extractPreambleOnly(tex: string): string {
  const idx = tex.indexOf('\\begin{document}');
  if (idx !== -1) {
    return tex.slice(0, idx).trim();
  }
  return tex.trim();
}

const TemplateMiniPreview: React.FC<{
  kind: TemplateDescriptor['previewKind'];
  accent?: string;
  title?: string;
}> = ({ kind, accent, title }) => {
  switch (kind) {
    case 'kostrikin':
      return (
        <div className="h-28 w-full rounded-md bg-[#faf8f2] text-[#1c1917] p-2.5 shadow-inner border border-black/10 font-serif flex flex-col justify-between overflow-hidden select-none">
          <div className="flex justify-between text-[7px] italic text-stone-500 border-b border-stone-300 pb-0.5">
            <span>Глава I. Алгебраические структуры</span>
            <span>14</span>
          </div>
          <div className="text-center mt-0.5">
            <div className="text-[7px] tracking-widest uppercase text-stone-500">ГЛАВА I</div>
            <div className="text-[9.5px] font-bold">§ 1. Группы и подгруппы</div>
          </div>
          <div className="space-y-1 text-[7px] leading-tight">
            <div>
              <span className="font-bold">Теорема 1.</span>{' '}
              <span className="italic">Порядок подгруппы H делит |G|.</span>
            </div>
            <div className="text-stone-600">
              <span className="font-bold text-stone-800">Упражнения.</span> 1. Докажите, что...
            </div>
          </div>
        </div>
      );

    case 'shiryaev':
      return (
        <div className="h-28 w-full rounded-md bg-[#fbfcfe] text-[#0f172a] p-2.5 shadow-inner border border-black/10 font-serif flex flex-col justify-between overflow-hidden select-none">
          <div className="flex justify-between text-[7px] italic text-slate-500 border-b border-slate-300 pb-0.5">
            <span>Гл. I. Вероятностные пространства</span>
            <span>27</span>
          </div>
          <div>
            <div className="text-[9px] font-bold text-slate-900">§ 1. Аксиоматика и неравенства</div>
            <div className="text-[7px] mt-0.5 text-slate-700 leading-tight">
              <span className="font-bold">1.</span> Рассмотрим пространство (Ω, 𝓕, P)...
            </div>
            <div className="text-[7.5px] text-center font-mono text-sky-900 bg-sky-50/70 rounded py-0.5 my-1">
              P(|ξ − Eξ| ≥ ε) ≤ Dξ / ε²
            </div>
          </div>
          <div className="text-[6px] text-slate-400 border-t border-slate-200 pt-0.5 truncate">
            ¹ Аксиоматика предложена А. Н. Колмогоровым в 1933 г.
          </div>
        </div>
      );

    case 'textbook':
      return (
        <div className="h-28 w-full rounded-md bg-white text-slate-900 p-2.5 shadow-inner border border-black/10 font-serif flex flex-col justify-between overflow-hidden select-none">
          <div className="flex justify-between text-[7px] uppercase tracking-wider text-slate-400 border-b border-slate-200 pb-0.5">
            <span>Глава 1</span>
            <span>12</span>
          </div>
          <div>
            <div className="text-[10px] font-bold">1.1 Числовые последовательности</div>
            <div className="text-[7px] text-slate-600 mt-0.5 leading-tight">
              <span className="font-bold text-slate-800">Определение 1.1.</span> Число A называется пределом...
            </div>
          </div>
          <div className="border-y border-slate-700 py-0.5 text-[6.5px] flex justify-between text-slate-600">
            <span>ln n</span>
            <span>n^k</span>
            <span>e^n</span>
          </div>
        </div>
      );

    case 'modern-notes':
      return (
        <div className="h-28 w-full rounded-md bg-white text-slate-900 p-2 shadow-inner border border-black/10 flex flex-col gap-1.5 overflow-hidden select-none">
          <div className="rounded bg-indigo-800 text-white px-2 py-1 text-[8.5px] font-bold">
            Конспект лекций
          </div>
          <div className="rounded-sm bg-emerald-50 border-l-2 border-emerald-600 px-1.5 py-1 text-[7px] text-emerald-950">
            <span className="font-bold text-emerald-800">Определение 1.1.</span> Евклидово пространство...
          </div>
          <div className="rounded-sm bg-indigo-50 border-l-2 border-indigo-700 px-1.5 py-1 text-[7px] text-indigo-950">
            <span className="font-bold text-indigo-800">Теорема 1.1.</span> |⟨x, y⟩| ≤ ‖x‖·‖y‖
          </div>
        </div>
      );

    case 'article':
      return (
        <div className="h-28 w-full rounded-md bg-white text-slate-900 p-2.5 shadow-inner border border-black/10 font-serif flex flex-col gap-1 overflow-hidden select-none">
          <div className="text-center border-b border-slate-200 pb-1">
            <div className="text-[8.5px] font-bold leading-tight">Название научной статьи</div>
            <div className="text-[6px] text-slate-500">Аннотация · Ключевые слова</div>
          </div>
          <div className="grid grid-cols-2 gap-2 flex-1 pt-0.5">
            <div className="space-y-1">
              <div className="text-[6.5px] font-bold">1. Введение</div>
              <div className="h-1 bg-slate-300 rounded w-full" />
              <div className="h-1 bg-slate-300 rounded w-11/12" />
              <div className="h-1 bg-slate-300 rounded w-4/5" />
            </div>
            <div className="space-y-1">
              <div className="text-[6.5px] font-bold">2. Модель</div>
              <div className="text-[6.5px] text-center font-mono text-violet-900">min f(x)</div>
              <div className="h-1 bg-slate-300 rounded w-full" />
              <div className="h-1 bg-slate-300 rounded w-5/6" />
            </div>
          </div>
        </div>
      );

    case 'gost':
      return (
        <div className="h-28 w-full rounded-md bg-white text-black p-2.5 shadow-inner border border-black/10 font-serif flex flex-col justify-between overflow-hidden select-none">
          <div className="text-center text-[6px] uppercase leading-tight text-slate-600">
            Министерство науки и высшего образования
          </div>
          <div className="text-center">
            <div className="text-[8.5px] font-bold tracking-wide">КУРСОВАЯ РАБОТА</div>
            <div className="text-[7px] text-slate-700 mt-0.5">14 pt · ГОСТ 7.32 · 1.5 инт.</div>
          </div>
          <div className="flex justify-end">
            <div className="text-[6px] text-slate-600 text-left w-24 leading-tight">
              Выполнил: Иванов И. И.
              <br />
              Руководитель: Петров П. П.
            </div>
          </div>
        </div>
      );

    case 'beamer':
      return (
        <div className="h-28 w-full rounded-md bg-[#fafafa] text-slate-900 shadow-inner border border-black/10 flex flex-col overflow-hidden select-none">
          <div className="bg-[#23373b] text-white px-2.5 py-1.5 text-[8.5px] font-semibold">
            Основная идея доклада
          </div>
          <div className="h-[2px] w-2/3 bg-amber-500" />
          <div className="p-2 space-y-1 flex-1">
            <div className="text-[7px] text-slate-700">• Быстрая локальная сборка</div>
            <div className="text-[7px] text-slate-700">• SyncTeX и вставка графиков</div>
            <div className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[7px] font-mono text-teal-900 text-center">
              ℱ&#123;f&#125;(ω) = ∫ f(t) e^(−iωt) dt
            </div>
          </div>
        </div>
      );

    case 'handwritten':
      return (
        <div
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(147,197,253,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(147,197,253,0.45) 1px, transparent 1px)',
            backgroundSize: '10px 10px',
          }}
          className="relative h-28 w-full rounded-md bg-[#fdfcf7] text-[#1b3b8c] p-2.5 shadow-inner border border-black/10 font-serif italic flex flex-col justify-between overflow-hidden select-none"
        >
          <div className="absolute top-0 bottom-0 right-4 w-[1px] bg-rose-400/75" />
          <div>
            <div className="text-[9.5px] font-semibold underline decoration-[#1b3b8c]/70">
              Конспект лекций
            </div>
            <div className="text-[7.5px] mt-1 leading-tight pr-4">
              1. Живой почерк на клетке 5 мм
            </div>
            <div className="text-[8px] mt-0.5 text-center pr-4">
              ∫ e^(−x²) dx = √π
            </div>
          </div>
          <div className="text-[6.5px] text-[#1b3b8c]/75 pr-4">
            LuaLaTeX · синяя ручка · свой .ttf/.otf
          </div>
        </div>
      );

    case 'custom':
      return (
        <div className="h-28 w-full rounded-md bg-[#111520] text-slate-200 p-2.5 shadow-inner border border-white/10 font-mono flex flex-col justify-between overflow-hidden select-none">
          <div
            style={{ borderColor: accent || '#10b981' }}
            className="border-l-2 pl-2 text-[9px] font-sans font-semibold text-white truncate"
          >
            {title || 'Мой стиль'}
          </div>
          <div className="space-y-0.5 text-[6.5px] text-emerald-300/80 leading-tight">
            <div>\documentclass&#123;...&#125;</div>
            <div className="text-sky-300/80">\usepackage&#123;...&#125;</div>
            <div className="text-slate-400">% Ваша преамбула</div>
          </div>
        </div>
      );

    case 'minimal':
    default:
      return (
        <div className="h-28 w-full rounded-md bg-white text-slate-900 p-2.5 shadow-inner border border-black/10 flex flex-col gap-1.5 overflow-hidden select-none">
          <div className="text-center">
            <div className="text-[9.5px] font-semibold">Новый документ</div>
            <div className="text-[6.5px] text-slate-400">Чистая преамбула</div>
          </div>
          <div className="space-y-1 mt-1">
            <div className="h-1.5 bg-slate-200 rounded w-1/3" />
            <div className="h-1 bg-slate-200 rounded w-full" />
            <div className="h-1 bg-slate-200 rounded w-5/6" />
          </div>
        </div>
      );
  }
};

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  templates,
  workspaceDir,
  currentTexContent,
  onClose,
  onCreate,
  onSaveCustomTemplate,
  onDeleteCustomTemplate,
}) => {
  const [mode, setMode] = useState<'gallery' | 'custom-editor'>('gallery');
  const [name, setName] = useState('');
  const [author, setAuthor] = useState(() => localStorage.getItem('owl:author') || '');
  const [category, setCategory] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id || 'kostrikin');
  const [isCreating, setIsCreating] = useState(false);

  // Custom style editor state
  const [editingStyleId, setEditingStyleId] = useState<string | undefined>(undefined);
  const [styleName, setStyleName] = useState('');
  const [styleSubtitle, setStyleSubtitle] = useState('');
  const [styleDescription, setStyleDescription] = useState('');
  const [styleCategory, setStyleCategory] = useState<TemplateDescriptor['category']>('notes');
  const [styleEngine, setStyleEngine] = useState<TexEngine>('pdflatex');
  const [styleAccent, setStyleAccent] = useState<string>(ACCENT_COLORS[0]);
  const [styleSource, setStyleSource] = useState<string>(DEFAULT_CUSTOM_PREAMBLE);
  const [isSavingStyle, setIsSavingStyle] = useState(false);
  const [loadedFileLabel, setLoadedFileLabel] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mode === 'custom-editor') setMode('gallery');
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onClose]);

  const filtered =
    category === 'all'
      ? templates
      : category === 'custom'
        ? templates.filter((t) => t.isCustom)
        : templates.filter((t) => t.category === category);

  const selectedTemplate = templates.find((t) => t.id === selectedId) || templates[0];

  const openNewStyleEditor = () => {
    setEditingStyleId(undefined);
    setStyleName('');
    setStyleSubtitle('');
    setStyleDescription('');
    setStyleCategory('notes');
    setStyleEngine('pdflatex');
    setStyleAccent(ACCENT_COLORS[0]);
    setStyleSource(DEFAULT_CUSTOM_PREAMBLE);
    setLoadedFileLabel(null);
    setMode('custom-editor');
  };

  const openEditStyleEditor = (tpl: TemplateDescriptor) => {
    setEditingStyleId(tpl.id);
    setStyleName(tpl.name);
    setStyleSubtitle(tpl.subtitle);
    setStyleDescription(tpl.description);
    setStyleCategory(tpl.category);
    setStyleEngine(tpl.recommendedEngine);
    setStyleAccent(tpl.accent);
    setStyleSource(tpl.sourceTex || DEFAULT_CUSTOM_PREAMBLE);
    setLoadedFileLabel(null);
    setMode('custom-editor');
  };

  const handleLoadPreambleFile = async () => {
    const picked = await window.api.pickPreambleFileDialog();
    if (!picked) return;
    setStyleSource(picked.content);
    setLoadedFileLabel(picked.fileName);
    if (!styleName.trim()) {
      setStyleName(picked.fileName.replace(/\.(tex|sty|cls|txt)$/i, ''));
    }
  };

  const handleLoadFromCurrentDoc = () => {
    if (!currentTexContent) return;
    setStyleSource(extractPreambleOnly(currentTexContent));
    setLoadedFileLabel('из текущего документа');
  };

  const handleSaveStyle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!styleSource.trim() || isSavingStyle) return;
    setIsSavingStyle(true);
    try {
      const saved = await onSaveCustomTemplate({
        id: editingStyleId,
        name: styleName.trim() || 'Мой стиль',
        subtitle: styleSubtitle.trim() || 'Пользовательская преамбула',
        description: styleDescription.trim(),
        category: styleCategory,
        recommendedEngine: styleEngine,
        accent: styleAccent,
        sourceTex: styleSource,
      });
      setSelectedId(saved.id);
      setMode('gallery');
    } finally {
      setIsSavingStyle(false);
    }
  };

  const handleSubmitProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate || isCreating) return;
    setIsCreating(true);
    try {
      if (author.trim()) {
        localStorage.setItem('owl:author', author.trim());
      }
      await onCreate(
        name.trim() || selectedTemplate.name,
        author.trim() || 'Автор',
        selectedTemplate.id
      );
      onClose();
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] bg-[#151822] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {mode === 'custom-editor' ? (
          /* ================= CUSTOM STYLE CREATOR ================= */
          <form onSubmit={handleSaveStyle} className="flex-1 flex flex-col min-h-0">
            <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('gallery')}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white bg-white/6 hover:bg-white/10"
                  title="Назад к выбору стиля"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {editingStyleId ? 'Редактировать свой стиль' : 'Создать свой стиль (преамбулу)'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Вставьте преамбулу (или полный .tex шаблон) либо загрузите готовый файл с диска
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Название стиля
                  </label>
                  <input
                    autoFocus
                    required
                    value={styleName}
                    onChange={(e) => setStyleName(e.target.value)}
                    placeholder="Например: Мой конспект по матану / Шаблон кафедры"
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1017] border border-white/12 focus:border-emerald-500/60 text-sm text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Категория
                  </label>
                  <select
                    value={styleCategory}
                    onChange={(e) =>
                      setStyleCategory(e.target.value as TemplateDescriptor['category'])
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1017] border border-white/12 text-sm text-white focus:outline-none"
                  >
                    <option value="textbook">Учебник</option>
                    <option value="notes">Конспект</option>
                    <option value="article">Статья</option>
                    <option value="report">ВУЗ / Отчёт</option>
                    <option value="presentation">Презентация</option>
                    <option value="basic">Базовый</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Краткое описание (опционально)
                  </label>
                  <input
                    value={styleDescription}
                    onChange={(e) => setStyleDescription(e.target.value)}
                    placeholder="Какие пакеты и оформление включает этот стиль"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#0d1017] border border-white/12 text-xs text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <div className="flex-1">
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Движок
                    </label>
                    <select
                      value={styleEngine}
                      onChange={(e) => setStyleEngine(e.target.value as TexEngine)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d1017] border border-white/12 text-xs text-white focus:outline-none"
                    >
                      <option value="pdflatex">pdfLaTeX</option>
                      <option value="xelatex">XeLaTeX</option>
                      <option value="lualatex">LuaLaTeX</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Цвет
                    </label>
                    <div className="flex items-center gap-1 py-1">
                      {ACCENT_COLORS.slice(0, 5).map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setStyleAccent(col)}
                          style={{ backgroundColor: col }}
                          className={`w-5 h-5 rounded-full transition-transform ${
                            styleAccent === col ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Preamble source editor with import actions */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Код преамбулы или полного шаблона LaTeX</span>
                    {loadedFileLabel && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                        загружено: {loadedFileLabel}
                      </span>
                    )}
                  </label>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleLoadPreambleFile}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-white/6 hover:bg-emerald-500/18 text-slate-200 hover:text-emerald-200 border border-white/10 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Загрузить .tex / .sty</span>
                    </button>
                    {currentTexContent && (
                      <button
                        type="button"
                        onClick={handleLoadFromCurrentDoc}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-white/6 hover:bg-white/12 text-slate-300 hover:text-white border border-white/10 transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5 text-sky-400" />
                        <span>Взять из текущего файла</span>
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  value={styleSource}
                  onChange={(e) => setStyleSource(e.target.value)}
                  rows={13}
                  spellCheck={false}
                  placeholder="\documentclass[12pt,a4paper]{article}..."
                  className="w-full p-3 rounded-xl bg-[#0b0e14] border border-white/12 focus:border-emerald-500/60 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none resize-y"
                />
                <p className="text-[11px] text-slate-400">
                  Подсказка: можно вставить <strong>только преамбулу</strong> (до{' '}
                  <code className="text-slate-300">\begin&#123;document&#125;</code>) — каркас
                  документа добавится автоматически. В полном шаблоне можно использовать{' '}
                  <code className="text-emerald-300">&#123;&#123;TITLE&#125;&#125;</code> и{' '}
                  <code className="text-emerald-300">&#123;&#123;AUTHOR&#125;&#125;</code>.
                </p>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-white/8 bg-[#12151d] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMode('gallery')}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={isSavingStyle || !styleSource.trim()}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white"
              >
                {isSavingStyle && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Сохранить стиль</span>
              </button>
            </div>
          </form>
        ) : (
          /* ================= PROJECT & STYLE GALLERY ================= */
          <>
            <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-white">Новый проект</h2>
                  <p className="text-xs text-slate-400">
                    Выберите готовый стиль оформления или создайте собственный из своей преамбулы
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openNewStyleEditor}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Создать свой стиль</span>
                </button>
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitProject} className="flex-1 flex flex-col min-h-0">
              <div className="px-6 pt-4 pb-3 border-b border-white/8 grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0 bg-[#12151d]">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Название проекта
                  </label>
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      selectedTemplate ? `Например: ${selectedTemplate.name}` : 'Мой проект'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1017] border border-white/12 focus:border-emerald-500/60 text-sm text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Автор (для титульного листа)
                  </label>
                  <input
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="И. И. Иванов"
                    className="w-full px-3 py-2 rounded-lg bg-[#0d1017] border border-white/12 focus:border-emerald-500/60 text-sm text-white placeholder-slate-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="px-6 py-2.5 border-b border-white/8 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                      category === cat.id
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-white/4 text-slate-400 hover:text-white border border-transparent hover:bg-white/8'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filtered.map((tpl) => {
                  const isSelected = tpl.id === selectedId;
                  return (
                    <div
                      key={tpl.id}
                      onClick={() => setSelectedId(tpl.id)}
                      className={`group text-left rounded-xl p-3 border transition-all cursor-pointer flex flex-col gap-2.5 ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500/70 ring-1 ring-emerald-500/40 shadow-lg shadow-emerald-950/30'
                          : 'bg-[#1a1e2b] border-white/8 hover:border-white/20 hover:bg-[#1e2332]'
                      }`}
                    >
                      <div className="relative">
                        <TemplateMiniPreview
                          kind={tpl.previewKind}
                          accent={tpl.accent}
                          title={tpl.name}
                        />
                        <span
                          style={{ backgroundColor: tpl.accent }}
                          className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9.5px] font-semibold text-white shadow"
                        >
                          {tpl.isCustom ? 'Мой стиль' : tpl.categoryLabel}
                        </span>
                        {isSelected && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>

                      <div className="flex items-start justify-between gap-1 min-w-0">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{tpl.subtitle}</div>
                        </div>

                        {tpl.isCustom && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditStyleEditor(tpl);
                              }}
                              title="Редактировать стиль"
                              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm(`Удалить пользовательский стиль «${tpl.name}»?`)) {
                                  onDeleteCustomTemplate(tpl.id);
                                }
                              }}
                              title="Удалить стиль"
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-white/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <p className="text-[11.5px] text-slate-300/90 leading-relaxed line-clamp-3 flex-1">
                        {tpl.description}
                      </p>

                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {tpl.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded bg-white/6 text-[10px] text-slate-300 font-mono"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* Card shortcut to create a custom style */}
                <button
                  type="button"
                  onClick={openNewStyleEditor}
                  className="rounded-xl p-4 border-2 border-dashed border-white/12 hover:border-emerald-500/50 bg-white/[0.02] hover:bg-emerald-500/[0.05] flex flex-col items-center justify-center text-center gap-2 min-h-[210px] transition-all"
                >
                  <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <Plus className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="text-sm font-semibold text-slate-200">Создать свой стиль</div>
                  <p className="text-[11px] text-slate-400 max-w-[190px]">
                    Напишите преамбулу, вставьте код или подгрузите .tex / .sty файл
                  </p>
                </button>
              </div>

              <div className="px-6 py-3.5 border-t border-white/8 bg-[#12151d] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 min-w-0">
                  <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate" title={workspaceDir}>
                    Сохранится в: <span className="font-mono text-slate-300">{workspaceDir}</span>
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8"
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-sm"
                  >
                    {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Создать проект</span>
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
