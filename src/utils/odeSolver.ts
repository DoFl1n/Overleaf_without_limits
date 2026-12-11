import { GRAPH_COLORS, type Point2D } from './graphTikz';

export type OdeOrder = number; // Any positive integer n >= 1 (typically 1..8)

export interface OdeInitialCondition {
  id: string;
  x0: number;
  /**
   * Initial values [y(x0), y'(x0), y''(x0), ..., y^(n-1)(x0)].
   * Length is at least `order` (missing higher entries default to 0).
   */
  yInit: number[];
  colorId: string;
  label?: string;
}

export interface OdeSolveConfig {
  order: OdeOrder;
  rhsExpr: string; // y^(n) = f(x, y, y', y'', ..., y^(n-1))
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  showSlopeField: boolean;
  slopeDensity: number;
  detectSingular: boolean;
  showDerivative: boolean; // for order >= 2: plot y'(x) too
  phasePortrait: boolean; // for order >= 2: plot (y, y') instead of (x, y)
  tikzScale: number;
  wrapInFigure: boolean;
  caption: string;
}

export interface OdeCurveResult {
  ic: OdeInitialCondition;
  points: Point2D[]; // (x, y) or (y, y') in phase portrait
  derivativePoints?: Point2D[]; // (x, y') when order >= 2 and showDerivative
  samples: Array<{ x: number; state: number[] }>;
}

export interface SingularSolutionCurve {
  id: string;
  kind: 'singular' | 'equilibrium-stable' | 'equilibrium-unstable' | 'equilibrium';
  label: string;
  points: Point2D[];
  residual: number;
}

export interface OdePreset {
  id: string;
  name: string;
  equationDisplay: string;
  order: OdeOrder;
  rhsExpr: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  initialConditions: Array<{ x0: number; yInit: number[]; colorId: string }>;
  note: string;
}

export const ODE_PRESETS: OdePreset[] = [
  {
    id: 'peano-nonunique',
    name: 'Нарушение единственности',
    equationDisplay: "y' = 2√|y|",
    order: 1,
    rhsExpr: '2*sqrt(abs(y))',
    xMin: -4,
    xMax: 4,
    yMin: -1.5,
    yMax: 4.5,
    initialConditions: [
      { x0: -2, yInit: [0.25], colorId: 'blue' },
      { x0: 0, yInit: [0.5], colorId: 'emerald' },
      { x0: 1.5, yInit: [0.25], colorId: 'violet' },
      { x0: -0.5, yInit: [2.25], colorId: 'orange' },
    ],
    note: 'Особое решение y ≡ 0: условие Липшица нарушено (∂f/∂y → ∞), интегральные параболы касаются оси Ox.',
  },
  {
    id: 'clairaut-envelope',
    name: 'Уравнение Клеро',
    equationDisplay: "y' = (x + √(x² − 4y))/2",
    order: 1,
    rhsExpr: '(x + sqrt(x^2 - 4*y))/2',
    xMin: -4,
    xMax: 4,
    yMin: -2,
    yMax: 4.5,
    initialConditions: [
      { x0: -3, yInit: [0], colorId: 'blue' },
      { x0: -2, yInit: [-1], colorId: 'emerald' },
      { x0: 0, yInit: [-1], colorId: 'violet' },
      { x0: 2, yInit: [0], colorId: 'orange' },
    ],
    note: 'Семейство прямых y = Cx − C² касается особого решения — параболы-огибающей y = x²/4.',
  },
  {
    id: 'sqrt-envelope',
    name: 'Огибающие y = ±1',
    equationDisplay: "y' = √(1 − y²)",
    order: 1,
    rhsExpr: 'sqrt(1 - y^2)',
    xMin: -4,
    xMax: 4,
    yMin: -2,
    yMax: 2,
    initialConditions: [
      { x0: -2, yInit: [0], colorId: 'blue' },
      { x0: 0, yInit: [0], colorId: 'emerald' },
      { x0: 2, yInit: [0], colorId: 'violet' },
    ],
    note: 'Особые решения y = +1 и y = −1 ограничивают полосу |y| ≤ 1.',
  },
  {
    id: 'logistic',
    name: 'Логистическое',
    equationDisplay: "y' = y(1 − y)",
    order: 1,
    rhsExpr: 'y*(1 - y)',
    xMin: -4,
    xMax: 5,
    yMin: -0.8,
    yMax: 2.2,
    initialConditions: [
      { x0: 0, yInit: [0.2], colorId: 'blue' },
      { x0: 0, yInit: [0.5], colorId: 'emerald' },
      { x0: 0, yInit: [1.6], colorId: 'violet' },
      { x0: 0, yInit: [-0.15], colorId: 'orange' },
    ],
    note: 'Равновесия y = 1 (устойчивое) и y = 0 (неустойчивое).',
  },
  {
    id: 'damped-oscillator',
    name: 'Осциллятор (2-й пор.)',
    equationDisplay: "y'' = −y − 0.25·y'",
    order: 2,
    rhsExpr: "-y - 0.25*y'",
    xMin: 0,
    xMax: 14,
    yMin: -2.5,
    yMax: 2.5,
    initialConditions: [
      { x0: 0, yInit: [2, 0], colorId: 'blue' },
      { x0: 0, yInit: [0, 2], colorId: 'emerald' },
    ],
    note: 'Затухающие колебания. Попробуйте переключить на фазовый портрет (y, y\').',
  },
  {
    id: 'third-order-jerk',
    name: '3-й порядок (с резонансом)',
    equationDisplay: "y''' = −y' − 0.2·y'' + 0.5·sin(x)",
    order: 3,
    rhsExpr: "-y' - 0.2*y'' + 0.5*sin(x)",
    xMin: 0,
    xMax: 14,
    yMin: -4,
    yMax: 4,
    initialConditions: [
      { x0: 0, yInit: [0, 1, 0], colorId: 'blue' },
      { x0: 0, yInit: [1, 0, -1], colorId: 'emerald' },
    ],
    note: 'ОДУ 3-го порядка: задаются y(x₀), y\'(x₀) и y\'\'(x₀).',
  },
  {
    id: 'fourth-order-beam',
    name: '4-й порядок (балка Эйлера)',
    equationDisplay: 'y^(4) = −y',
    order: 4,
    rhsExpr: '-y',
    xMin: -3.5,
    xMax: 3.5,
    yMin: -4,
    yMax: 4,
    initialConditions: [
      { x0: 0, yInit: [1, 0, 0, 0], colorId: 'blue' },
      { x0: 0, yInit: [0, 1, 0, 0], colorId: 'violet' },
    ],
    note: 'Классическое уравнение 4-го порядка y^(4) + y = 0: решения вида cosh(x/√2)cos(x/√2).',
  },
];

export function formatDerivativeName(k: number): string {
  if (k === 0) return 'y';
  if (k === 1) return "y'";
  if (k === 2) return "y''";
  if (k === 3) return "y'''";
  return `y^(${k})`;
}

// ================= ARBITRARY-ORDER MULTI-VARIABLE EXPRESSION COMPILER =================

type MultiToken =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

const MULTI_FUNCS: Record<string, (v: number) => number> = {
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

/**
 * Normalizes arbitrary derivative notations into canonical tokens `y0`, `y1`, `y2`, ...
 * Supports:
 *   y^(4), y^{(4)} -> y4
 *   y''' -> y3, y'' -> y2, y' -> y1
 *   yppp -> y3, ypp -> y2, yp -> y1, v -> y1, dy -> y1
 */
export function normalizeDerivativeNotations(input: string): string {
  let s = input.trim();
  // y^{(n)} or y^(n)
  s = s.replace(/\by\^\{\((\d+)\)\}/g, (_m, n) => `y${n}`);
  s = s.replace(/\by\^\((\d+)\)/g, (_m, n) => `y${n}`);
  // Unicode primes ′ ″ ‴
  s = s.replace(/‴/g, "'''").replace(/″/g, "''").replace(/′/g, "'");
  // Prime sequences: y'''' -> y4, y''' -> y3, y'' -> y2, y' -> y1
  s = s.replace(/\by('+)/g, (_m, primes: string) => `y${primes.length}`);
  return s;
}

function tokenizeMulti(input: string): MultiToken[] {
  const normalized = normalizeDerivativeNotations(input);
  const tokens: MultiToken[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let seenDot = false;
      while (
        i < normalized.length &&
        (/[0-9]/.test(normalized[i]) || (normalized[i] === '.' && !seenDot))
      ) {
        if (normalized[i] === '.') seenDot = true;
        numStr += normalized[i++];
      }
      const val = parseFloat(numStr);
      if (Number.isNaN(val)) throw new Error(`Некорректное число: ${numStr}`);
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < normalized.length && /[a-zA-Z0-9_]/.test(normalized[i])) {
        id += normalized[i++];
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

  const out: MultiToken[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const prev = out[out.length - 1];
    const curr = tokens[k];
    if (prev) {
      const prevIsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'id' && !(prev.value in MULTI_FUNCS));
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

/**
 * RHS evaluator taking x and full state vector [y, y', y'', ..., y^(n-1)].
 */
export type OdeRhsFn = (x: number, state: number[]) => number;

export function compileOdeExpr(expr: string): {
  fn: OdeRhsFn | null;
  error: string | null;
  maxReferencedDerivative: number;
} {
  try {
    const tokens = tokenizeMulti(expr);
    if (tokens.length === 0) {
      return { fn: null, error: 'Введите правую часть уравнения', maxReferencedDerivative: 0 };
    }

    let pos = 0;
    let maxRefDeriv = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpr = (): OdeRhsFn => {
      let left = parseTerm();
      while (peek()?.type === 'op' && /^[+-]$/.test((peek() as { value: string }).value)) {
        const op = (consume() as { value: string }).value;
        const right = parseTerm();
        const prev = left;
        left =
          op === '+'
            ? (x, s) => prev(x, s) + right(x, s)
            : (x, s) => prev(x, s) - right(x, s);
      }
      return left;
    };

    const parseTerm = (): OdeRhsFn => {
      let left = parseUnary();
      while (peek()?.type === 'op' && /^[*/]$/.test((peek() as { value: string }).value)) {
        const op = (consume() as { value: string }).value;
        const right = parseUnary();
        const prev = left;
        left =
          op === '*'
            ? (x, s) => prev(x, s) * right(x, s)
            : (x, s) => prev(x, s) / right(x, s);
      }
      return left;
    };

    const parseUnary = (): OdeRhsFn => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const operand = parseUnary();
        return tok.value === '-' ? (x, s) => -operand(x, s) : operand;
      }
      return parsePower();
    };

    const parsePower = (): OdeRhsFn => {
      const base = parsePrimary();
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
        consume();
        const exp = parseUnary(); // right-associative & supports -y^2 = -(y^2), 2^-3
        return (x, s) => Math.pow(base(x, s), exp(x, s));
      }
      return base;
    };

    const parsePrimary = (): OdeRhsFn => {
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
        if (name === 'x' || name === 't') return (x) => x;
        if (name === 'y' || name === 'y0') return (_x, s) => s[0] ?? 0;
        if (name === 'yp' || name === 'v' || name === 'dy') {
          maxRefDeriv = Math.max(maxRefDeriv, 1);
          return (_x, s) => s[1] ?? 0;
        }
        if (name === 'ypp' || name === 'a') {
          maxRefDeriv = Math.max(maxRefDeriv, 2);
          return (_x, s) => s[2] ?? 0;
        }
        if (name === 'yppp') {
          maxRefDeriv = Math.max(maxRefDeriv, 3);
          return (_x, s) => s[3] ?? 0;
        }
        // Arbitrary derivative y1, y2, y3, y4, ...
        const derivMatch = name.match(/^y_?(\d+)$/);
        if (derivMatch) {
          const idx = parseInt(derivMatch[1], 10);
          maxRefDeriv = Math.max(maxRefDeriv, idx);
          return (_x, s) => s[idx] ?? 0;
        }
        if (name === 'pi') return () => Math.PI;
        if (name === 'e') return () => Math.E;

        const fn = MULTI_FUNCS[name];
        if (fn) {
          if (peek()?.type === 'lparen') {
            consume();
            const arg = parseExpr();
            if (peek()?.type !== 'rparen') throw new Error(`Ожидалась ) после ${name}(`);
            consume();
            return (x, s) => fn(arg(x, s));
          }
          const arg = parseUnary();
          return (x, s) => fn(arg(x, s));
        }
        throw new Error(
          `Неизвестный символ: «${name}» (используйте x, y, y', y'', y^(k) или y1, y2...)`
        );
      }

      throw new Error('Синтаксическая ошибка в уравнении');
    };

    const fn = parseExpr();
    if (pos < tokens.length) throw new Error('Лишние символы в конце выражения');
    return { fn, error: null, maxReferencedDerivative: maxRefDeriv };
  } catch (err: unknown) {
    return {
      fn: null,
      error: err instanceof Error ? err.message : 'Ошибка разбора уравнения',
      maxReferencedDerivative: 0,
    };
  }
}

// ================= ADAPTIVE VECTOR RK45 (ARBITRARY ORDER n >= 1) =================

function computeDerivativeVector(f: OdeRhsFn, x: number, state: number[]): number[] | null {
  const n = state.length;
  const highest = f(x, state);
  if (!Number.isFinite(highest)) return null;
  const deriv = new Array<number>(n);
  for (let i = 0; i < n - 1; i++) {
    deriv[i] = state[i + 1];
  }
  deriv[n - 1] = highest;
  return deriv;
}

function rk4VectorStep(f: OdeRhsFn, x: number, state: number[], h: number): number[] | null {
  const n = state.length;
  const k1 = computeDerivativeVector(f, x, state);
  if (!k1) return null;

  const s2 = new Array<number>(n);
  for (let i = 0; i < n; i++) s2[i] = state[i] + 0.5 * h * k1[i];
  const k2 = computeDerivativeVector(f, x + 0.5 * h, s2);
  if (!k2) return null;

  const s3 = new Array<number>(n);
  for (let i = 0; i < n; i++) s3[i] = state[i] + 0.5 * h * k2[i];
  const k3 = computeDerivativeVector(f, x + 0.5 * h, s3);
  if (!k3) return null;

  const s4 = new Array<number>(n);
  for (let i = 0; i < n; i++) s4[i] = state[i] + h * k3[i];
  const k4 = computeDerivativeVector(f, x + h, s4);
  if (!k4) return null;

  const next = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const val = state[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    if (!Number.isFinite(val)) return null;
    next[i] = val;
  }
  return next;
}

interface VectorSample {
  x: number;
  state: number[];
}

function integrateVectorDirection(
  f: OdeRhsFn,
  order: number,
  x0: number,
  initState: number[],
  xTarget: number,
  yBoundMin: number,
  yBoundMax: number
): VectorSample[] {
  const dir = xTarget >= x0 ? 1 : -1;
  const totalDist = Math.abs(xTarget - x0);
  if (totalDist < 1e-9) return [];

  const ySpan = Math.max(1, yBoundMax - yBoundMin);
  const yLimitLow = yBoundMin - ySpan * 0.45;
  const yLimitHigh = yBoundMax + ySpan * 0.45;
  const highOrderExplosionLimit = Math.max(500, ySpan * 60);

  const maxStep = Math.max(0.02, totalDist / 160);
  const minStep = 1e-5;
  const tol = 1e-5 * ySpan;
  const maxIterations = 1200;

  let x = x0;
  let state = initState.slice(0, order);
  while (state.length < order) state.push(0);
  let h = Math.min(maxStep, totalDist / 40);

  const out: VectorSample[] = [];
  let iter = 0;

  while (iter < maxIterations) {
    iter++;
    const remaining = (xTarget - x) * dir;
    if (remaining <= 1e-9) break;
    if (h > remaining) h = remaining;

    const signedH = h * dir;

    const full = rk4VectorStep(f, x, state, signedH);
    const mid = rk4VectorStep(f, x, state, signedH * 0.5);
    const half2 = mid ? rk4VectorStep(f, x + signedH * 0.5, mid, signedH * 0.5) : null;

    if (!full || !half2) {
      h *= 0.4;
      if (h < minStep) break;
      continue;
    }

    let errSq = 0;
    for (let i = 0; i < order; i++) {
      const diff = half2[i] - full[i];
      errSq += diff * diff;
    }
    const err = Math.sqrt(errSq);

    if (err > tol && h > minStep) {
      const factor = Math.max(0.25, Math.min(0.8, 0.9 * Math.pow(tol / (err + 1e-12), 0.25)));
      h *= factor;
      continue;
    }

    // Richardson-extrapolated 5th-order local step
    const nextX = x + signedH;
    const nextState = new Array<number>(order);
    let exploded = false;
    for (let i = 0; i < order; i++) {
      nextState[i] = half2[i] + (half2[i] - full[i]) / 15;
      if (!Number.isFinite(nextState[i])) exploded = true;
      if (order > 1 && Math.abs(nextState[i]) > highOrderExplosionLimit) exploded = true;
    }

    if (exploded) break;

    // For 1st-order ODEs, cleanly clip exiting y-window with boundary interpolation
    if (order === 1 && (nextState[0] < yLimitLow || nextState[0] > yLimitHigh)) {
      const clampY = nextState[0] < yLimitLow ? yLimitLow : yLimitHigh;
      if (Math.abs(nextState[0] - state[0]) > 1e-9) {
        const frac = (clampY - state[0]) / (nextState[0] - state[0]);
        if (frac > 0 && frac < 1) {
          out.push({ x: x + signedH * frac, state: [clampY] });
        }
      }
      break;
    }

    x = nextX;
    state = nextState;
    out.push({ x, state: nextState });

    if (err < tol * 0.15) {
      h = Math.min(maxStep, h * 1.5);
    }
  }

  return out;
}

export function solveCauchyProblems(
  ics: OdeInitialCondition[],
  config: OdeSolveConfig
): { results: OdeCurveResult[]; error: string | null } {
  const order = Math.max(1, Math.min(10, Math.round(config.order)));
  const { fn, error } = compileOdeExpr(config.rhsExpr);
  if (!fn) return { results: [], error };

  const results: OdeCurveResult[] = [];
  for (const ic of ics) {
    const initState = Array.from({ length: order }, (_, k) => ic.yInit[k] ?? 0);
    const startHighest = fn(ic.x0, initState);
    if (!Number.isFinite(startHighest)) {
      results.push({ ic, points: [], samples: [] });
      continue;
    }

    const left = integrateVectorDirection(
      fn,
      order,
      ic.x0,
      initState,
      config.xMin,
      config.yMin,
      config.yMax
    ).reverse();

    const right = integrateVectorDirection(
      fn,
      order,
      ic.x0,
      initState,
      config.xMax,
      config.yMin,
      config.yMax
    );

    const center: VectorSample = { x: ic.x0, state: initState };
    const samples = [...left, center, ...right];

    const points: Point2D[] =
      order >= 2 && config.phasePortrait
        ? samples.map((s) => ({ x: s.state[0], y: s.state[1] ?? 0 }))
        : samples.map((s) => ({ x: s.x, y: s.state[0] }));

    const derivativePoints =
      order >= 2 && !config.phasePortrait && config.showDerivative
        ? samples.map((s) => ({ x: s.x, y: s.state[1] ?? 0 }))
        : undefined;

    results.push({ ic, points, derivativePoints, samples });
  }

  return { results, error: null };
}

// ================= NUMERICAL SINGULAR & EQUILIBRIUM SOLUTION DETECTOR =================

function fmtNum(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

/**
 * Numerically detects singular solutions (envelopes / domain boundaries / Lipschitz-violation
 * loci where |∂f/∂y| → ∞) and equilibrium constant solutions.
 * - For 1st-order ODEs y' = f(x, y): detects horizontal equilibria, non-Lipschitz singular lines,
 *   AND curved singular envelopes y*(x) (e.g., Clairaut's parabola y = x^2/4).
 * - For higher-order ODEs y^(n) = f(x, y, y', ...): detects constant equilibria y ≡ c where
 *   f(x, c, 0, ..., 0) ≡ 0!
 */
export function detectSingularSolutions(config: OdeSolveConfig): SingularSolutionCurve[] {
  if (!config.detectSingular) return [];
  const { fn } = compileOdeExpr(config.rhsExpr);
  if (!fn) return [];

  const order = Math.max(1, Math.min(10, Math.round(config.order)));
  const evalConst = (x: number, y: number): number => {
    const state = new Array<number>(order).fill(0);
    state[0] = y;
    return fn(x, state);
  };

  const found: SingularSolutionCurve[] = [];
  const xSpan = Math.max(0.1, config.xMax - config.xMin);
  const ySpan = Math.max(0.1, config.yMax - config.yMin);

  // ---------- 1. Scan for horizontal equilibria & singular lines y ≡ c ----------
  const ySteps = 240;
  const xProbeCount = 16;
  const dyStep = ySpan / ySteps;
  const xProbes = Array.from(
    { length: xProbeCount },
    (_, i) => config.xMin + ((i + 0.5) / xProbeCount) * xSpan
  );

  const avgFAtY = (y: number): { maxAbs: number; validCount: number; meanF: number } => {
    let maxAbs = 0;
    let sum = 0;
    let validCount = 0;
    for (const x of xProbes) {
      const val = evalConst(x, y);
      if (Number.isFinite(val)) {
        validCount++;
        sum += val;
        if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
      }
    }
    return { maxAbs, validCount, meanF: validCount > 0 ? sum / validCount : NaN };
  };

  const candidateConstants: number[] = [];
  const pushUniqueConst = (yVal: number) => {
    const snapped =
      Math.abs(yVal - Math.round(yVal * 2) / 2) < 0.015 ? Math.round(yVal * 2) / 2 : yVal;
    if (snapped < config.yMin - 1e-4 || snapped > config.yMax + 1e-4) return;
    if (!candidateConstants.some((c) => Math.abs(c - snapped) < dyStep * 2.5)) {
      candidateConstants.push(snapped);
    }
  };

  const fVals: Array<{ y: number; maxAbs: number; meanF: number; valid: boolean }> = [];
  for (let i = 0; i <= ySteps; i++) {
    const y = config.yMin + (i / ySteps) * ySpan;
    const stats = avgFAtY(y);
    fVals.push({
      y,
      maxAbs: stats.maxAbs,
      meanF: stats.meanF,
      valid: stats.validCount >= xProbeCount * 0.75,
    });
  }

  for (let i = 0; i < fVals.length; i++) {
    const curr = fVals[i];
    const prev = i > 0 ? fVals[i - 1] : null;
    const next = i < fVals.length - 1 ? fVals[i + 1] : null;

    if (prev && prev.valid && curr.valid && prev.meanF * curr.meanF <= 0) {
      let lo = prev.y;
      let hi = curr.y;
      let fLo = prev.meanF;
      for (let it = 0; it < 20; it++) {
        const mid = 0.5 * (lo + hi);
        const mStats = avgFAtY(mid);
        if (mStats.validCount < xProbeCount * 0.75) break;
        if (fLo * mStats.meanF <= 0) hi = mid;
        else {
          lo = mid;
          fLo = mStats.meanF;
        }
      }
      const rootY = 0.5 * (lo + hi);
      if (avgFAtY(rootY).maxAbs < 0.03) pushUniqueConst(rootY);
    }

    if (
      curr.valid &&
      curr.maxAbs < 0.35 &&
      (!prev || !prev.valid || curr.maxAbs <= prev.maxAbs) &&
      (!next || !next.valid || curr.maxAbs <= next.maxAbs)
    ) {
      let lo = prev ? prev.y : curr.y;
      let hi = next ? next.y : curr.y;
      for (let it = 0; it < 22; it++) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        const v1 = avgFAtY(m1);
        const v2 = avgFAtY(m2);
        const s1 = v1.validCount >= xProbeCount * 0.75 ? v1.maxAbs : 1e9;
        const s2 = v2.validCount >= xProbeCount * 0.75 ? v2.maxAbs : 1e9;
        if (s1 < s2) hi = m2;
        else lo = m1;
      }
      const bestY = 0.5 * (lo + hi);
      const bestStats = avgFAtY(bestY);
      if (bestStats.validCount >= xProbeCount * 0.75 && bestStats.maxAbs < 0.025) {
        pushUniqueConst(bestY);
      }
    }

    if (prev && prev.valid !== curr.valid) {
      let validY = prev.valid ? prev.y : curr.y;
      let invalidY = prev.valid ? curr.y : prev.y;
      for (let it = 0; it < 22; it++) {
        const mid = 0.5 * (validY + invalidY);
        const s = avgFAtY(mid);
        if (s.validCount >= xProbeCount * 0.75) validY = mid;
        else invalidY = mid;
      }
      if (avgFAtY(validY).maxAbs < 0.08) pushUniqueConst(validY);
    }
  }

  for (const c of candidateConstants) {
    const eps1 = 1e-4;
    const eps2 = 1e-6;
    const midX = 0.5 * (config.xMin + config.xMax);

    const fPlus1 = evalConst(midX, c + eps1);
    const fMinus1 = evalConst(midX, c - eps1);
    const fPlus2 = evalConst(midX, c + eps2);
    const fMinus2 = evalConst(midX, c - eps2);

    const isDomainEdge = !Number.isFinite(fPlus1) || !Number.isFinite(fMinus1);
    const df1 = Number.isFinite(fPlus1)
      ? Math.abs(fPlus1 / eps1)
      : Number.isFinite(fMinus1)
        ? Math.abs(fMinus1 / eps1)
        : 0;
    const df2 = Number.isFinite(fPlus2)
      ? Math.abs(fPlus2 / eps2)
      : Number.isFinite(fMinus2)
        ? Math.abs(fMinus2 / eps2)
        : 0;

    const isNonLipschitz = isDomainEdge || (df2 > 25 && df2 > df1 * 2.2);
    const signedDeriv =
      Number.isFinite(fPlus1) && Number.isFinite(fMinus1)
        ? (fPlus1 - fMinus1) / (2 * eps1)
        : 0;

    let kind: SingularSolutionCurve['kind'] = 'equilibrium';
    let label = `Равновесие: y = ${fmtNum(c)}`;
    if (isNonLipschitz) {
      kind = 'singular';
      label = `Особое: y = ${fmtNum(c)}`;
    } else if (order === 1 && signedDeriv < -1e-3) {
      kind = 'equilibrium-stable';
      label = `Уст. равновесие: y = ${fmtNum(c)}`;
    } else if (order === 1 && signedDeriv > 1e-3) {
      kind = 'equilibrium-unstable';
      label = `Неуст. равновесие: y = ${fmtNum(c)}`;
    }

    const pts: Point2D[] = [];
    for (let k = 0; k <= 40; k++) {
      pts.push({ x: config.xMin + (k / 40) * xSpan, y: c });
    }

    found.push({
      id: `const-${fmtNum(c)}`,
      kind,
      label,
      points: pts,
      residual: avgFAtY(c).maxAbs,
    });
  }

  // ---------- 2. Curved singular envelopes y*(x) for 1st-order ODEs ----------
  if (order !== 1) return found;

  const xCols = 96;
  const yRows = 160;
  const yColStep = ySpan / yRows;
  const colCandidates: Array<{ x: number; ys: number[] }> = [];

  for (let ix = 0; ix <= xCols; ix++) {
    const x = config.xMin + (ix / xCols) * xSpan;
    const ys: number[] = [];

    let prevValid = false;
    let prevY = config.yMin;
    let prevVal = NaN;

    for (let iy = 0; iy <= yRows; iy++) {
      const y = config.yMin + (iy / yRows) * ySpan;
      const val = evalConst(x, y);
      const valid = Number.isFinite(val);

      if (iy > 0 && valid !== prevValid) {
        let vy = valid ? y : prevY;
        let ivy = valid ? prevY : y;
        for (let it = 0; it < 16; it++) {
          const mid = 0.5 * (vy + ivy);
          if (Number.isFinite(evalConst(x, mid))) vy = mid;
          else ivy = mid;
        }
        ys.push(vy);
      } else if (iy > 1 && valid && prevValid) {
        const slopeApprox = Math.abs((val - prevVal) / yColStep);
        if (slopeApprox > 12) {
          const mid = 0.5 * (y + prevY);
          const eps = 1e-5;
          const dMid =
            (Math.abs(evalConst(x, mid + eps) - evalConst(x, mid)) +
              Math.abs(evalConst(x, mid) - evalConst(x, mid - eps))) /
            (2 * eps);
          if (Number.isFinite(dMid) && dMid > slopeApprox * 2.5) {
            ys.push(mid);
          }
        }
      }

      prevValid = valid;
      prevY = y;
      prevVal = val;
    }

    const uniqueYs: number[] = [];
    for (const y of ys) {
      if (!uniqueYs.some((u) => Math.abs(u - y) < yColStep * 2)) {
        uniqueYs.push(y);
      }
    }
    colCandidates.push({ x, ys: uniqueYs });
  }

  const chains: Point2D[][] = [];
  const dxStep = xSpan / xCols;
  const maxJumpY = Math.max(yColStep * 6, dxStep * 6);

  for (const col of colCandidates) {
    const usedChain = new Set<number>();
    for (const y of col.ys) {
      let bestIdx = -1;
      let bestDist = maxJumpY;
      for (let ci = 0; ci < chains.length; ci++) {
        if (usedChain.has(ci)) continue;
        const chain = chains[ci];
        const last = chain[chain.length - 1];
        if (Math.abs(col.x - last.x) > dxStep * 2.5) continue;
        const dy = Math.abs(y - last.y);
        if (dy < bestDist) {
          bestDist = dy;
          bestIdx = ci;
        }
      }
      if (bestIdx !== -1) {
        chains[bestIdx].push({ x: col.x, y });
        usedChain.add(bestIdx);
      } else {
        chains.push([{ x: col.x, y }]);
        usedChain.add(chains.length - 1);
      }
    }
  }

  let envelopeCounter = 1;
  for (const chain of chains) {
    if (chain.length < 10) continue;

    const yMinChain = Math.min(...chain.map((p) => p.y));
    const yMaxChain = Math.max(...chain.map((p) => p.y));
    if (
      yMaxChain - yMinChain < ySpan * 0.015 &&
      candidateConstants.some((c) => Math.abs(c - 0.5 * (yMinChain + yMaxChain)) < ySpan * 0.03)
    ) {
      continue;
    }

    let residualSum = 0;
    let residualCount = 0;
    for (let k = 1; k < chain.length - 1; k++) {
      const pPrev = chain[k - 1];
      const pCurr = chain[k];
      const pNext = chain[k + 1];
      const dx = pNext.x - pPrev.x;
      if (Math.abs(dx) < 1e-9) continue;
      const numericDyDx = (pNext.y - pPrev.y) / dx;
      const rhsVal = evalConst(pCurr.x, pCurr.y);
      if (!Number.isFinite(rhsVal)) continue;
      const scale = Math.max(1, Math.abs(numericDyDx), Math.abs(rhsVal));
      residualSum += Math.abs(numericDyDx - rhsVal) / scale;
      residualCount++;
    }

    if (residualCount >= 6) {
      const meanRelResidual = residualSum / residualCount;
      if (meanRelResidual < 0.14) {
        found.push({
          id: `envelope-${envelopeCounter}`,
          kind: 'singular',
          label: `Особое решение (огибающая #${envelopeCounter})`,
          points: chain,
          residual: meanRelResidual,
        });
        envelopeCounter++;
      }
    }
  }

  return found;
}

// ================= PURE TIKZ EXPORT FOR ODE VISUALIZER =================

function getTikzColor(colorId: string): string {
  return GRAPH_COLORS.find((c) => c.id === colorId)?.tikz || 'blue!75!black';
}

function reducePoints(pts: Point2D[], maxPoints = 65): Point2D[] {
  if (pts.length <= maxPoints) return pts;
  const step = (pts.length - 1) / (maxPoints - 1);
  const out: Point2D[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(pts[Math.round(i * step)]);
  }
  return out;
}

export function generateOdeTikzCode(
  curves: OdeCurveResult[],
  singulars: SingularSolutionCurve[],
  config: OdeSolveConfig
): string {
  const { fn } = compileOdeExpr(config.rhsExpr);
  const lines: string[] = [];

  if (config.wrapInFigure) {
    lines.push('\\begin{figure}[H]');
    lines.push('  \\centering');
  }

  const indent = config.wrapInFigure ? '  ' : '';
  const isPhase = config.order >= 2 && config.phasePortrait;
  const xMin = isPhase ? config.yMin : config.xMin;
  const xMax = isPhase ? config.yMax : config.xMax;
  const yMin = config.yMin;
  const yMax = config.yMax;
  const xLabel = isPhase ? '$y$' : '$x$';
  const yLabel = isPhase ? "$y'$" : '$y$';

  lines.push(`${indent}\\begin{tikzpicture}[scale=${fmtNum(config.tikzScale)}, >=stealth]`);
  lines.push(
    `${indent}  \\draw[help lines, color=gray!25, step=1] (${fmtNum(xMin)}, ${fmtNum(yMin)}) grid (${fmtNum(xMax)}, ${fmtNum(yMax)});`
  );

  if (yMin <= 0 && yMax >= 0) {
    lines.push(
      `${indent}  \\draw[->, thick] (${fmtNum(xMin)}, 0) -- (${fmtNum(xMax + 0.35)}, 0) node[right] {${xLabel}};`
    );
  }
  if (xMin <= 0 && xMax >= 0) {
    lines.push(
      `${indent}  \\draw[->, thick] (0, ${fmtNum(yMin)}) -- (0, ${fmtNum(yMax + 0.35)}) node[above] {${yLabel}};`
    );
  }

  lines.push(`${indent}  \\begin{scope}`);
  lines.push(
    `${indent}    \\clip (${fmtNum(xMin)}, ${fmtNum(yMin)}) rectangle (${fmtNum(xMax)}, ${fmtNum(yMax)});`
  );

  if (config.order === 1 && config.showSlopeField && fn) {
    const nx = Math.max(8, Math.min(18, config.slopeDensity));
    const ny = Math.max(6, Math.min(16, Math.round(nx * 0.8)));
    const dx = (xMax - xMin) / nx;
    const dy = (yMax - yMin) / ny;
    const segLen = Math.min(dx, dy) * 0.36;

    lines.push(`${indent}    % Поле направлений`);
    for (let ix = 0; ix <= nx; ix++) {
      const x = xMin + ix * dx;
      for (let iy = 0; iy <= ny; iy++) {
        const y = yMin + iy * dy;
        const slope = fn(x, [y]);
        if (!Number.isFinite(slope)) continue;
        const angle = Math.atan(slope);
        const rx = Math.cos(angle) * segLen;
        const ry = Math.sin(angle) * segLen;
        lines.push(
          `${indent}    \\draw[gray!55, thin] (${fmtNum(x - rx)}, ${fmtNum(y - ry)}) -- (${fmtNum(x + rx)}, ${fmtNum(y + ry)});`
        );
      }
    }
  }

  for (const c of curves) {
    if (c.points.length < 2) continue;
    const color = getTikzColor(c.ic.colorId);
    const reduced = reducePoints(c.points, 60);
    const coords = reduced.map((p) => `(${fmtNum(p.x)}, ${fmtNum(p.y)})`).join(' ');
    lines.push(`${indent}    \\draw[${color}, very thick] plot[smooth] coordinates {${coords}};`);

    if (c.derivativePoints && c.derivativePoints.length >= 2) {
      const redDeriv = reducePoints(c.derivativePoints, 60);
      const dCoords = redDeriv.map((p) => `(${fmtNum(p.x)}, ${fmtNum(p.y)})`).join(' ');
      lines.push(
        `${indent}    \\draw[${color}, thick, dashed] plot[smooth] coordinates {${dCoords}};`
      );
    }
  }

  if (!isPhase) {
    for (const s of singulars) {
      if (s.points.length < 2) continue;
      const reduced = reducePoints(s.points, 55);
      const coords = reduced.map((p) => `(${fmtNum(p.x)}, ${fmtNum(p.y)})`).join(' ');
      const style =
        s.kind === 'singular'
          ? 'red!80!black, very thick, dash pattern=on 5pt off 2.5pt on 1.5pt off 2.5pt'
          : s.kind === 'equilibrium-stable'
            ? 'teal!80!black, thick, dashed'
            : 'orange!85!black, thick, dotted';
      lines.push(`${indent}    % ${s.label}`);
      lines.push(`${indent}    \\draw[${style}] plot[smooth] coordinates {${coords}};`);
    }
  }

  for (const c of curves) {
    const color = getTikzColor(c.ic.colorId);
    const px = isPhase ? (c.ic.yInit[0] ?? 0) : c.ic.x0;
    const py = isPhase ? (c.ic.yInit[1] ?? 0) : (c.ic.yInit[0] ?? 0);
    lines.push(`${indent}    \\fill[${color}] (${fmtNum(px)}, ${fmtNum(py)}) circle (2.2pt);`);
  }

  lines.push(`${indent}  \\end{scope}`);
  lines.push(`${indent}\\end{tikzpicture}`);

  if (config.wrapInFigure) {
    const cap = config.caption.trim() || `Решение задачи Коши`;
    lines.push(`  \\caption{${cap}}`);
    lines.push('\\end{figure}');
  }

  return lines.join('\n');
}
