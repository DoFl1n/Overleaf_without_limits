import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  PenTool,
  Minus,
  MoveUpRight,
  Circle as CircleIcon,
  Dot,
  Type,
  Plus,
  Undo2,
  Trash2,
  Code2,
  Copy,
  Check,
  Magnet,
  FunctionSquare,
  Sparkles,
} from 'lucide-react';
import {
  compileMathExpr,
  generateTikzCode,
  GRAPH_COLORS,
  sampleFormulaSegments,
  simplifyFreehandStroke,
  type GraphObject,
  type GraphSceneConfig,
  type LineWidth,
  type Point2D,
  type StrokeStyle,
} from '../utils/graphTikz';

import type { ParsedFunctionSelection } from '../utils/latexFormulaParser';

type DrawTool = 'freehand' | 'line' | 'arrow' | 'circle' | 'point' | 'label';

interface GraphStudioModalProps {
  initialFormula?: ParsedFunctionSelection | null;
  onClose: () => void;
  onInsertTikz: (tikzCode: string, requiredPackages: string[]) => Promise<void>;
}

const FORMULA_PRESETS = [
  { label: 'sin(x)', expr: 'sin(x)', texLabel: '$y = \\sin x$' },
  { label: 'x² − 1', expr: 'x^2 - 1', texLabel: '$y = x^2 - 1$' },
  { label: '1/x', expr: '1/x', texLabel: '$y = 1/x$' },
  { label: 'e^(−x²/2)', expr: 'exp(-x^2/2)', texLabel: '$y = e^{-x^2/2}$' },
  { label: 'ln(x)', expr: 'ln(x)', texLabel: '$y = \\ln x$' },
  { label: '|x|', expr: 'abs(x)', texLabel: '$y = |x|$' },
];

const SVG_WIDTH = 640;
const SVG_HEIGHT = 480;

function makeId(): string {
  return `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getColorHex(colorId: string): string {
  return GRAPH_COLORS.find((c) => c.id === colorId)?.hex || '#2563eb';
}

function strokeDashArray(style: StrokeStyle): string | undefined {
  if (style === 'dashed') return '7 5';
  if (style === 'dotted') return '2 4';
  return undefined;
}

function strokePx(width: LineWidth): number {
  if (width === 'thin') return 1.5;
  if (width === 'very thick') return 3.6;
  return 2.4;
}

/**
 * Converts a sequence of SVG points into a smooth Catmull-Rom cubic Bezier SVG path
 * matching TikZ `plot[smooth]`.
 */
function toSmoothSvgPath(pts: Point2D[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const GraphStudioModal: React.FC<GraphStudioModalProps> = ({
  initialFormula,
  onClose,
  onInsertTikz,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [config, setConfig] = useState<GraphSceneConfig>({
    xMin: -5,
    xMax: 5,
    yMin: -4,
    yMax: 4,
    showGrid: true,
    showAxes: true,
    showTicks: true,
    xLabel: '$x$',
    yLabel: '$y$',
    tikzScale: 0.85,
    wrapInFigure: true,
    caption: initialFormula ? `График $${initialFormula.displayTex}$` : 'График функции',
  });

  const [objects, setObjects] = useState<GraphObject[]>(() =>
    initialFormula
      ? [
          {
            id: makeId(),
            kind: 'formula',
            expr: initialFormula.expr,
            colorId: 'blue',
            strokeStyle: 'solid',
            lineWidth: 'very thick',
            label: `$${initialFormula.displayTex}$`,
          },
        ]
      : []
  );
  const [tool, setTool] = useState<DrawTool>('freehand');
  const [colorId, setColorId] = useState<string>('blue');
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>('solid');
  const [lineWidth, setLineWidth] = useState<LineWidth>('thick');
  const [snapToGrid, setSnapToGrid] = useState<boolean>(false);
  const [freehandMonotonic, setFreehandMonotonic] = useState<boolean>(false);
  const [freehandSmoothing, setFreehandSmoothing] = useState<number>(0.14);
  const [circleFill, setCircleFill] = useState<boolean>(true);
  const [pointHollow, setPointHollow] = useState<boolean>(false);

  // Formula constructor inputs
  const [formulaExpr, setFormulaExpr] = useState<string>(initialFormula?.expr || 'sin(x)');
  const [formulaDomainMin, setFormulaDomainMin] = useState<string>('');
  const [formulaDomainMax, setFormulaDomainMax] = useState<string>('');
  const [formulaLabel, setFormulaLabel] = useState<string>(
    initialFormula ? `$${initialFormula.displayTex}$` : '$y = \\sin x$'
  );

  // Pending label/point prompt
  const [pendingLabelPrompt, setPendingLabelPrompt] = useState<{
    kind: 'point' | 'label';
    pos: Point2D;
    text: string;
  } | null>(null);

  // Interactive drawing draft state
  const [cursorMath, setCursorMath] = useState<Point2D | null>(null);
  const [draftFreehand, setDraftFreehand] = useState<Point2D[] | null>(null);
  const [draftAnchor, setDraftAnchor] = useState<Point2D | null>(null);
  const [draftEnd, setDraftEnd] = useState<Point2D | null>(null);

  const [showTikzPreview, setShowTikzPreview] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isInserting, setIsInserting] = useState<boolean>(false);

  const formulaCheck = useMemo(() => compileMathExpr(formulaExpr), [formulaExpr]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Coordinate transforms (preserving visual aspect ratio evenly via uniform scale inside SVG)
  const pad = 34;
  const innerW = SVG_WIDTH - pad * 2;
  const innerH = SVG_HEIGHT - pad * 2;

  const mathToSvg = (p: Point2D): Point2D => {
    const xRange = Math.max(0.1, config.xMax - config.xMin);
    const yRange = Math.max(0.1, config.yMax - config.yMin);
    return {
      x: pad + ((p.x - config.xMin) / xRange) * innerW,
      y: pad + ((config.yMax - p.y) / yRange) * innerH,
    };
  };

  // Pre-sample formula curves and label anchors once per object/bounds change (never on mouse move!)
  const sampledFormulas = useMemo(() => {
    const map = new Map<string, { paths: string[]; labelPos: Point2D | null }>();
    const xRange = Math.max(0.1, config.xMax - config.xMin);
    const yRange = Math.max(0.1, config.yMax - config.yMin);
    const toSvg = (pt: Point2D): Point2D => ({
      x: pad + ((pt.x - config.xMin) / xRange) * innerW,
      y: pad + ((config.yMax - pt.y) / yRange) * innerH,
    });

    for (const obj of objects) {
      if (obj.kind !== 'formula') continue;
      const segs = sampleFormulaSegments(obj.expr, config, obj.domainMin, obj.domainMax, 200);
      const paths = segs.map((seg) =>
        seg
          .map((pt, idx) => {
            const sp = toSvg(pt);
            return `${idx === 0 ? 'M' : 'L'} ${sp.x.toFixed(1)} ${sp.y.toFixed(1)}`;
          })
          .join(' ')
      );
      const lastSeg = segs[segs.length - 1];
      const anchor = lastSeg?.[Math.floor(lastSeg.length * 0.78)];
      map.set(obj.id, { paths, labelPos: anchor ? toSvg(anchor) : null });
    }
    return map;
  }, [objects, config.xMin, config.xMax, config.yMin, config.yMax]);

  const svgToMath = (clientX: number, clientY: number, applySnap = false): Point2D => {
    const el = svgRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const sy = ((clientY - rect.top) / rect.height) * SVG_HEIGHT;
    const xRange = Math.max(0.1, config.xMax - config.xMin);
    const yRange = Math.max(0.1, config.yMax - config.yMin);
    let mx = config.xMin + ((sx - pad) / innerW) * xRange;
    let my = config.yMax - ((sy - pad) / innerH) * yRange;
    if (applySnap) {
      mx = Math.round(mx * 2) / 2;
      my = Math.round(my * 2) / 2;
    }
    return { x: Number(mx.toFixed(2)), y: Number(my.toFixed(2)) };
  };

  const radiusToSvgRxRy = (r: number) => {
    const xRange = Math.max(0.1, config.xMax - config.xMin);
    const yRange = Math.max(0.1, config.yMax - config.yMin);
    return {
      rx: (r / xRange) * innerW,
      ry: (r / yRange) * innerH,
    };
  };

  const handleAddFormula = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formulaCheck.fn) return;
    const dMin = formulaDomainMin.trim() !== '' ? parseFloat(formulaDomainMin) : undefined;
    const dMax = formulaDomainMax.trim() !== '' ? parseFloat(formulaDomainMax) : undefined;
    setObjects((prev) => [
      ...prev,
      {
        id: makeId(),
        kind: 'formula',
        expr: formulaExpr.trim(),
        domainMin: dMin !== undefined && !Number.isNaN(dMin) ? dMin : undefined,
        domainMax: dMax !== undefined && !Number.isNaN(dMax) ? dMax : undefined,
        colorId,
        strokeStyle,
        lineWidth,
        label: formulaLabel.trim() || undefined,
      },
    ]);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = svgToMath(e.clientX, e.clientY, tool !== 'freehand' && snapToGrid);

    if (tool === 'freehand') {
      setDraftFreehand([pt]);
    } else if (tool === 'line' || tool === 'arrow' || tool === 'circle') {
      setDraftAnchor(pt);
      setDraftEnd(pt);
    } else if (tool === 'point') {
      setPendingLabelPrompt({ kind: 'point', pos: pt, text: '$A$' });
    } else if (tool === 'label') {
      setPendingLabelPrompt({ kind: 'label', pos: pt, text: '$y = f(x)$' });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = svgToMath(e.clientX, e.clientY, tool !== 'freehand' && snapToGrid);
    setCursorMath(pt);

    if (tool === 'freehand' && draftFreehand) {
      const last = draftFreehand[draftFreehand.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.06) {
        setDraftFreehand((prev) => (prev ? [...prev, pt] : [pt]));
      }
    } else if ((tool === 'line' || tool === 'arrow' || tool === 'circle') && draftAnchor) {
      setDraftEnd(pt);
    }
  };

  const handlePointerUp = () => {
    if (tool === 'freehand' && draftFreehand) {
      if (draftFreehand.length >= 2) {
        const simplified = simplifyFreehandStroke(
          draftFreehand,
          freehandSmoothing,
          freehandMonotonic
        );
        if (simplified.length >= 2) {
          setObjects((prev) => [
            ...prev,
            {
              id: makeId(),
              kind: 'freehand',
              points: simplified,
              colorId,
              strokeStyle,
              lineWidth,
              smooth: true,
            },
          ]);
        }
      }
      setDraftFreehand(null);
    } else if ((tool === 'line' || tool === 'arrow') && draftAnchor && draftEnd) {
      if (Math.hypot(draftEnd.x - draftAnchor.x, draftEnd.y - draftAnchor.y) > 0.1) {
        setObjects((prev) => [
          ...prev,
          {
            id: makeId(),
            kind: 'line',
            from: draftAnchor,
            to: draftEnd,
            arrow: tool === 'arrow' ? 'end' : 'none',
            colorId,
            strokeStyle,
            lineWidth,
          },
        ]);
      }
      setDraftAnchor(null);
      setDraftEnd(null);
    } else if (tool === 'circle' && draftAnchor && draftEnd) {
      const r = Math.hypot(draftEnd.x - draftAnchor.x, draftEnd.y - draftAnchor.y);
      if (r > 0.12) {
        setObjects((prev) => [
          ...prev,
          {
            id: makeId(),
            kind: 'circle',
            center: draftAnchor,
            radius: Number(r.toFixed(2)),
            fill: circleFill,
            colorId,
            strokeStyle,
            lineWidth,
          },
        ]);
      }
      setDraftAnchor(null);
      setDraftEnd(null);
    }
  };

  const confirmPendingPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLabelPrompt) return;
    if (pendingLabelPrompt.kind === 'point') {
      setObjects((prev) => [
        ...prev,
        {
          id: makeId(),
          kind: 'point',
          pos: pendingLabelPrompt.pos,
          hollow: pointHollow,
          colorId,
          label: pendingLabelPrompt.text.trim() || undefined,
        },
      ]);
    } else if (pendingLabelPrompt.text.trim()) {
      setObjects((prev) => [
        ...prev,
        {
          id: makeId(),
          kind: 'label',
          pos: pendingLabelPrompt.pos,
          text: pendingLabelPrompt.text.trim(),
          colorId,
        },
      ]);
    }
    setPendingLabelPrompt(null);
  };

  const tikzCode = useMemo(() => generateTikzCode(objects, config), [objects, config]);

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

  const xTicks = useMemo(() => {
    const arr: number[] = [];
    for (let x = Math.ceil(config.xMin); x <= Math.floor(config.xMax); x++) {
      arr.push(x);
    }
    return arr;
  }, [config.xMin, config.xMax]);

  const yTicks = useMemo(() => {
    const arr: number[] = [];
    for (let y = Math.ceil(config.yMin); y <= Math.floor(config.yMax); y++) {
      arr.push(y);
    }
    return arr;
  }, [config.yMin, config.yMax]);

  const originSvg = mathToSvg({ x: 0, y: 0 });
  const clipRect = {
    x: pad,
    y: pad,
    w: innerW,
    h: innerH,
  };

  const describeObject = (obj: GraphObject): string => {
    switch (obj.kind) {
      case 'formula':
        return `f(x) = ${obj.expr}`;
      case 'freehand':
        return `Кривая от руки (${obj.points.length} т.)`;
      case 'line':
        return `${obj.arrow === 'none' ? 'Прямая' : 'Вектор'} (${obj.from.x}, ${obj.from.y}) → (${obj.to.x}, ${obj.to.y})`;
      case 'circle':
        return `Окружность (${obj.center.x}, ${obj.center.y}), r=${obj.radius}`;
      case 'point':
        return `Точка ${obj.label || ''} (${obj.pos.x}, ${obj.pos.y})`;
      case 'label':
        return `Подпись ${obj.text}`;
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[90vh] bg-[#151822] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between bg-[#13161f] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <FunctionSquare className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Конструктор графиков и чертежей (TikZ)
              </h2>
              <p className="text-[11px] text-slate-400">
                Стройте функции по формуле, рисуйте от руки, добавляйте прямые и окружности — экспорт в чистый векторный LaTeX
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

        {/* Drawing tools bar */}
        <div className="px-4 py-2 border-b border-white/8 bg-[#181c27] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'freehand', label: 'От руки', icon: PenTool },
                { id: 'line', label: 'Прямая', icon: Minus },
                { id: 'arrow', label: 'Вектор', icon: MoveUpRight },
                { id: 'circle', label: 'Круг (R)', icon: CircleIcon },
                { id: 'point', label: 'Точка', icon: Dot },
                { id: 'label', label: 'Подпись', icon: Type },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTool(id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tool === id
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-white/4 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Style controls */}
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1">
              {GRAPH_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  onClick={() => setColorId(c.id)}
                  style={{ backgroundColor: c.hex }}
                  className={`w-5 h-5 rounded-full transition-transform border border-white/25 ${
                    colorId === c.id ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <select
              value={strokeStyle}
              onChange={(e) => setStrokeStyle(e.target.value as StrokeStyle)}
              className="bg-[#0e1118] text-slate-200 text-xs px-2 py-1 rounded-md border border-white/10 focus:outline-none"
            >
              <option value="solid">Сплошная</option>
              <option value="dashed">Пунктир</option>
              <option value="dotted">Точки</option>
            </select>

            <select
              value={lineWidth}
              onChange={(e) => setLineWidth(e.target.value as LineWidth)}
              className="bg-[#0e1118] text-slate-200 text-xs px-2 py-1 rounded-md border border-white/10 focus:outline-none"
            >
              <option value="thin">Тонкая</option>
              <option value="thick">Обычная</option>
              <option value="very thick">Жирная</option>
            </select>

            <button
              type="button"
              onClick={() => setSnapToGrid((v) => !v)}
              title="Привязка к сетке (шаг 0.5) для прямых, окружностей и точек"
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors ${
                snapToGrid
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-white/4 text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
              <span>Сетка</span>
            </button>

            <div className="h-4 w-px bg-white/10" />

            <button
              type="button"
              onClick={() => setObjects((prev) => prev.slice(0, -1))}
              disabled={objects.length === 0}
              title="Отменить последний объект"
              className="p-1.5 rounded-md bg-white/4 hover:bg-white/10 disabled:opacity-40 text-slate-300"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setObjects([])}
              disabled={objects.length === 0}
              title="Очистить холст"
              className="p-1.5 rounded-md bg-white/4 hover:bg-rose-500/20 disabled:opacity-40 text-slate-300 hover:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Main body: Left controls + Right interactive canvas */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left panel: Formula builder, tool options, axes, objects */}
          <aside className="w-76 bg-[#12151d] border-r border-white/8 flex flex-col overflow-y-auto p-3.5 space-y-4 shrink-0">
            {/* Formula builder */}
            <form
              onSubmit={handleAddFormula}
              className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2.5"
            >
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Добавить функцию по формуле</span>
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-slate-400">f(x) =</span>
                  <input
                    value={formulaExpr}
                    onChange={(e) => setFormulaExpr(e.target.value)}
                    placeholder="sin(x) + 0.5*x"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0d1017] border border-white/12 focus:border-emerald-500/60 font-mono text-xs text-white focus:outline-none"
                  />
                </div>
                {formulaCheck.error && (
                  <p className="mt-1 text-[10.5px] text-rose-400">{formulaCheck.error}</p>
                )}
              </div>

              {/* Quick presets */}
              <div className="flex flex-wrap gap-1">
                {FORMULA_PRESETS.map((p) => (
                  <button
                    key={p.expr}
                    type="button"
                    onClick={() => {
                      setFormulaExpr(p.expr);
                      setFormulaLabel(p.texLabel);
                    }}
                    className="px-1.5 py-0.5 rounded bg-white/6 hover:bg-white/12 text-[10.5px] font-mono text-slate-300"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={formulaDomainMin}
                  onChange={(e) => setFormulaDomainMin(e.target.value)}
                  placeholder={`от (${config.xMin})`}
                  className="px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-[11px] text-white placeholder-slate-500 focus:outline-none"
                />
                <input
                  value={formulaDomainMax}
                  onChange={(e) => setFormulaDomainMax(e.target.value)}
                  placeholder={`до (${config.xMax})`}
                  className="px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-[11px] text-white placeholder-slate-500 focus:outline-none"
                />
              </div>

              <input
                value={formulaLabel}
                onChange={(e) => setFormulaLabel(e.target.value)}
                placeholder="Подпись LaTeX (опц.): $y = \sin x$"
                className="w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-[11px] font-mono text-slate-200 placeholder-slate-500 focus:outline-none"
              />

              <button
                type="submit"
                disabled={!formulaCheck.fn}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Построить на графике</span>
              </button>
            </form>

            {/* Context options for current drawing tool */}
            {tool === 'freehand' && (
              <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2 text-xs">
                <div className="font-semibold text-slate-200">Настройки рисования от руки</div>
                <label className="flex items-center gap-2 text-[11.5px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={freehandMonotonic}
                    onChange={(e) => setFreehandMonotonic(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Как график функции (однозначно по X)</span>
                </label>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Сглаживание кривой</span>
                    <span className="font-mono">{freehandSmoothing.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.04}
                    max={0.35}
                    step={0.02}
                    value={freehandSmoothing}
                    onChange={(e) => setFreehandSmoothing(parseFloat(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>
            )}

            {tool === 'circle' && (
              <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2 text-xs">
                <div className="font-semibold text-slate-200">Настройки окружности</div>
                <p className="text-[11px] text-slate-400">
                  Зажмите кнопку мыши в центре круга и потяните на нужный радиус.
                </p>
                <label className="flex items-center gap-2 text-[11.5px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={circleFill}
                    onChange={(e) => setCircleFill(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Полупрозрачная заливка</span>
                </label>
              </div>
            )}

            {tool === 'point' && (
              <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2 text-xs">
                <div className="font-semibold text-slate-200">Настройки точки</div>
                <label className="flex items-center gap-2 text-[11.5px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pointHollow}
                    onChange={(e) => setPointHollow(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Выколотая точка (пустая внутри)</span>
                </label>
              </div>
            )}

            {/* Axes & bounds */}
            <div className="p-3 rounded-xl bg-[#181c28] border border-white/8 space-y-2 text-xs">
              <div className="font-semibold text-slate-200">Оси и диапазон</div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="text-[10.5px] text-slate-400">
                  x min
                  <input
                    type="number"
                    value={config.xMin}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, xMin: parseFloat(e.target.value) || -5 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
                <label className="text-[10.5px] text-slate-400">
                  x max
                  <input
                    type="number"
                    value={config.xMax}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, xMax: parseFloat(e.target.value) || 5 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
                <label className="text-[10.5px] text-slate-400">
                  y min
                  <input
                    type="number"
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
                    value={config.yMax}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, yMax: parseFloat(e.target.value) || 4 }))
                    }
                    className="mt-0.5 w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-xs text-white"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-300">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.showGrid}
                    onChange={(e) => setConfig((c) => ({ ...c, showGrid: e.target.checked }))}
                    className="accent-emerald-500"
                  />
                  Сетка
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.showAxes}
                    onChange={(e) => setConfig((c) => ({ ...c, showAxes: e.target.checked }))}
                    className="accent-emerald-500"
                  />
                  Оси
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.showTicks}
                    onChange={(e) => setConfig((c) => ({ ...c, showTicks: e.target.checked }))}
                    className="accent-emerald-500"
                  />
                  Деления
                </label>
              </div>

              <div className="pt-1 space-y-1.5">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.wrapInFigure}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, wrapInFigure: e.target.checked }))
                    }
                    className="accent-emerald-500"
                  />
                  <span>Обернуть в figure [H] с подписью</span>
                </label>
                {config.wrapInFigure && (
                  <input
                    value={config.caption}
                    onChange={(e) => setConfig((c) => ({ ...c, caption: e.target.value }))}
                    placeholder="Подпись рисунка"
                    className="w-full px-2 py-1 rounded bg-[#0d1017] border border-white/10 text-[11px] text-white"
                  />
                )}
              </div>
            </div>

            {/* Objects list */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Объекты на графике ({objects.length})
              </div>
              {objects.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-2">
                  Добавьте формулу сверху или нарисуйте что-нибудь прямо на координатной плоскости справа.
                </div>
              ) : (
                <div className="space-y-1">
                  {objects.map((obj) => (
                    <div
                      key={obj.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#181c28] border border-white/6 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          style={{ backgroundColor: getColorHex(obj.colorId) }}
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                        />
                        <span className="truncate text-slate-200 font-mono">
                          {describeObject(obj)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setObjects((prev) => prev.filter((item) => item.id !== obj.id))
                        }
                        className="p-0.5 text-slate-500 hover:text-rose-400 shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* Right interactive coordinate board */}
          <div className="flex-1 flex flex-col bg-[#1b1f2c] min-w-0 overflow-hidden">
            <div className="flex-1 relative flex items-center justify-center p-4 overflow-hidden">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={() => setCursorMath(null)}
                className="w-full h-full max-w-[780px] max-h-[580px] bg-white rounded-xl shadow-2xl border border-black/20 cursor-crosshair touch-none select-none"
              >
                <defs>
                  <clipPath id="graph-clip">
                    <rect
                      x={clipRect.x}
                      y={clipRect.y}
                      width={clipRect.w}
                      height={clipRect.h}
                    />
                  </clipPath>
                  {GRAPH_COLORS.map((c) => (
                    <marker
                      key={c.id}
                      id={`arrow-${c.id}`}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={c.hex} />
                    </marker>
                  ))}
                  <marker
                    id="axis-arrow"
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

                {/* Grid lines */}
                {config.showGrid && (
                  <g stroke="#e2e8f0" strokeWidth="1">
                    {xTicks.map((x) => {
                      const sx = mathToSvg({ x, y: 0 }).x;
                      return (
                        <line
                          key={`gx-${x}`}
                          x1={sx}
                          y1={clipRect.y}
                          x2={sx}
                          y2={clipRect.y + clipRect.h}
                        />
                      );
                    })}
                    {yTicks.map((y) => {
                      const sy = mathToSvg({ x: 0, y }).y;
                      return (
                        <line
                          key={`gy-${y}`}
                          x1={clipRect.x}
                          y1={sy}
                          x2={clipRect.x + clipRect.w}
                          y2={sy}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Border frame */}
                <rect
                  x={clipRect.x}
                  y={clipRect.y}
                  width={clipRect.w}
                  height={clipRect.h}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />

                {/* Axes */}
                {config.showAxes && (
                  <g>
                    {config.yMin <= 0 && config.yMax >= 0 && (
                      <>
                        <line
                          x1={clipRect.x}
                          y1={originSvg.y}
                          x2={clipRect.x + clipRect.w + 14}
                          y2={originSvg.y}
                          stroke="#1e293b"
                          strokeWidth="1.6"
                          markerEnd="url(#axis-arrow)"
                        />
                        <text
                          x={clipRect.x + clipRect.w + 18}
                          y={originSvg.y + 4}
                          fontSize="13"
                          fontStyle="italic"
                          fill="#0f172a"
                        >
                          x
                        </text>
                        {config.showTicks &&
                          xTicks.map((x) => {
                            if (x === 0) return null;
                            const sx = mathToSvg({ x, y: 0 }).x;
                            return (
                              <g key={`tx-${x}`}>
                                <line
                                  x1={sx}
                                  y1={originSvg.y - 4}
                                  x2={sx}
                                  y2={originSvg.y + 4}
                                  stroke="#334155"
                                  strokeWidth="1.2"
                                />
                                <text
                                  x={sx}
                                  y={originSvg.y + 15}
                                  fontSize="10"
                                  textAnchor="middle"
                                  fill="#475569"
                                >
                                  {x}
                                </text>
                              </g>
                            );
                          })}
                      </>
                    )}

                    {config.xMin <= 0 && config.xMax >= 0 && (
                      <>
                        <line
                          x1={originSvg.x}
                          y1={clipRect.y + clipRect.h}
                          x2={originSvg.x}
                          y2={clipRect.y - 14}
                          stroke="#1e293b"
                          strokeWidth="1.6"
                          markerEnd="url(#axis-arrow)"
                        />
                        <text
                          x={originSvg.x - 4}
                          y={clipRect.y - 18}
                          fontSize="13"
                          fontStyle="italic"
                          fill="#0f172a"
                        >
                          y
                        </text>
                        {config.showTicks &&
                          yTicks.map((y) => {
                            if (y === 0) return null;
                            const sy = mathToSvg({ x: 0, y }).y;
                            return (
                              <g key={`ty-${y}`}>
                                <line
                                  x1={originSvg.x - 4}
                                  y1={sy}
                                  x2={originSvg.x + 4}
                                  y2={sy}
                                  stroke="#334155"
                                  strokeWidth="1.2"
                                />
                                <text
                                  x={originSvg.x - 8}
                                  y={sy + 3}
                                  fontSize="10"
                                  textAnchor="end"
                                  fill="#475569"
                                >
                                  {y}
                                </text>
                              </g>
                            );
                          })}
                      </>
                    )}

                    {config.xMin <= 0 &&
                      config.xMax >= 0 &&
                      config.yMin <= 0 &&
                      config.yMax >= 0 && (
                        <text
                          x={originSvg.x - 7}
                          y={originSvg.y + 14}
                          fontSize="10"
                          fontStyle="italic"
                          textAnchor="end"
                          fill="#475569"
                        >
                          O
                        </text>
                      )}
                  </g>
                )}

                {/* Rendered scene objects (clipped) */}
                <g clipPath="url(#graph-clip)">
                  {objects.map((obj) => {
                    const hex = getColorHex(obj.colorId);
                    if (obj.kind === 'formula') {
                      const sampled = sampledFormulas.get(obj.id);
                      if (!sampled) return null;
                      return (
                        <g key={obj.id}>
                          {sampled.paths.map((d, i) => (
                            <path
                              key={i}
                              d={d}
                              fill="none"
                              stroke={hex}
                              strokeWidth={strokePx(obj.lineWidth)}
                              strokeDasharray={strokeDashArray(obj.strokeStyle)}
                              strokeLinecap="round"
                            />
                          ))}
                        </g>
                      );
                    }

                    if (obj.kind === 'freehand') {
                      const svgPts = obj.points.map(mathToSvg);
                      const d = obj.smooth
                        ? toSmoothSvgPath(svgPts)
                        : svgPts
                            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                            .join(' ');
                      return (
                        <path
                          key={obj.id}
                          d={d}
                          fill="none"
                          stroke={hex}
                          strokeWidth={strokePx(obj.lineWidth)}
                          strokeDasharray={strokeDashArray(obj.strokeStyle)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    }

                    if (obj.kind === 'line') {
                      const a = mathToSvg(obj.from);
                      const b = mathToSvg(obj.to);
                      return (
                        <line
                          key={obj.id}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke={hex}
                          strokeWidth={strokePx(obj.lineWidth)}
                          strokeDasharray={strokeDashArray(obj.strokeStyle)}
                          markerEnd={
                            obj.arrow === 'end' || obj.arrow === 'both'
                              ? `url(#arrow-${obj.colorId})`
                              : undefined
                          }
                          markerStart={
                            obj.arrow === 'both' ? `url(#arrow-${obj.colorId})` : undefined
                          }
                        />
                      );
                    }

                    if (obj.kind === 'circle') {
                      const c = mathToSvg(obj.center);
                      const { rx, ry } = radiusToSvgRxRy(obj.radius);
                      return (
                        <ellipse
                          key={obj.id}
                          cx={c.x}
                          cy={c.y}
                          rx={rx}
                          ry={ry}
                          fill={obj.fill ? hex : 'none'}
                          fillOpacity={obj.fill ? 0.12 : 0}
                          stroke={hex}
                          strokeWidth={strokePx(obj.lineWidth)}
                          strokeDasharray={strokeDashArray(obj.strokeStyle)}
                        />
                      );
                    }

                    return null;
                  })}

                  {/* Active interactive draft preview */}
                  {draftFreehand && draftFreehand.length >= 2 && (
                    <path
                      d={draftFreehand
                        .map((p, i) => {
                          const sp = mathToSvg(p);
                          return `${i === 0 ? 'M' : 'L'} ${sp.x.toFixed(1)} ${sp.y.toFixed(1)}`;
                        })
                        .join(' ')}
                      fill="none"
                      stroke={getColorHex(colorId)}
                      strokeWidth={strokePx(lineWidth)}
                      strokeDasharray={strokeDashArray(strokeStyle)}
                      strokeOpacity={0.8}
                      strokeLinecap="round"
                    />
                  )}

                  {(tool === 'line' || tool === 'arrow') && draftAnchor && draftEnd && (
                    <line
                      x1={mathToSvg(draftAnchor).x}
                      y1={mathToSvg(draftAnchor).y}
                      x2={mathToSvg(draftEnd).x}
                      y2={mathToSvg(draftEnd).y}
                      stroke={getColorHex(colorId)}
                      strokeWidth={strokePx(lineWidth)}
                      strokeDasharray={strokeDashArray(strokeStyle)}
                      markerEnd={tool === 'arrow' ? `url(#arrow-${colorId})` : undefined}
                      opacity={0.85}
                    />
                  )}

                  {tool === 'circle' &&
                    draftAnchor &&
                    draftEnd &&
                    (() => {
                      const r = Math.hypot(
                        draftEnd.x - draftAnchor.x,
                        draftEnd.y - draftAnchor.y
                      );
                      const c = mathToSvg(draftAnchor);
                      const ePt = mathToSvg(draftEnd);
                      const { rx, ry } = radiusToSvgRxRy(r);
                      return (
                        <g opacity={0.9}>
                          <ellipse
                            cx={c.x}
                            cy={c.y}
                            rx={rx}
                            ry={ry}
                            fill={circleFill ? getColorHex(colorId) : 'none'}
                            fillOpacity={0.12}
                            stroke={getColorHex(colorId)}
                            strokeWidth={strokePx(lineWidth)}
                            strokeDasharray={strokeDashArray(strokeStyle)}
                          />
                          <line
                            x1={c.x}
                            y1={c.y}
                            x2={ePt.x}
                            y2={ePt.y}
                            stroke="#64748b"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                          />
                          <circle cx={c.x} cy={c.y} r="3" fill={getColorHex(colorId)} />
                          <text
                            x={(c.x + ePt.x) / 2 + 6}
                            y={(c.y + ePt.y) / 2 - 4}
                            fontSize="11"
                            fontWeight="600"
                            fill="#0f172a"
                          >
                            r = {r.toFixed(2)}
                          </text>
                        </g>
                      );
                    })()}
                </g>

                {/* Points & Labels (unclipped so labels stay readable) */}
                {objects.map((obj) => {
                  const hex = getColorHex(obj.colorId);
                  if (obj.kind === 'point') {
                    const p = mathToSvg(obj.pos);
                    return (
                      <g key={obj.id}>
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={4}
                          fill={obj.hollow ? '#ffffff' : hex}
                          stroke={hex}
                          strokeWidth={2}
                        />
                        {obj.label && (
                          <text
                            x={p.x + 7}
                            y={p.y - 6}
                            fontSize="12"
                            fontWeight="600"
                            fill={hex}
                          >
                            {obj.label.replace(/\$/g, '')}
                          </text>
                        )}
                      </g>
                    );
                  }
                  if (obj.kind === 'label') {
                    const p = mathToSvg(obj.pos);
                    return (
                      <text
                        key={obj.id}
                        x={p.x}
                        y={p.y}
                        fontSize="12.5"
                        fontWeight="600"
                        fill={hex}
                      >
                        {obj.text.replace(/\$/g, '')}
                      </text>
                    );
                  }
                  if (obj.kind === 'formula' && obj.label) {
                    const p = sampledFormulas.get(obj.id)?.labelPos;
                    if (!p) return null;
                    return (
                      <text
                        key={`${obj.id}-lbl`}
                        x={p.x + 6}
                        y={p.y - 8}
                        fontSize="12"
                        fontWeight="600"
                        fill={hex}
                      >
                        {obj.label.replace(/\$/g, '')}
                      </text>
                    );
                  }
                  return null;
                })}
              </svg>

              {/* Coordinate HUD */}
              {cursorMath && (
                <div className="pointer-events-none absolute bottom-6 right-6 px-2.5 py-1 rounded-md bg-[#111318]/90 border border-white/12 text-[11px] font-mono text-emerald-300 shadow-lg">
                  x = {cursorMath.x.toFixed(2)}, y = {cursorMath.y.toFixed(2)}
                </div>
              )}

              {/* Inline prompt for point / label text */}
              {pendingLabelPrompt && (
                <form
                  onSubmit={confirmPendingPrompt}
                  className="absolute top-6 left-1/2 -translate-x-1/2 z-30 px-3.5 py-2.5 rounded-xl bg-[#141824] border border-emerald-500/50 shadow-2xl flex items-center gap-2"
                >
                  <span className="text-xs text-slate-300 whitespace-nowrap">
                    {pendingLabelPrompt.kind === 'point'
                      ? `Подпись точки (${pendingLabelPrompt.pos.x}, ${pendingLabelPrompt.pos.y}):`
                      : 'Текст / LaTeX формула:'}
                  </span>
                  <input
                    autoFocus
                    value={pendingLabelPrompt.text}
                    onChange={(e) =>
                      setPendingLabelPrompt((p) => (p ? { ...p, text: e.target.value } : null))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setPendingLabelPrompt(null);
                    }}
                    placeholder="$A$ или $y = f(x)$"
                    className="w-40 px-2 py-1 rounded bg-[#0c0f16] border border-white/15 font-mono text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingLabelPrompt(null)}
                    className="px-2 py-1 text-xs text-slate-400 hover:text-white"
                  >
                    Отмена
                  </button>
                </form>
              )}
            </div>

            {/* Optional live TikZ code drawer */}
            {showTikzPreview && (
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
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/8 bg-[#12151d] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTikzPreview((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                showTikzPreview
                  ? 'bg-white/12 text-white border-white/20'
                  : 'bg-white/4 text-slate-300 border-white/10 hover:bg-white/8'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>{showTikzPreview ? 'Скрыть код TikZ' : 'Показать код TikZ'}</span>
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
              disabled={isInserting}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Вставить график в LaTeX</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
