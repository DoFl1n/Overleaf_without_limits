import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Code2,
  Copy,
  Check,
  Sparkles,
  Activity,
  Table2,
  Layers,
  AlertCircle,
  Wand2,
} from 'lucide-react';
import { GRAPH_COLORS, type Point2D } from '../utils/graphTikz';
import {
  compileOdeExpr,
  detectSingularSolutions,
  formatDerivativeName,
  generateOdeTikzCode,
  ODE_PRESETS,
  solveCauchyProblems,
  type OdeInitialCondition,
  type OdePreset,
  type OdeSolveConfig,
} from '../utils/odeSolver';
import {
  parseLatexSelection,
  type ParsedOdeSelection,
} from '../utils/latexFormulaParser';

interface OdeVisualizerModalProps {
  initialOde?: ParsedOdeSelection | null;
  onClose: () => void;
  onInsertTikz: (tikzCode: string, requiredPackages: string[]) => Promise<void>;
}

const SVG_W = 660;
const SVG_H = 490;
const PAD = 38;

function makeIcId(): string {
  return `ic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getColorHex(colorId: string): string {
  return GRAPH_COLORS.find((c) => c.id === colorId)?.hex || '#2563eb';
}

const COLOR_CYCLE = ['blue', 'emerald', 'violet', 'orange', 'black'];

function makeDefaultIcsForOrder(order: number): OdeInitialCondition[] {
  if (order === 1) {
    return [
      { id: makeIcId(), x0: 0, yInit: [0.5], colorId: 'blue' },
      { id: makeIcId(), x0: 0, yInit: [1.5], colorId: 'emerald' },
      { id: makeIcId(), x0: 0, yInit: [-1], colorId: 'violet' },
    ];
  }
  const init1 = Array.from({ length: order }, (_, k) => (k === 0 ? 1 : 0));
  const init2 = Array.from({ length: order }, (_, k) => (k === 1 ? 1 : 0));
  return [
    { id: makeIcId(), x0: 0, yInit: init1, colorId: 'blue' },
    { id: makeIcId(), x0: 0, yInit: init2, colorId: 'emerald' },
  ];
}

export const OdeVisualizerModal: React.FC<OdeVisualizerModalProps> = ({
  initialOde,
  onClose,
  onInsertTikz,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const initialPreset = ODE_PRESETS[0];

  const [config, setConfig] = useState<OdeSolveConfig>(() => {
    if (initialOde) {
      return {
        order: initialOde.order,
        rhsExpr: initialOde.rhsExpr,
        xMin: initialOde.order === 1 ? -4 : 0,
        xMax: initialOde.order === 1 ? 4 : 10,
        yMin: -4,
        yMax: 4,
        showSlopeField: initialOde.order === 1,
        slopeDensity: 16,
        detectSingular: true,
        showDerivative: false,
        phasePortrait: false,
        tikzScale: 0.85,
        wrapInFigure: true,
        caption: `Решение задачи Коши $${initialOde.displayTex}$`,
      };
    }
    return {
      order: initialPreset.order,
      rhsExpr: initialPreset.rhsExpr,
      xMin: initialPreset.xMin,
      xMax: initialPreset.xMax,
      yMin: initialPreset.yMin,
      yMax: initialPreset.yMax,
      showSlopeField: true,
      slopeDensity: 16,
      detectSingular: true,
      showDerivative: false,
      phasePortrait: false,
      tikzScale: 0.85,
      wrapInFigure: true,
      caption: `Интегральные кривые уравнения $${initialPreset.equationDisplay}$`,
    };
  });

  const [ics, setIcs] = useState<OdeInitialCondition[]>(() => {
    if (initialOde) {
      if (initialOde.initialCondition) {
        return [
          {
            id: makeIcId(),
            x0: initialOde.initialCondition.x0,
            yInit: initialOde.initialCondition.yInit,
            colorId: 'blue',
          },
        ];
      }
      return makeDefaultIcsForOrder(initialOde.order);
    }
    return initialPreset.initialConditions.map((item) => ({
      id: makeIcId(),
      x0: item.x0,
      yInit: item.yInit,
      colorId: item.colorId,
    }));
  });

  const [activeNote, setActiveNote] = useState<string>(
    initialOde
      ? `Распознано из выделения LaTeX: ОДУ ${initialOde.order}-го порядка (${formatDerivativeName(initialOde.order)} = ${initialOde.rhsExpr}).`
      : initialPreset.note
  );
  const [fullEqInput, setFullEqInput] = useState<string>('');
  const [fullEqError, setFullEqError] = useState<string | null>(null);

  const [newX0, setNewX0] = useState<string>('0');
  const [newYInit, setNewYInit] = useState<string[]>(() =>
    Array.from({ length: Math.max(1, config.order) }, (_, k) => (k === 0 ? '1' : '0'))
  );

  const [cursorInfo, setCursorInfo] = useState<{ x: number; y: number; slope?: number } | null>(
    null
  );
  const [bottomPanel, setBottomPanel] = useState<'none' | 'tikz' | 'table'>('none');
  const [copied, setCopied] = useState(false);
  const [isInserting, setIsInserting] = useState(false);

  const setOrder = (nextOrderRaw: number) => {
    const nextOrder = Math.max(1, Math.min(8, Math.round(nextOrderRaw)));
    setConfig((c) => ({
      ...c,
      order: nextOrder,
      phasePortrait: nextOrder === 1 ? false : c.phasePortrait,
      showSlopeField: nextOrder === 1 ? c.showSlopeField : false,
    }));
    setNewYInit((prev) =>
      Array.from({ length: nextOrder }, (_, k) => prev[k] ?? (k === 0 ? '1' : '0'))
    );
    setIcs((prev) =>
      prev.map((ic) => ({
        ...ic,
        yInit: Array.from({ length: nextOrder }, (_, k) => ic.yInit[k] ?? 0),
      }))
    );
  };

  const handleParseFullEquation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullEqInput.trim()) return;
    const parsed = parseLatexSelection(fullEqInput);
    if (!parsed || parsed.kind !== 'ode') {
      setFullEqError(
        'Не удалось распознать ОДУ. Пример: y\'\'\' + 0.2*y\'\' + y\' = sin(x) или \\frac{d^4 y}{dx^4} + y = 0'
      );
      return;
    }
    setFullEqError(null);
    setConfig((c) => ({
      ...c,
      order: parsed.order,
      rhsExpr: parsed.rhsExpr,
      showSlopeField: parsed.order === 1,
      phasePortrait: false,
      caption: `Решение задачи Коши $${parsed.displayTex}$`,
    }));
    setNewYInit(
      Array.from({ length: parsed.order }, (_, k) =>
        String(parsed.initialCondition?.yInit[k] ?? (k === 0 ? 1 : 0))
      )
    );
    if (parsed.initialCondition) {
      setIcs([
        {
          id: makeIcId(),
          x0: parsed.initialCondition.x0,
          yInit: parsed.initialCondition.yInit,
          colorId: 'blue',
        },
      ]);
    } else {
      setIcs(makeDefaultIcsForOrder(parsed.order));
    }
    setActiveNote(
      `Распознано ОДУ ${parsed.order}-го порядка: ${formatDerivativeName(parsed.order)} = ${parsed.rhsExpr}`
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const exprCheck = useMemo(() => compileOdeExpr(config.rhsExpr), [config.rhsExpr]);

  // Narrow memo dependencies strictly to numerical solver parameters (not caption/scale/cursor!)
  const { results: curves } = useMemo(
    () => solveCauchyProblems(ics, config),
    [
      ics,
      config.order,
      config.rhsExpr,
      config.xMin,
      config.xMax,
      config.yMin,
      config.yMax,
      config.phasePortrait,
      config.showDerivative,
    ]
  );

  const singulars = useMemo(
    () => detectSingularSolutions(config),
    [
      config.order,
      config.rhsExpr,
      config.xMin,
      config.xMax,
      config.yMin,
      config.yMax,
      config.detectSingular,
    ]
  );

  // Only regenerate TikZ string when drawer is visible or exporting (still cheap with memo)
  const tikzCode = useMemo(
    () => generateOdeTikzCode(curves, singulars, config),
    [curves, singulars, config]
  );

  const viewBounds = useMemo(() => {
    if (config.order >= 2 && config.phasePortrait) {
      return {
        xMin: config.yMin,
        xMax: config.yMax,
        yMin: config.yMin,
        yMax: config.yMax,
      };
    }
    return {
      xMin: config.xMin,
      xMax: config.xMax,
      yMin: config.yMin,
      yMax: config.yMax,
    };
  }, [config.order, config.phasePortrait, config.xMin, config.xMax, config.yMin, config.yMax]);

  const innerW = SVG_W - PAD * 2;
  const innerH = SVG_H - PAD * 2;

  const mathToSvg = (p: Point2D): Point2D => {
    const xRange = Math.max(0.01, viewBounds.xMax - viewBounds.xMin);
    const yRange = Math.max(0.01, viewBounds.yMax - viewBounds.yMin);
    return {
      x: PAD + ((p.x - viewBounds.xMin) / xRange) * innerW,
      y: PAD + ((viewBounds.yMax - p.y) / yRange) * innerH,
    };
  };

  const svgToMath = (clientX: number, clientY: number): Point2D => {
    const el = svgRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * SVG_W;
    const sy = ((clientY - rect.top) / rect.height) * SVG_H;
    const xRange = Math.max(0.01, viewBounds.xMax - viewBounds.xMin);
    const yRange = Math.max(0.01, viewBounds.yMax - viewBounds.yMin);
    return {
      x: Number((viewBounds.xMin + ((sx - PAD) / innerW) * xRange).toFixed(2)),
      y: Number((viewBounds.yMax - ((sy - PAD) / innerH) * yRange).toFixed(2)),
    };
  };

  const applyPreset = (preset: OdePreset) => {
    setConfig((prev) => ({
      ...prev,
      order: preset.order,
      rhsExpr: preset.rhsExpr,
      xMin: preset.xMin,
      xMax: preset.xMax,
      yMin: preset.yMin,
      yMax: preset.yMax,
      showSlopeField: preset.order === 1,
      phasePortrait: false,
      caption: `Решение задачи Коши (${preset.name})`,
    }));
    setNewYInit(Array.from({ length: preset.order }, (_, k) => (k === 0 ? '1' : '0')));
    setIcs(
      preset.initialConditions.map((item) => ({
        id: makeIcId(),
        x0: item.x0,
        yInit: item.yInit,
        colorId: item.colorId,
      }))
    );
    setActiveNote(preset.note);
  };

  const handleAddIc = (e: React.FormEvent) => {
    e.preventDefault();
    const x0 = parseFloat(newX0);
    if (Number.isNaN(x0)) return;
    const yInit = Array.from({ length: config.order }, (_, k) => {
      const val = parseFloat(newYInit[k] ?? '0');
      return Number.isNaN(val) ? 0 : val;
    });
    setIcs((prev) => [
      ...prev,
      {
        id: makeIcId(),
        x0,
        yInit,
        colorId: COLOR_CYCLE[prev.length % COLOR_CYCLE.length],
      },
    ]);
  };

  const handleGenerateFamily = () => {
    const x0 = parseFloat(newX0);
    const baseX = Number.isNaN(x0) ? (config.xMin + config.xMax) / 2 : x0;
    const count = 7;
    const margin = (config.yMax - config.yMin) * 0.1;
    const yLow = config.yMin + margin;
    const yHigh = config.yMax - margin;
    const generated: OdeInitialCondition[] = [];
    for (let i = 0; i < count; i++) {
      const y0 = Number((yLow + ((yHigh - yLow) * i) / (count - 1)).toFixed(2));
      const yInit = Array.from({ length: config.order }, (_, k) => (k === 0 ? y0 : 0));
      generated.push({
        id: makeIcId(),
        x0: Number(baseX.toFixed(2)),
        yInit,
        colorId: COLOR_CYCLE[i % COLOR_CYCLE.length],
      });
    }
    setIcs(generated);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = svgToMath(e.clientX, e.clientY);
    if (
      pt.x < viewBounds.xMin ||
      pt.x > viewBounds.xMax ||
      pt.y < viewBounds.yMin ||
      pt.y > viewBounds.yMax
    ) {
      return;
    }

    if (config.order >= 2 && config.phasePortrait) {
      const yInit = Array.from({ length: config.order }, (_, k) =>
        k === 0 ? pt.x : k === 1 ? pt.y : 0
      );
      setIcs((prev) => [
        ...prev,
        {
          id: makeIcId(),
          x0: config.xMin,
          yInit,
          colorId: COLOR_CYCLE[prev.length % COLOR_CYCLE.length],
        },
      ]);
      return;
    }

    const yInit = Array.from({ length: config.order }, (_, k) => {
      if (k === 0) return pt.y;
      const parsed = parseFloat(newYInit[k] ?? '0');
      return Number.isNaN(parsed) ? 0 : parsed;
    });
    setIcs((prev) => [
      ...prev,
      {
        id: makeIcId(),
        x0: pt.x,
        yInit,
        colorId: COLOR_CYCLE[prev.length % COLOR_CYCLE.length],
      },
    ]);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = svgToMath(e.clientX, e.clientY);
    let slope: number | undefined;
    if (config.order === 1 && exprCheck.fn) {
      const v = exprCheck.fn(pt.x, [pt.y]);
      if (Number.isFinite(v)) slope = v;
    }
    setCursorInfo({ x: pt.x, y: pt.y, slope });
  };

  const computeTicks = (min: number, max: number): number[] => {
    const span = Math.max(0.1, max - min);
    const rawStep = span / 8;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
    const ticks: number[] = [];
    const start = Math.ceil(min / step) * step;
    for (let v = start; v <= max + step * 0.001; v += step) {
      const clean = Math.round(v * 1000) / 1000;
      ticks.push(Object.is(clean, -0) ? 0 : clean);
    }
    return ticks;
  };

  const xTicks = useMemo(
    () => computeTicks(viewBounds.xMin, viewBounds.xMax),
    [viewBounds.xMin, viewBounds.xMax]
  );
  const yTicks = useMemo(
    () => computeTicks(viewBounds.yMin, viewBounds.yMax),
    [viewBounds.yMin, viewBounds.yMax]
  );

  const slopeSegments = useMemo(() => {
    if (config.order !== 1 || !config.showSlopeField || !exprCheck.fn) return [];
    const nx = config.slopeDensity;
    const ny = Math.max(8, Math.round(nx * 0.78));
    const dx = (viewBounds.xMax - viewBounds.xMin) / nx;
    const dy = (viewBounds.yMax - viewBounds.yMin) / ny;
    const segPx = 8.5;
    const segs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    for (let ix = 0; ix <= nx; ix++) {
      const x = viewBounds.xMin + ix * dx;
      for (let iy = 0; iy <= ny; iy++) {
        const y = viewBounds.yMin + iy * dy;
        const slope = exprCheck.fn(x, [y]);
        if (!Number.isFinite(slope)) continue;

        const pCenter = mathToSvg({ x, y });
        const pStep = mathToSvg({ x: x + 0.01, y: y + 0.01 * slope });
        const vx = pStep.x - pCenter.x;
        const vy = pStep.y - pCenter.y;
        const len = Math.hypot(vx, vy);
        if (len < 1e-6) continue;
        const ux = (vx / len) * segPx;
        const uy = (vy / len) * segPx;

        segs.push({
          x1: pCenter.x - ux,
          y1: pCenter.y - uy,
          x2: pCenter.x + ux,
          y2: pCenter.y + uy,
        });
      }
    }
    return segs;
  }, [config.order, config.showSlopeField, config.slopeDensity, exprCheck.fn, viewBounds]);

  const originSvg = mathToSvg({ x: 0, y: 0 });

  const pointsToPath = (pts: Point2D[]): string => {
    if (pts.length < 2) return '';
    return pts
      .map((p, idx) => {
        const sp = mathToSvg(p);
        return `${idx === 0 ? 'M' : 'L'} ${sp.x.toFixed(1)} ${sp.y.toFixed(1)}`;
      })
      .join(' ');
  };

  const handleCopyTikz = async () => {
    await navigator.clipboard.writeText(tikzCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleInsert = async () => {
    if (isInserting) return;
    setIsInserting(true);
    try {
      const pkgs = config.wrapInFigure ? ['tikz', 'float'] : ['tikz'];
      await onInsertTikz(tikzCode, pkgs);
      onClose();
    } finally {
      setIsInserting(false);
    }
  };

  const tableRows = useMemo(() => {
    const first = curves[0];
    if (!first || first.samples.length === 0) return [];
    const total = first.samples.length;
    const step = Math.max(1, Math.floor(total / 24));
    const rows = [];
    for (let i = 0; i < total; i += step) {
      rows.push(first.samples[i]);
    }
    if (rows[rows.length - 1] !== first.samples[total - 1]) {
      rows.push(first.samples[total - 1]);
    }
    return rows;
  }, [curves]);

  const formatIcSummary = (ic: OdeInitialCondition): string => {
    const parts = ic.yInit
      .slice(0, config.order)
      .map((v, k) => `${formatDerivativeName(k)}(${ic.x0})=${v}`);
    return parts.join(', ');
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
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <Activity className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Визуализатор ОДУ произвольного порядка (RK45 + особые решения)
              </h2>
              <p className="text-[11px] text-slate-400">
                Любой порядок n ≥ 1, ввод в виде y^(n) = f(...) или произвольной формулы LaTeX, поиск особых решений и экспорт в TikZ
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

        {/* Presets strip */}
        <div className="px-4 py-2 border-b border-white/8 bg-[#181c27] flex items-center gap-1.5 overflow-x-auto shrink-0">
          <span className="text-[11px] text-slate-400 mr-1 shrink-0">Примеры:</span>
          {ODE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              className="px-2.5 py-1 rounded-md text-[11px] bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-200 border border-white/8 hover:border-amber-500/35 whitespace-nowrap transition-colors"
            >
              <span className="font-semibold">{p.name}</span>{' '}
              <span className="font-mono text-slate-400">({p.equationDisplay})</span>
            </button>
          ))}
        </div>

        {/* Main body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left sidebar */}
          <aside className="w-84 bg-[#12151d] border-r border-white/8 flex flex-col overflow-y-auto p-3.5 space-y-3.5 shrink-0">
            {/* Smart free-form / LaTeX equation parser */}
            <form
              onSubmit={handleParseFullEquation}
              className="p-2.5 rounded-xl bg-amber-500/6 border border-amber-500/20 space-y-1.5"
            >
              <div className="text-[11px] font-medium text-amber-200 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Вставить любое ОДУ (обычное или LaTeX)</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  value={fullEqInput}
                  onChange={(e) => setFullEqInput(e.target.value)}
                  placeholder="y''' + 0.2*y'' + y' = sin(x)"
                  className="flex-1 px-2 py-1 rounded-md bg-[#0d1017] border border-white/12 font-mono text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/60"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-600 hover:bg-amber-500 text-white shrink-0"
                >
                  Разобрать
                </button>
              </div>
              {fullEqError && <p className="text-[10px] text-rose-400">{fullEqError}</p>}
            </form>

            {/* Order selector (1..8) & explicit RHS */}
            <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">Порядок ОДУ (n):</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setOrder(n)}
                      className={`w-6 h-6 rounded text-xs font-semibold transition-colors ${
                        config.order === n
                          ? 'bg-amber-600 text-white'
                          : 'bg-white/6 text-slate-300 hover:bg-white/12'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={config.order}
                    onChange={(e) => setOrder(parseInt(e.target.value, 10) || 1)}
                    title="Произвольный порядок от 1 до 8"
                    className="w-10 h-6 px-1 text-center rounded bg-[#0d1017] border border-white/12 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-amber-300 font-semibold shrink-0">
                    {formatDerivativeName(config.order)} =
                  </span>
                  <input
                    value={config.rhsExpr}
                    onChange={(e) => {
                      setConfig((c) => ({ ...c, rhsExpr: e.target.value }));
                      setActiveNote('');
                    }}
                    placeholder={
                      config.order === 1 ? '2*sqrt(abs(y))' : "-y - 0.2*y' - 0.1*y''"
                    }
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0d1017] border border-white/12 focus:border-amber-500/60 font-mono text-xs text-white focus:outline-none"
                  />
                </div>
                {exprCheck.error ? (
                  <p className="mt-1 text-[10.5px] text-rose-400">{exprCheck.error}</p>
                ) : (
                  <p className="mt-1 text-[10px] text-slate-500">
                    Доступны: <code className="text-slate-300">x</code>,{' '}
                    <code className="text-slate-300">y</code>
                    {config.order > 1 && (
                      <>
                        ,{' '}
                        <code className="text-slate-300">
                          {Array.from(
                            { length: Math.min(config.order - 1, 4) },
                            (_, k) => formatDerivativeName(k + 1)
                          ).join(', ')}
                        </code>{' '}
                        (или <code className="text-slate-300">y1, y2, ...</code>)
                      </>
                    )}
                  </p>
                )}
              </div>

              {activeNote && (
                <div className="p-2 rounded-lg bg-amber-500/8 border border-amber-500/20 text-[10.5px] text-amber-200/90 leading-relaxed">
                  {activeNote}
                </div>
              )}
            </div>

            {/* Interval & Display options */}
            <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2 text-xs">
              <div className="font-semibold text-slate-200">Отрезок и область графика</div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="text-[10.5px] text-slate-400">
                  x min
                  <input
                    type="number"
                    step="0.5"
                    value={config.xMin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, xMin: parseFloat(e.target.value) || -4 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
                <label className="text-[10.5px] text-slate-400">
                  x max
                  <input
                    type="number"
                    step="0.5"
                    value={config.xMax}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, xMax: parseFloat(e.target.value) || 4 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
                <label className="text-[10.5px] text-slate-400">
                  y min
                  <input
                    type="number"
                    step="0.5"
                    value={config.yMin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, yMin: parseFloat(e.target.value) || -4 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
                <label className="text-[10.5px] text-slate-400">
                  y max
                  <input
                    type="number"
                    step="0.5"
                    value={config.yMax}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, yMax: parseFloat(e.target.value) || 4 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
              </div>

              <div className="space-y-1.5 pt-1 text-[11.5px] text-slate-300">
                {config.order === 1 && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.showSlopeField}
                      onChange={(e) =>
                        setConfig((c) => ({ ...c, showSlopeField: e.target.checked }))
                      }
                      className="accent-amber-500"
                    />
                    <span>Поле направлений (изоклины)</span>
                  </label>
                )}

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.detectSingular}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, detectSingular: e.target.checked }))
                    }
                    className="accent-rose-500"
                  />
                  <span>Искать особые решения и равновесия</span>
                </label>

                {config.order >= 2 && (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showDerivative}
                        disabled={config.phasePortrait}
                        onChange={(e) =>
                          setConfig((c) => ({ ...c, showDerivative: e.target.checked }))
                        }
                        className="accent-amber-500"
                      />
                      <span>Показать y&apos;(x) (пунктир)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.phasePortrait}
                        onChange={(e) =>
                          setConfig((c) => ({ ...c, phasePortrait: e.target.checked }))
                        }
                        className="accent-amber-500"
                      />
                      <span>Фазовый портрет (y, y&apos;)</span>
                    </label>
                  </>
                )}
              </div>
            </div>

            {/* Detected singular solutions */}
            {config.detectSingular && (
              <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                  <span>Особые решения и равновесия ({singulars.length})</span>
                </div>
                {singulars.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    В заданной области особые решения и стационарные прямые не обнаружены.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {singulars.map((s) => (
                      <div
                        key={s.id}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center gap-2 ${
                          s.kind === 'singular'
                            ? 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                            : s.kind === 'equilibrium-stable'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            s.kind === 'singular'
                              ? 'bg-rose-500'
                              : s.kind === 'equilibrium-stable'
                                ? 'bg-emerald-400'
                                : 'bg-amber-400'
                          }`}
                        />
                        <span className="font-medium truncate">{s.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Dynamic N-th order Cauchy initial conditions */}
            <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">
                  Начальные условия ({ics.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleGenerateFamily}
                    title="Построить семейство из 7 интегральных кривых"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/8 hover:bg-white/14 text-[10.5px] text-slate-200"
                  >
                    <Layers className="w-3 h-3 text-amber-400" />
                    <span>Семейство</span>
                  </button>
                  {ics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIcs([])}
                      title="Очистить кривые"
                      className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-white/8"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={handleAddIc} className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="text-[10px] text-slate-400">
                    x₀
                    <input
                      type="number"
                      step="0.1"
                      value={newX0}
                      onChange={(e) => setNewX0(e.target.value)}
                      className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                    />
                  </label>
                  {Array.from({ length: config.order }, (_, k) => (
                    <label key={k} className="text-[10px] text-slate-400">
                      {formatDerivativeName(k)}(x₀)
                      <input
                        type="number"
                        step="0.1"
                        value={newYInit[k] ?? '0'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewYInit((prev) => {
                            const next = prev.slice();
                            next[k] = val;
                            return next;
                          });
                        }}
                        className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                      />
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-medium bg-amber-600/25 hover:bg-amber-600/35 text-amber-200 border border-amber-500/35"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Добавить задачу Коши</span>
                </button>
              </form>

              <p className="text-[10.5px] text-slate-400">
                Или кликните в любую точку на графике справа, чтобы выпустить кривую решения.
              </p>

              <div className="space-y-1 max-h-36 overflow-y-auto">
                {ics.map((ic) => (
                  <div
                    key={ic.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-[#0f131b] border border-white/6 text-[10.5px] font-mono"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        style={{ backgroundColor: getColorHex(ic.colorId) }}
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                      />
                      <span className="truncate text-slate-200" title={formatIcSummary(ic)}>
                        {formatIcSummary(ic)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIcs((prev) => prev.filter((item) => item.id !== ic.id))}
                      className="p-0.5 text-slate-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          {/* Right interactive SVG plot */}
          <div className="flex-1 flex flex-col bg-[#1b1f2c] min-w-0 overflow-hidden">
            <div className="flex-1 relative flex items-center justify-center p-4 overflow-hidden">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                onClick={handleCanvasClick}
                onPointerMove={handlePointerMove}
                onPointerLeave={() => setCursorInfo(null)}
                className="w-full h-full max-w-[820px] max-h-[600px] bg-white rounded-xl shadow-2xl border border-black/20 cursor-crosshair select-none"
              >
                <defs>
                  <clipPath id="ode-clip">
                    <rect x={PAD} y={PAD} width={innerW} height={innerH} />
                  </clipPath>
                  <marker
                    id="ode-axis-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#1e293b" />
                  </marker>
                </defs>

                {/* Grid */}
                <g stroke="#e2e8f0" strokeWidth="1">
                  {xTicks.map((x) => {
                    const sx = mathToSvg({ x, y: 0 }).x;
                    return (
                      <line key={`gx-${x}`} x1={sx} y1={PAD} x2={sx} y2={PAD + innerH} />
                    );
                  })}
                  {yTicks.map((y) => {
                    const sy = mathToSvg({ x: 0, y }).y;
                    return (
                      <line key={`gy-${y}`} x1={PAD} y1={sy} x2={PAD + innerW} y2={sy} />
                    );
                  })}
                </g>

                <rect
                  x={PAD}
                  y={PAD}
                  width={innerW}
                  height={innerH}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />

                {/* Axes & tick labels */}
                <g>
                  {viewBounds.yMin <= 0 && viewBounds.yMax >= 0 && (
                    <>
                      <line
                        x1={PAD}
                        y1={originSvg.y}
                        x2={PAD + innerW + 14}
                        y2={originSvg.y}
                        stroke="#1e293b"
                        strokeWidth="1.5"
                        markerEnd="url(#ode-axis-arrow)"
                      />
                      <text
                        x={PAD + innerW + 18}
                        y={originSvg.y + 4}
                        fontSize="13"
                        fontStyle="italic"
                        fill="#0f172a"
                      >
                        {config.order >= 2 && config.phasePortrait ? 'y' : 'x'}
                      </text>
                    </>
                  )}
                  {viewBounds.xMin <= 0 && viewBounds.xMax >= 0 && (
                    <>
                      <line
                        x1={originSvg.x}
                        y1={PAD + innerH}
                        x2={originSvg.x}
                        y2={PAD - 14}
                        stroke="#1e293b"
                        strokeWidth="1.5"
                        markerEnd="url(#ode-axis-arrow)"
                      />
                      <text
                        x={originSvg.x - 4}
                        y={PAD - 18}
                        fontSize="13"
                        fontStyle="italic"
                        fill="#0f172a"
                      >
                        {config.order >= 2 && config.phasePortrait ? "y'" : 'y'}
                      </text>
                    </>
                  )}

                  {xTicks.map((x) => {
                    const sx = mathToSvg({ x, y: 0 }).x;
                    return (
                      <text
                        key={`lx-${x}`}
                        x={sx}
                        y={PAD + innerH + 15}
                        fontSize="10"
                        textAnchor="middle"
                        fill="#475569"
                      >
                        {x}
                      </text>
                    );
                  })}
                  {yTicks.map((y) => {
                    const sy = mathToSvg({ x: 0, y }).y;
                    return (
                      <text
                        key={`ly-${y}`}
                        x={PAD - 7}
                        y={sy + 3}
                        fontSize="10"
                        textAnchor="end"
                        fill="#475569"
                      >
                        {y}
                      </text>
                    );
                  })}
                </g>

                {/* Clipped slope field, integral curves, singular solutions */}
                <g clipPath="url(#ode-clip)">
                  {slopeSegments.length > 0 && (
                    <g stroke="#94a3b8" strokeWidth="1.15" strokeLinecap="round" opacity="0.72">
                      {slopeSegments.map((seg, i) => (
                        <line key={i} x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} />
                      ))}
                    </g>
                  )}

                  {curves.map((c) => {
                    const hex = getColorHex(c.ic.colorId);
                    const d = pointsToPath(c.points);
                    const dDeriv = c.derivativePoints ? pointsToPath(c.derivativePoints) : '';
                    return (
                      <g key={c.ic.id}>
                        {d && (
                          <path
                            d={d}
                            fill="none"
                            stroke={hex}
                            strokeWidth="2.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {dDeriv && (
                          <path
                            d={dDeriv}
                            fill="none"
                            stroke={hex}
                            strokeWidth="1.7"
                            strokeDasharray="6 4"
                            opacity="0.75"
                          />
                        )}
                      </g>
                    );
                  })}

                  {!(config.order >= 2 && config.phasePortrait) &&
                    singulars.map((s) => {
                      const d = pointsToPath(s.points);
                      if (!d) return null;
                      const stroke =
                        s.kind === 'singular'
                          ? '#e11d48'
                          : s.kind === 'equilibrium-stable'
                            ? '#059669'
                            : '#d97706';
                      const dash =
                        s.kind === 'singular'
                          ? '9 4 2 4'
                          : s.kind === 'equilibrium-stable'
                            ? '6 4'
                            : '3 4';
                      return (
                        <path
                          key={s.id}
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={s.kind === 'singular' ? 3.2 : 2.2}
                          strokeDasharray={dash}
                          strokeLinecap="round"
                        />
                      );
                    })}

                  {curves.map((c) => {
                    const hex = getColorHex(c.ic.colorId);
                    const pt =
                      config.order >= 2 && config.phasePortrait
                        ? mathToSvg({ x: c.ic.yInit[0] ?? 0, y: c.ic.yInit[1] ?? 0 })
                        : mathToSvg({ x: c.ic.x0, y: c.ic.yInit[0] ?? 0 });
                    return (
                      <circle
                        key={`dot-${c.ic.id}`}
                        cx={pt.x}
                        cy={pt.y}
                        r="4.2"
                        fill={hex}
                        stroke="#ffffff"
                        strokeWidth="1.8"
                      />
                    );
                  })}
                </g>
              </svg>

              {cursorInfo && (
                <div className="pointer-events-none absolute bottom-6 right-6 px-2.5 py-1 rounded-md bg-[#111318]/90 border border-white/12 text-[11px] font-mono text-amber-300 shadow-lg">
                  x = {cursorInfo.x.toFixed(2)}, y = {cursorInfo.y.toFixed(2)}
                  {cursorInfo.slope !== undefined && ` · y' = ${cursorInfo.slope.toFixed(2)}`}
                </div>
              )}
            </div>

            {bottomPanel === 'tikz' && (
              <div className="h-44 border-t border-white/10 bg-[#0d1017] flex flex-col shrink-0">
                <div className="px-3 py-1.5 border-b border-white/8 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-mono">Сгенерированный код TikZ (LaTeX)</span>
                  <button
                    type="button"
                    onClick={handleCopyTikz}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'Скопировано' : 'Копировать'}</span>
                  </button>
                </div>
                <pre className="flex-1 overflow-auto p-3 text-[11px] font-mono text-emerald-200/90 leading-relaxed">
                  {tikzCode}
                </pre>
              </div>
            )}

            {bottomPanel === 'table' && (
              <div className="h-44 border-t border-white/10 bg-[#0d1017] flex flex-col shrink-0">
                <div className="px-3 py-1.5 border-b border-white/8 text-[11px] text-slate-400">
                  Численная таблица решения для первой задачи Коши ({ics[0] ? formatIcSummary(ics[0]) : '—'})
                </div>
                <div className="flex-1 overflow-auto px-3 py-1">
                  {tableRows.length === 0 ? (
                    <div className="text-xs text-slate-500 py-4 text-center">
                      Нет точек для отображения
                    </div>
                  ) : (
                    <table className="w-full text-[11px] font-mono text-left">
                      <thead className="text-slate-400 border-b border-white/8">
                        <tr>
                          <th className="py-1 pr-4">x</th>
                          {Array.from({ length: Math.min(config.order, 4) }, (_, k) => (
                            <th key={k} className="py-1 pr-4">
                              {formatDerivativeName(k)}(x)
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="text-slate-200 divide-y divide-white/5">
                        {tableRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-0.5 pr-4">{row.x.toFixed(4)}</td>
                            {Array.from({ length: Math.min(config.order, 4) }, (_, k) => (
                              <td
                                key={k}
                                className={`py-0.5 pr-4 ${k === 0 ? 'text-emerald-300' : 'text-slate-400'}`}
                              >
                                {(row.state[k] ?? 0).toFixed(5)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/8 bg-[#12151d] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBottomPanel((p) => (p === 'tikz' ? 'none' : 'tikz'))}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                bottomPanel === 'tikz'
                  ? 'bg-white/12 text-white border-white/20'
                  : 'bg-white/4 text-slate-300 border-white/10 hover:bg-white/8'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Код TikZ</span>
            </button>

            <button
              type="button"
              onClick={() => setBottomPanel((p) => (p === 'table' ? 'none' : 'table'))}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                bottomPanel === 'table'
                  ? 'bg-white/12 text-white border-white/20'
                  : 'bg-white/4 text-slate-300 border-white/10 hover:bg-white/8'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Таблица значений</span>
            </button>

            <button
              type="button"
              onClick={handleCopyTikz}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-white/4 hover:bg-white/10 text-slate-300 border border-white/10"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Скопировано' : 'Копировать TikZ'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/8"
            >
              Закрыть
            </button>
            <button
              type="button"
              onClick={handleInsert}
              disabled={isInserting || !exprCheck.fn}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Вставить в LaTeX (TikZ)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
