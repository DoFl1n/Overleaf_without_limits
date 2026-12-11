import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  PenTool,
  Undo2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  Sparkles,
  FilePlus2,
  Save,
  Eye,
  EyeOff,
  ScanLine,
  Loader2,
  Check,
} from 'lucide-react';
import type { Point2D } from '../utils/graphTikz';
import {
  CHAR_GROUPS,
  compileHandwritingOtf,
  extractGlyphsFromScanFile,
  GUIDE_ASCENDER_Y,
  GUIDE_BASELINE_Y,
  GUIDE_DESCENDER_Y,
  GUIDE_XHEIGHT_Y,
  isDrawingEmpty,
  renderPrintableSheetDataUrl,
  type GlyphDrawing,
  type HandwritingGlyphMap,
  type PenStroke,
} from '../utils/handwritingFontBuilder';

interface HandwritingFontModalProps {
  activeProjectRoot: string | null;
  onClose: () => void;
  onApplyToCurrentProject: (fontName: string, otfBytes: Uint8Array) => Promise<void>;
  onCreateNotebookWithFont: (fontName: string, otfBytes: Uint8Array) => Promise<void>;
}

const PAD_SIZE = 340;

function emptyDrawing(): GlyphDrawing {
  return { strokes: [], contours: [] };
}

function strokesToSvgPaths(drawing: GlyphDrawing, size: number) {
  const strokeEls = drawing.strokes.map((st, idx) => {
    const sw = Math.max(2, st.radius * 2 * size);
    if (st.points.length === 1) {
      const p = st.points[0];
      return (
        <circle
          key={`st-${idx}`}
          cx={p.x * size}
          cy={p.y * size}
          r={sw / 2}
          fill="#1b3b8c"
        />
      );
    }
    const d = st.points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * size).toFixed(1)} ${(p.y * size).toFixed(1)}`)
      .join(' ');
    return (
      <path
        key={`st-${idx}`}
        d={d}
        fill="none"
        stroke="#1b3b8c"
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  });

  const contourEls = (drawing.contours || []).map((c, idx) => {
    if (c.length < 3) return null;
    const d =
      c
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * size).toFixed(1)} ${(p.y * size).toFixed(1)}`)
        .join(' ') + ' Z';
    return <path key={`ct-${idx}`} d={d} fill="#1b3b8c" fillRule="evenodd" />;
  });

  return (
    <>
      {contourEls}
      {strokeEls}
    </>
  );
}

export const HandwritingFontModal: React.FC<HandwritingFontModalProps> = ({
  activeProjectRoot,
  onClose,
  onApplyToCurrentProject,
  onCreateNotebookWithFont,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const fontFileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'draw' | 'scan'>('draw');
  const [fontName, setFontName] = useState<string>('MyHandwriting');
  const [groupId, setGroupId] = useState<string>(CHAR_GROUPS[0].id);
  const [selectedChar, setSelectedChar] = useState<string>(CHAR_GROUPS[0].chars[0]);
  const [variantIdx, setVariantIdx] = useState<0 | 1 | 2>(0);
  const [penRadius, setPenRadius] = useState<number>(0.022);
  const [showGhostGuide, setShowGhostGuide] = useState<boolean>(true);
  const [previewText, setPreviewText] = useState<string>('Привет! Конспект по матану 2026');

  const [glyphMap, setGlyphMap] = useState<HandwritingGlyphMap>({});
  const [draftStroke, setDraftStroke] = useState<PenStroke | null>(null);
  const [scanTargetVariant, setScanTargetVariant] = useState<0 | 1 | 2>(0);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [draftSavedBadge, setDraftSavedBadge] = useState<boolean>(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Load saved handwriting draft on mount
  useEffect(() => {
    window.api
      .loadHandwritingDraft()
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as {
          fontName?: string;
          glyphMap?: HandwritingGlyphMap;
        };
        if (parsed.fontName) setFontName(parsed.fontName);
        if (parsed.glyphMap) setGlyphMap(parsed.glyphMap);
      })
      .catch(() => {});
  }, []);

  const currentGroup = useMemo(
    () => CHAR_GROUPS.find((g) => g.id === groupId) || CHAR_GROUPS[0],
    [groupId]
  );

  const currentDrawing: GlyphDrawing = useMemo(() => {
    const arr = glyphMap[selectedChar];
    return arr?.[variantIdx] ?? emptyDrawing();
  }, [glyphMap, selectedChar, variantIdx]);

  const stats = useMemo(() => {
    let chars = 0;
    let variants = 0;
    for (const arr of Object.values(glyphMap)) {
      if (!arr) continue;
      const filled = arr.filter((d) => !isDrawingEmpty(d)).length;
      if (filled > 0) {
        chars++;
        variants += filled;
      }
    }
    return { chars, variants };
  }, [glyphMap]);

  const updateCurrentDrawing = (updater: (prev: GlyphDrawing) => GlyphDrawing) => {
    setGlyphMap((prev) => {
      const existing = prev[selectedChar] ? [...prev[selectedChar]] : [null, null, null];
      while (existing.length < 3) existing.push(null);
      const nextDrawing = updater(existing[variantIdx] ?? emptyDrawing());
      existing[variantIdx] = isDrawingEmpty(nextDrawing) ? null : nextDrawing;
      return { ...prev, [selectedChar]: existing };
    });
  };

  const getNormalizedPoint = (clientX: number, clientY: number): Point2D => {
    const el = svgRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.98, (clientY - rect.top) / rect.height));
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDraftStroke({ points: [pt], radius: penRadius });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draftStroke) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    const last = draftStroke.points[draftStroke.points.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.008) {
      setDraftStroke((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
    }
  };

  const handlePointerUp = () => {
    if (!draftStroke) return;
    const committed = draftStroke;
    setDraftStroke(null);
    updateCurrentDrawing((prev) => ({
      ...prev,
      strokes: [...prev.strokes, committed],
    }));
  };

  const stepChar = (delta: number) => {
    const list = currentGroup.chars;
    const idx = list.indexOf(selectedChar);
    const nextIdx = (idx + delta + list.length) % list.length;
    setSelectedChar(list[nextIdx]);
  };

  const handleSaveDraft = async () => {
    await window.api.saveHandwritingDraft(
      JSON.stringify({ fontName, glyphMap })
    );
    setDraftSavedBadge(true);
    window.setTimeout(() => setDraftSavedBadge(false), 1800);
  };

  const handleDownloadBlankSheet = () => {
    const url = renderPrintableSheetDataUrl();
    const a = document.createElement('a');
    a.href = url;
    a.download = 'overleaf-handwriting-sheet-A4.png';
    a.click();
  };

  const handleScanUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanning(true);
    setScanStatus(null);
    try {
      const { glyphs, extractedCount, markersFound } = await extractGlyphsFromScanFile(file);
      if (extractedCount === 0) {
        setScanStatus(
          'Не удалось распознать заполненные ячейки. Убедитесь, что буквы написаны тёмной ручкой на скачанном выше бланке А4.'
        );
        return;
      }
      setGlyphMap((prev) => {
        const next = { ...prev };
        for (const [ch, drawing] of Object.entries(glyphs)) {
          const arr = next[ch] ? [...next[ch]] : [null, null, null];
          while (arr.length < 3) arr.push(null);
          arr[scanTargetVariant] = drawing;
          next[ch] = arr;
        }
        return next;
      });
      setScanStatus(
        (markersFound
          ? `Угловые метки найдены! Распознано символов: ${extractedCount} (Вариант ${scanTargetVariant + 1}).`
          : `Внимание: угловые чёрные метки бланка А4 не найдены — проверьте, что загружен именно наш скачанный бланк без сильного перекоса (распознано ячеек: ${extractedCount}).`) +
          ' Перейдите на вкладку «Рисовать буквы», чтобы проверить.'
      );
    } catch (err: unknown) {
      setScanStatus(
        `Ошибка обработки скана: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsScanning(false);
      e.target.value = '';
    }
  };

  const handleUploadReadyFont = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isCompiling) return;
    setIsCompiling(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const cleanName = file.name || 'CustomHandwriting.ttf';
      if (activeProjectRoot) {
        await onApplyToCurrentProject(cleanName, bytes);
      } else {
        await onCreateNotebookWithFont(cleanName, bytes);
      }
      onClose();
    } finally {
      setIsCompiling(false);
      e.target.value = '';
    }
  };

  const handleClearAllGlyphs = async () => {
    if (!confirm('Очистить все нарисованные и загруженные символы?')) return;
    setGlyphMap({});
    await window.api.saveHandwritingDraft(JSON.stringify({ fontName, glyphMap: {} }));
  };

  const buildFontOrAlert = (): Uint8Array | null => {
    if (stats.chars === 0) {
      alert('Сначала нарисуйте хотя бы несколько букв или загрузите заполненный бланк А4.');
      return null;
    }
    const compiled = compileHandwritingOtf(fontName, glyphMap);
    return compiled.otfBytes;
  };

  const handleDownloadOtf = () => {
    const bytes = buildFontOrAlert();
    if (!bytes) return;
    const blob = new Blob([new Uint8Array(bytes)], { type: 'font/otf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fontName.replace(/[^\w-]+/g, '_') || 'MyHandwriting'}.otf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCompileAndApply = async (createNewNotebook: boolean) => {
    const bytes = buildFontOrAlert();
    if (!bytes || isCompiling) return;
    setIsCompiling(true);
    try {
      await window.api.saveHandwritingDraft(JSON.stringify({ fontName, glyphMap }));
      if (createNewNotebook) {
        await onCreateNotebookWithFont(fontName, bytes);
      } else {
        await onApplyToCurrentProject(fontName, bytes);
      }
      onClose();
    } finally {
      setIsCompiling(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[92vh] bg-[#151822] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between bg-[#13161f] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
              <PenTool className="w-4 h-4 text-blue-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Генератор своего почерка (.otf с вариативностью 1–3 на букву)
              </h2>
              <p className="text-[11px] text-slate-400">
                100% без ИИ: нарисуйте буквы здесь или загрузите фото бланка А4 — приложение само соберёт OpenType-шрифт для «Рукописной тетради»
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={fontName}
              onChange={(e) => setFontName(e.target.value)}
              title="Имя создаваемого шрифта"
              placeholder="MyHandwriting"
              className="w-36 px-2.5 py-1 rounded-md bg-[#0c0f16] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-blue-500/60"
            />
            <button
              type="button"
              onClick={handleSaveDraft}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-white/6 hover:bg-white/12 text-slate-200 border border-white/10"
            >
              {draftSavedBadge ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Save className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{draftSavedBadge ? 'Сохранено' : 'Черновик'}</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode tabs + stats */}
        <div className="px-5 py-2 border-b border-white/8 bg-[#181c27] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('draw')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                tab === 'draw'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Рисовать буквы</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                tab === 'scan'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Скан / фото бланка А4</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span>
              Готово символов:{' '}
              <span className="text-emerald-300 font-semibold">{stats.chars}</span> · всего
              глифов-вариантов:{' '}
              <span className="text-blue-300 font-semibold">{stats.variants}</span>
            </span>
            {stats.chars > 0 && (
              <button
                type="button"
                onClick={handleClearAllGlyphs}
                className="px-2 py-0.5 rounded bg-rose-500/12 hover:bg-rose-500/22 text-rose-300 border border-rose-500/25 text-[11px]"
              >
                Очистить всё
              </button>
            )}
          </div>
        </div>

        {/* Main body */}
        {tab === 'scan' ? (
          <div className="flex-1 overflow-y-auto p-8 flex flex-col items-center justify-center">
            <div className="max-w-2xl w-full space-y-5">
              <div className="p-5 rounded-2xl bg-[#1a1f2e] border border-white/10 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  Шаг 1. Скачайте печатный бланк А4 (88 символов)
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Распечатайте лист (или откройте его на iPad / планшете), впишите символы тёмной
                  ручкой в ячейки поверх голубой строки и сделайте ровное фото/скан.
                </p>
                <button
                  type="button"
                  onClick={handleDownloadBlankSheet}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/16 text-white border border-white/15"
                >
                  <Download className="w-4 h-4 text-blue-400" />
                  <span>Скачать бланк А4 (PNG, 200 DPI)</span>
                </button>
              </div>

              <div className="p-5 rounded-2xl bg-[#1a1f2e] border border-white/10 space-y-3">
                <h3 className="text-sm font-semibold text-white">
                  Шаг 2. Загрузите заполненный лист для автоматической векторизации
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Встроенный алгоритм (адаптивная бинаризация + Marching Squares) сам найдёт угловые
                  метки, отфильтрует голубые линии сетки и превратит ваши буквы в чистые векторные
                  контуры. Можно загрузить до 3 разных заполненных бланков в Варианты 1, 2 и 3!
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-300">
                    <span>Импортировать в:</span>
                    {([0, 1, 2] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setScanTargetVariant(v)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                          scanTargetVariant === v
                            ? 'bg-blue-600 text-white'
                            : 'bg-white/6 text-slate-300 hover:bg-white/12'
                        }`}
                      >
                        Вариант {v + 1}
                      </button>
                    ))}
                  </div>

                  <input
                    ref={scanInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleScanUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => scanInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white"
                  >
                    {isScanning ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>{isScanning ? 'Векторизация...' : 'Загрузить скан / фото'}</span>
                  </button>
                </div>

                {scanStatus && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200">
                    {scanStatus}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Left character palette */}
            <aside className="w-80 bg-[#12151d] border-r border-white/8 flex flex-col p-3 space-y-3 overflow-hidden shrink-0">
              <div className="flex flex-wrap gap-1">
                {CHAR_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setGroupId(g.id);
                      setSelectedChar(g.chars[0]);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      groupId === g.id
                        ? 'bg-blue-600/25 text-blue-200 border border-blue-500/40'
                        : 'bg-white/4 text-slate-400 hover:text-white border border-transparent'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-6 gap-1.5 content-start pr-1">
                {currentGroup.chars.map((ch) => {
                  const arr = glyphMap[ch];
                  const count = arr ? arr.filter((d) => !isDrawingEmpty(d)).length : 0;
                  const isSel = selectedChar === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setSelectedChar(ch)}
                      className={`relative h-10 rounded-lg border text-sm font-semibold flex items-center justify-center transition-all ${
                        isSel
                          ? 'bg-blue-600 text-white border-blue-400 shadow-md'
                          : count > 0
                            ? 'bg-emerald-500/12 text-emerald-200 border-emerald-500/35 hover:bg-emerald-500/20'
                            : 'bg-[#191d2a] text-slate-300 border-white/8 hover:border-white/20'
                      }`}
                    >
                      <span>{ch}</span>
                      {count > 0 && (
                        <span className="absolute bottom-0.5 right-1 text-[9px] font-mono text-emerald-300">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/6 text-[10.5px] text-slate-400 leading-relaxed">
                Совет: нарисуйте по <strong>2–3 варианта</strong> для частых букв (а, е, и, н, о, р, с, т) — LuaLaTeX будет случайно чередовать их, а недорисованные символы временно подхватятся из встроенного рукописного шрифта.
              </div>
            </aside>

            {/* Right drawing pad + live preview strip */}
            <div className="flex-1 flex flex-col bg-[#1b1f2c] min-w-0 overflow-hidden">
              {/* Pad toolbar */}
              <div className="px-4 py-2 border-b border-white/8 bg-[#151924] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => stepChar(-1)}
                    className="p-1.5 rounded-md bg-white/6 hover:bg-white/12 text-slate-200"
                    title="Предыдущий символ"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="px-3 py-1 rounded-md bg-blue-500/15 border border-blue-500/30 text-sm font-bold text-white min-w-[44px] text-center">
                    {selectedChar}
                  </div>
                  <button
                    type="button"
                    onClick={() => stepChar(1)}
                    className="p-1.5 rounded-md bg-white/6 hover:bg-white/12 text-slate-200"
                    title="Следующий символ"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <div className="h-4 w-px bg-white/10 mx-1" />

                  <div className="flex items-center gap-1">
                    {([0, 1, 2] as const).map((v) => {
                      const filled = !isDrawingEmpty(glyphMap[selectedChar]?.[v]);
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setVariantIdx(v)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1 ${
                            variantIdx === v
                              ? 'bg-blue-600 text-white'
                              : filled
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-white/5 text-slate-400 hover:text-white'
                          }`}
                        >
                          <span>Вар. {v + 1}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-xs">
                  <label className="flex items-center gap-1.5 text-slate-300">
                    <span className="text-[11px] text-slate-400">Перо:</span>
                    <input
                      type="range"
                      min={0.012}
                      max={0.04}
                      step={0.002}
                      value={penRadius}
                      onChange={(e) => setPenRadius(parseFloat(e.target.value))}
                      className="w-20 accent-blue-500"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowGhostGuide((v) => !v)}
                    title="Показать / скрыть фоновую букву-подсказку"
                    className={`p-1.5 rounded-md border ${
                      showGhostGuide
                        ? 'bg-white/10 text-white border-white/15'
                        : 'bg-white/4 text-slate-400 border-white/8'
                    }`}
                  >
                    {showGhostGuide ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateCurrentDrawing((prev) => ({
                        ...prev,
                        strokes: prev.strokes.slice(0, -1),
                      }))
                    }
                    disabled={currentDrawing.strokes.length === 0}
                    title="Отменить последний штрих"
                    className="p-1.5 rounded-md bg-white/6 hover:bg-white/12 disabled:opacity-40 text-slate-200"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => updateCurrentDrawing(() => emptyDrawing())}
                    disabled={isDrawingEmpty(currentDrawing)}
                    title="Очистить текущий вариант"
                    className="p-1.5 rounded-md bg-white/6 hover:bg-rose-500/20 disabled:opacity-40 text-slate-200 hover:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Drawing Canvas */}
              <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${PAD_SIZE} ${PAD_SIZE}`}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="w-[330px] h-[330px] bg-[#fdfcf7] rounded-2xl shadow-2xl border-2 border-blue-500/30 cursor-crosshair touch-none select-none"
                >
                  {/* 5mm-like squared notebook grid */}
                  <g stroke="#d6e4f5" strokeWidth="1">
                    {Array.from({ length: 13 }, (_, i) => {
                      const pos = (i * PAD_SIZE) / 12;
                      return (
                        <React.Fragment key={i}>
                          <line x1={pos} y1={0} x2={pos} y2={PAD_SIZE} />
                          <line x1={0} y1={pos} x2={PAD_SIZE} y2={pos} />
                        </React.Fragment>
                      );
                    })}
                  </g>

                  {/* Typography guide lines */}
                  <line
                    x1={0}
                    y1={GUIDE_ASCENDER_Y * PAD_SIZE}
                    x2={PAD_SIZE}
                    y2={GUIDE_ASCENDER_Y * PAD_SIZE}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <line
                    x1={0}
                    y1={GUIDE_XHEIGHT_Y * PAD_SIZE}
                    x2={PAD_SIZE}
                    y2={GUIDE_XHEIGHT_Y * PAD_SIZE}
                    stroke="#60a5fa"
                    strokeDasharray="5 4"
                    strokeWidth="1.2"
                  />
                  <line
                    x1={0}
                    y1={GUIDE_BASELINE_Y * PAD_SIZE}
                    x2={PAD_SIZE}
                    y2={GUIDE_BASELINE_Y * PAD_SIZE}
                    stroke="#2563eb"
                    strokeWidth="1.6"
                  />
                  <line
                    x1={0}
                    y1={GUIDE_DESCENDER_Y * PAD_SIZE}
                    x2={PAD_SIZE}
                    y2={GUIDE_DESCENDER_Y * PAD_SIZE}
                    stroke="#f43f5e"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                    opacity="0.55"
                  />

                  {/* Subtle guide labels */}
                  <text x={8} y={GUIDE_XHEIGHT_Y * PAD_SIZE - 4} fontSize="9" fill="#64748b">
                    высота строчных
                  </text>
                  <text x={8} y={GUIDE_BASELINE_Y * PAD_SIZE - 4} fontSize="9" fill="#2563eb">
                    линия строки
                  </text>

                  {/* Faint ghost reference glyph */}
                  {showGhostGuide && (
                    <text
                      x={PAD_SIZE / 2}
                      y={GUIDE_BASELINE_Y * PAD_SIZE}
                      fontSize={PAD_SIZE * 0.56}
                      fontFamily="Georgia, serif"
                      fontStyle="italic"
                      textAnchor="middle"
                      fill="#94a3b8"
                      opacity="0.22"
                    >
                      {selectedChar}
                    </text>
                  )}

                  {/* Committed strokes & scan contours */}
                  {strokesToSvgPaths(currentDrawing, PAD_SIZE)}

                  {/* Active stroke in progress */}
                  {draftStroke &&
                    strokesToSvgPaths({ strokes: [draftStroke], contours: [] }, PAD_SIZE)}
                </svg>
              </div>

              {/* Live Notebook Preview Strip */}
              <div className="px-4 py-3 border-t border-white/10 bg-[#131722] space-y-2 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-slate-400 shrink-0">
                    Проверка почерка:
                  </span>
                  <input
                    value={previewText}
                    onChange={(e) => setPreviewText(e.target.value)}
                    className="flex-1 px-2.5 py-1 rounded-md bg-[#0c0f16] border border-white/10 text-xs text-white focus:outline-none"
                  />
                </div>
                <div
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(147,197,253,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(147,197,253,0.4) 1px, transparent 1px)',
                    backgroundSize: '14px 14px',
                  }}
                  className="h-14 px-3 rounded-lg bg-[#fdfcf7] border border-black/15 flex items-center flex-wrap overflow-hidden"
                >
                  {Array.from(previewText).map((ch, idx) => {
                    if (ch === ' ') {
                      return <span key={idx} className="inline-block w-3" />;
                    }
                    const arr = glyphMap[ch]?.filter((d): d is GlyphDrawing => !isDrawingEmpty(d));
                    if (!arr || arr.length === 0) {
                      return (
                        <span
                          key={idx}
                          className="inline-block text-[#1b3b8c]/45 font-serif italic text-lg px-[1px]"
                        >
                          {ch}
                        </span>
                      );
                    }
                    const picked = arr[idx % arr.length];
                    const jitterY = ((idx * 17) % 5) - 2;
                    return (
                      <svg
                        key={idx}
                        viewBox="0 0 40 40"
                        style={{ transform: `translateY(${jitterY * 0.6}px)` }}
                        className="w-7 h-9 -mx-1 shrink-0"
                      >
                        {strokesToSvgPaths(picked, 40)}
                      </svg>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/8 bg-[#12151d] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <input
              ref={fontFileInputRef}
              type="file"
              accept=".ttf,.otf"
              onChange={handleUploadReadyFont}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fontFileInputRef.current?.click()}
              disabled={isCompiling}
              title="Загрузить готовый файл шрифта (.ttf или .otf), например сгенерированный ИИ или Calligraphr"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 border border-violet-500/35"
            >
              <Upload className="w-3.5 h-3.5 text-violet-400" />
              <span>Загрузить готовый .ttf / .otf</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadOtf}
              disabled={stats.chars === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-white/5 hover:bg-white/10 disabled:opacity-40 text-slate-200 border border-white/10"
            >
              <Download className="w-3.5 h-3.5 text-slate-300" />
              <span>Скачать .otf</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8"
            >
              Закрыть
            </button>

            {activeProjectRoot && (
              <button
                type="button"
                disabled={stats.chars === 0 || isCompiling}
                onClick={() => handleCompileAndApply(false)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600/25 hover:bg-blue-600/35 disabled:opacity-50 text-blue-200 border border-blue-500/35"
              >
                {isCompiling ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Подключить к текущему проекту</span>
              </button>
            )}

            <button
              type="button"
              disabled={stats.chars === 0 || isCompiling}
              onClick={() => handleCompileAndApply(true)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow-sm"
            >
              {isCompiling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FilePlus2 className="w-3.5 h-3.5" />
              )}
              <span>Создать тетрадь с моим почерком</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
