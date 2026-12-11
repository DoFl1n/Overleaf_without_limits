export interface Point2D {
  x: number;
  y: number;
}

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type LineWidth = 'thin' | 'thick' | 'very thick';

export interface GraphColor {
  id: string;
  label: string;
  hex: string;
  tikz: string;
}

export const GRAPH_COLORS: GraphColor[] = [
  { id: 'blue', label: 'Синий', hex: '#2563eb', tikz: 'blue!75!black' },
  { id: 'emerald', label: 'Изумрудный', hex: '#059669', tikz: 'teal!75!black' },
  { id: 'red', label: 'Красный', hex: '#dc2626', tikz: 'red!75!black' },
  { id: 'orange', label: 'Оранжевый', hex: '#d97706', tikz: 'orange!85!black' },
  { id: 'violet', label: 'Фиолетовый', hex: '#7c3aed', tikz: 'violet!75!black' },
  { id: 'black', label: 'Чёрный', hex: '#0f172a', tikz: 'black' },
];

export type GraphObject =
  | {
      id: string;
      kind: 'formula';
      expr: string;
      domainMin?: number;
      domainMax?: number;
      colorId: string;
      strokeStyle: StrokeStyle;
      lineWidth: LineWidth;
      label?: string;
    }
  | {
      id: string;
      kind: 'freehand';
      points: Point2D[];
      colorId: string;
      strokeStyle: StrokeStyle;
      lineWidth: LineWidth;
      smooth: boolean;
      label?: string;
    }
  | {
      id: string;
      kind: 'line';
      from: Point2D;
      to: Point2D;
      arrow: 'none' | 'end' | 'both';
      colorId: string;
      strokeStyle: StrokeStyle;
      lineWidth: LineWidth;
      label?: string;
    }
  | {
      id: string;
      kind: 'circle';
      center: Point2D;
      radius: number;
      fill: boolean;
      colorId: string;
      strokeStyle: StrokeStyle;
      lineWidth: LineWidth;
      label?: string;
    }
  | {
      id: string;
      kind: 'point';
      pos: Point2D;
      hollow: boolean;
      colorId: string;
      label?: string;
    }
  | {
      id: string;
      kind: 'label';
      pos: Point2D;
      text: string;
      colorId: string;
    };

export interface GraphSceneConfig {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showGrid: boolean;
  showAxes: boolean;
  showTicks: boolean;
  xLabel: string;
  yLabel: string;
  tikzScale: number;
  wrapInFigure: boolean;
  caption: string;
}

// ================= SAFE MATH EXPRESSION PARSER =================

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.trim();

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let seenDot = false;
      while (i < s.length && (/[0-9]/.test(s[i]) || (s[i] === '.' && !seenDot))) {
        if (s[i] === '.') seenDot = true;
        numStr += s[i++];
      }
      const val = parseFloat(numStr);
      if (Number.isNaN(val)) throw new Error(`Некорректное число: ${numStr}`);
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    throw new Error(`Неизвестный символ: «${ch}»`);
  }

  // Insert implicit multiplication tokens: 2x -> 2*x, 2sin(x) -> 2*sin(x), )( -> )*(, x(x+1) -> x*(x+1)
  const FUNCTIONS = new Set([
    'sin', 'cos', 'tan', 'tg', 'cot', 'ctg',
    'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh',
    'exp', 'ln', 'log', 'log10', 'sqrt', 'cbrt', 'abs', 'floor', 'ceil', 'sign', 'sgn',
  ]);

  const out: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const prev = out[out.length - 1];
    const curr = tokens[k];
    if (prev) {
      const prevIsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'id' && !FUNCTIONS.has(prev.value));
      const currStartsFactor =
        curr.type === 'id' || curr.type === 'lparen' || curr.type === 'num';
      if (prevIsValue && currStartsFactor) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(curr);
  }
  return out;
}

const MATH_FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  tg: Math.tan,
  cot: (v) => 1 / Math.tan(v),
  ctg: (v) => 1 / Math.tan(v),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign,
  sgn: Math.sign,
};

export function compileMathExpr(expr: string): {
  fn: ((x: number) => number) | null;
  error: string | null;
} {
  try {
    const tokens = tokenize(expr);
    if (tokens.length === 0) return { fn: null, error: 'Введите формулу' };

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpr = (): ((x: number) => number) => {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
        const op = (consume() as { value: string }).value;
        const right = parseTerm();
        const prev = left;
        left = op === '+' ? (x) => prev(x) + right(x) : (x) => prev(x) - right(x);
      }
      return left;
    };

    const parseTerm = (): ((x: number) => number) => {
      let left = parseUnary();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*/]$/)) {
        const op = (consume() as { value: string }).value;
        const right = parseUnary();
        const prev = left;
        left = op === '*' ? (x) => prev(x) * right(x) : (x) => prev(x) / right(x);
      }
      return left;
    };

    const parseUnary = (): ((x: number) => number) => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const operand = parseUnary();
        return tok.value === '-' ? (x) => -operand(x) : operand;
      }
      return parsePower();
    };

    const parsePower = (): ((x: number) => number) => {
      const base = parsePrimary();
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
        consume();
        const exp = parseUnary(); // right-associative & supports 2^-3, -x^2 = -(x^2)
        return (x) => Math.pow(base(x), exp(x));
      }
      return base;
    };

    const parsePrimary = (): ((x: number) => number) => {
      const tok = peek();
      if (!tok) throw new Error('Неожиданный конец выражения');

      if (tok.type === 'num') {
        consume();
        const v = tok.value;
        return () => v;
      }

      if (tok.type === 'lparen') {
        consume();
        const inner = parseExpr();
        if (peek()?.type !== 'rparen') throw new Error('Ожидалась закрывающая скобка )');
        consume();
        return inner;
      }

      if (tok.type === 'id') {
        consume();
        const name = tok.value;
        if (name === 'x') return (x) => x;
        if (name === 'pi') return () => Math.PI;
        if (name === 'e') return () => Math.E;

        const fn = MATH_FUNCS[name];
        if (fn) {
          if (peek()?.type === 'lparen') {
            consume();
            const arg = parseExpr();
            if (peek()?.type !== 'rparen') throw new Error(`Ожидалась ) после ${name}(`);
            consume();
            return (x) => fn(arg(x));
          }
          // Allow sin x without parentheses
          const arg = parseUnary();
          return (x) => fn(arg(x));
        }
        throw new Error(`Неизвестная функция или константа: «${name}»`);
      }

      throw new Error('Синтаксическая ошибка в формуле');
    };

    const fn = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Лишние символы в конце формулы');
    }
    return { fn, error: null };
  } catch (err: unknown) {
    return {
      fn: null,
      error: err instanceof Error ? err.message : 'Ошибка разбора формулы',
    };
  }
}

// ================= SAMPLING & CURVE SIMPLIFICATION =================

export function sampleFormulaSegments(
  expr: string,
  config: GraphSceneConfig,
  domainMin?: number,
  domainMax?: number,
  samples = 220
): Point2D[][] {
  const { fn } = compileMathExpr(expr);
  if (!fn) return [];

  const a = domainMin !== undefined ? Math.max(config.xMin, domainMin) : config.xMin;
  const b = domainMax !== undefined ? Math.min(config.xMax, domainMax) : config.xMax;
  if (b <= a) return [];

  const yRange = Math.max(1, config.yMax - config.yMin);
  const yPad = yRange * 0.6;
  const maxJump = yRange * 1.1;

  const segments: Point2D[][] = [];
  let current: Point2D[] = [];

  for (let i = 0; i <= samples; i++) {
    const x = a + ((b - a) * i) / samples;
    let y: number;
    try {
      y = fn(x);
    } catch {
      y = NaN;
    }

    const valid =
      Number.isFinite(y) &&
      y >= config.yMin - yPad &&
      y <= config.yMax + yPad;

    if (!valid) {
      if (current.length >= 2) segments.push(current);
      current = [];
      continue;
    }

    const prev = current[current.length - 1];
    if (prev && Math.abs(y - prev.y) > maxJump) {
      if (current.length >= 2) segments.push(current);
      current = [{ x, y }];
    } else {
      current.push({ x, y });
    }
  }

  if (current.length >= 2) segments.push(current);
  return segments;
}

function perpendicularDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function rdp(points: Point2D[], epsilon: number): Point2D[] {
  if (points.length <= 2) return points;
  let maxDist = -1;
  let idx = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdp(points.slice(0, idx + 1), epsilon);
    const right = rdp(points.slice(idx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Smooths raw mouse/trackpad points and simplifies them with RDP
 * so TikZ `plot[smooth]` renders a clean, publication-grade curve.
 */
export function simplifyFreehandStroke(
  rawPoints: Point2D[],
  epsilon = 0.14,
  monotonicX = false
): Point2D[] {
  if (rawPoints.length <= 2) return rawPoints;

  let pts = rawPoints;

  // Optional: enforce single-valued function f(x) monotonicity along drawing direction
  if (monotonicX && pts.length > 2) {
    const dir = pts[pts.length - 1].x >= pts[0].x ? 1 : -1;
    const mono: Point2D[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const last = mono[mono.length - 1];
      if ((pts[i].x - last.x) * dir > 0.02) {
        mono.push(pts[i]);
      }
    }
    pts = dir < 0 ? mono.reverse() : mono;
  }

  // Gentle 3-point moving average (preserving endpoints) to kill hand tremor
  const smoothed: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    smoothed.push({
      x: (pts[i - 1].x + 2 * pts[i].x + pts[i + 1].x) / 4,
      y: (pts[i - 1].y + 2 * pts[i].y + pts[i + 1].y) / 4,
    });
  }
  smoothed.push(pts[pts.length - 1]);

  return rdp(smoothed, epsilon);
}

// ================= PURE TIKZ GENERATOR =================

function fmt(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function getTikzColor(colorId: string): string {
  return GRAPH_COLORS.find((c) => c.id === colorId)?.tikz || 'blue!75!black';
}

function buildStyleOpts(
  colorId: string,
  lineWidth: LineWidth,
  strokeStyle: StrokeStyle,
  extra: string[] = []
): string {
  const parts = [getTikzColor(colorId), lineWidth];
  if (strokeStyle !== 'solid') parts.push(strokeStyle);
  parts.push(...extra);
  return parts.join(', ');
}

function formatTikzLabel(text: string): string {
  const t = text.trim();
  if (!t) return '';
  // If user didn't wrap math symbols like x_0 or f(x) in $, keep as provided unless clearly math
  return t;
}

export function generateTikzCode(
  objects: GraphObject[],
  config: GraphSceneConfig
): string {
  const lines: string[] = [];

  if (config.wrapInFigure) {
    lines.push('\\begin{figure}[H]');
    lines.push('  \\centering');
  }

  const indent = config.wrapInFigure ? '  ' : '';
  lines.push(
    `${indent}\\begin{tikzpicture}[scale=${fmt(config.tikzScale)}, >=stealth]`
  );

  // 1. Grid
  if (config.showGrid) {
    lines.push(
      `${indent}  \\draw[help lines, color=gray!25, step=1] (${fmt(config.xMin)}, ${fmt(config.yMin)}) grid (${fmt(config.xMax)}, ${fmt(config.yMax)});`
    );
  }

  // 2. Axes & ticks
  if (config.showAxes) {
    if (config.yMin <= 0 && config.yMax >= 0) {
      lines.push(
        `${indent}  \\draw[->, thick] (${fmt(config.xMin)}, 0) -- (${fmt(config.xMax + 0.35)}, 0) node[right] {${config.xLabel || '$x$'}};\n` +
          (config.showTicks
            ? `${indent}  \\foreach \\x in {${Math.ceil(config.xMin)},...,${Math.floor(config.xMax)}} {\\ifnum\\x=0\\else\\draw (\\x, 0.08) -- (\\x, -0.08) node[below, font=\\scriptsize] {$\\x$};\\fi}`
            : '')
      );
    }
    if (config.xMin <= 0 && config.xMax >= 0) {
      lines.push(
        `${indent}  \\draw[->, thick] (0, ${fmt(config.yMin)}) -- (0, ${fmt(config.yMax + 0.35)}) node[above] {${config.yLabel || '$y$'}};\n` +
          (config.showTicks
            ? `${indent}  \\foreach \\y in {${Math.ceil(config.yMin)},...,${Math.floor(config.yMax)}} {\\ifnum\\y=0\\else\\draw (0.08, \\y) -- (-0.08, \\y) node[left, font=\\scriptsize] {$\\y$};\\fi}`
            : '')
      );
    }
    if (config.xMin <= 0 && config.xMax >= 0 && config.yMin <= 0 && config.yMax >= 0) {
      lines.push(`${indent}  \\node[below left, font=\\scriptsize] at (0, 0) {$O$};`);
    }
  }

  // 3. Clipped curves & geometry inside coordinate box
  const clippedObjs = objects.filter(
    (o) => o.kind === 'formula' || o.kind === 'freehand' || o.kind === 'line' || o.kind === 'circle'
  );

  if (clippedObjs.length > 0) {
    lines.push(`${indent}  \\begin{scope}`);
    lines.push(
      `${indent}    \\clip (${fmt(config.xMin)}, ${fmt(config.yMin)}) rectangle (${fmt(config.xMax)}, ${fmt(config.yMax)});`
    );

    for (const obj of clippedObjs) {
      if (obj.kind === 'formula') {
        const segs = sampleFormulaSegments(
          obj.expr,
          config,
          obj.domainMin,
          obj.domainMax,
          120
        );
        const opts = buildStyleOpts(obj.colorId, obj.lineWidth, obj.strokeStyle);
        lines.push(`${indent}    % f(x) = ${obj.expr}`);
        for (const seg of segs) {
          const reduced = rdp(seg, 0.03);
          const coords = reduced.map((p) => `(${fmt(p.x)}, ${fmt(p.y)})`).join(' ');
          lines.push(`${indent}    \\draw[${opts}] plot[smooth] coordinates {${coords}};`);
        }
      } else if (obj.kind === 'freehand') {
        if (obj.points.length < 2) continue;
        const opts = buildStyleOpts(obj.colorId, obj.lineWidth, obj.strokeStyle);
        const coords = obj.points.map((p) => `(${fmt(p.x)}, ${fmt(p.y)})`).join(' ');
        const smoothOpt = obj.smooth && obj.points.length >= 3 ? '[smooth]' : '';
        lines.push(
          `${indent}    \\draw[${opts}] plot${smoothOpt} coordinates {${coords}};`
        );
      } else if (obj.kind === 'line') {
        const extra =
          obj.arrow === 'end' ? ['->'] : obj.arrow === 'both' ? ['<->'] : [];
        const opts = buildStyleOpts(obj.colorId, obj.lineWidth, obj.strokeStyle, extra);
        lines.push(
          `${indent}    \\draw[${opts}] (${fmt(obj.from.x)}, ${fmt(obj.from.y)}) -- (${fmt(obj.to.x)}, ${fmt(obj.to.y)});`
        );
      } else if (obj.kind === 'circle') {
        const color = getTikzColor(obj.colorId);
        const extra = obj.fill ? [`fill=${color}`, 'fill opacity=0.12'] : [];
        const opts = buildStyleOpts(obj.colorId, obj.lineWidth, obj.strokeStyle, extra);
        lines.push(
          `${indent}    \\draw[${opts}] (${fmt(obj.center.x)}, ${fmt(obj.center.y)}) circle (${fmt(obj.radius)});`
        );
      }
    }

    lines.push(`${indent}  \\end{scope}`);
  }

  // 4. Unclipped labels for curves/lines/circles + points + text labels
  for (const obj of objects) {
    const color = getTikzColor(obj.colorId);
    if (obj.kind === 'formula' && obj.label?.trim()) {
      const segs = sampleFormulaSegments(obj.expr, config, obj.domainMin, obj.domainMax, 80);
      const lastSeg = segs[segs.length - 1];
      const anchor = lastSeg?.[Math.floor(lastSeg.length * 0.78)];
      if (anchor) {
        lines.push(
          `${indent}  \\node[${color}, above right, font=\\small] at (${fmt(anchor.x)}, ${fmt(anchor.y)}) {${formatTikzLabel(obj.label)}};`
        );
      }
    } else if (obj.kind === 'freehand' && obj.label?.trim() && obj.points.length > 0) {
      const p = obj.points[obj.points.length - 1];
      lines.push(
        `${indent}  \\node[${color}, above right, font=\\small] at (${fmt(p.x)}, ${fmt(p.y)}) {${formatTikzLabel(obj.label)}};`
      );
    } else if (obj.kind === 'line' && obj.label?.trim()) {
      const mx = (obj.from.x + obj.to.x) / 2;
      const my = (obj.from.y + obj.to.y) / 2;
      lines.push(
        `${indent}  \\node[${color}, above, font=\\small] at (${fmt(mx)}, ${fmt(my)}) {${formatTikzLabel(obj.label)}};`
      );
    } else if (obj.kind === 'circle' && obj.label?.trim()) {
      lines.push(
        `${indent}  \\node[${color}, above right, font=\\small] at (${fmt(obj.center.x + obj.radius * 0.71)}, ${fmt(obj.center.y + obj.radius * 0.71)}) {${formatTikzLabel(obj.label)}};`
      );
    } else if (obj.kind === 'point') {
      const lbl = obj.label?.trim()
        ? ` node[above right, font=\\small] {${formatTikzLabel(obj.label)}}`
        : '';
      if (obj.hollow) {
        lines.push(
          `${indent}  \\draw[${color}, thick, fill=white] (${fmt(obj.pos.x)}, ${fmt(obj.pos.y)}) circle (2.2pt)${lbl};`
        );
      } else {
        lines.push(
          `${indent}  \\fill[${color}] (${fmt(obj.pos.x)}, ${fmt(obj.pos.y)}) circle (2.2pt)${lbl};`
        );
      }
    } else if (obj.kind === 'label' && obj.text.trim()) {
      lines.push(
        `${indent}  \\node[${color}, font=\\small] at (${fmt(obj.pos.x)}, ${fmt(obj.pos.y)}) {${formatTikzLabel(obj.text)}};`
      );
    }
  }

  lines.push(`${indent}\\end{tikzpicture}`);

  if (config.wrapInFigure) {
    if (config.caption.trim()) {
      lines.push(`  \\caption{${config.caption.trim()}}`);
    }
    lines.push('\\end{figure}');
  }

  return lines.join('\n');
}
