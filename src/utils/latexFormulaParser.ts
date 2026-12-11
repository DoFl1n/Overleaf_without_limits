import { compileMathExpr, generateTikzCode } from './graphTikz';
import {
  compileOdeExpr,
  detectSingularSolutions,
  formatDerivativeName,
  generateOdeTikzCode,
  normalizeDerivativeNotations,
  solveCauchyProblems,
  type OdeInitialCondition,
  type OdeSolveConfig,
} from './odeSolver';

export interface ParsedFunctionSelection {
  kind: 'function';
  expr: string;
  displayTex: string;
}

export interface ParsedOdeSelection {
  kind: 'ode';
  order: number;
  rhsExpr: string;
  displayTex: string;
  initialCondition?: {
    x0: number;
    yInit: number[];
  };
}

export type ParsedLatexSelection = ParsedFunctionSelection | ParsedOdeSelection;

/**
 * Extracts balanced `{...}` group starting at `startIdx` (which points to `{`).
 */
function readBraceGroup(str: string, startIdx: number): { content: string; endIdx: number } | null {
  if (str[startIdx] !== '{') return null;
  let depth = 0;
  for (let i = startIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: str.slice(startIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

/**
 * Recursively replaces LaTeX commands like \frac{A}{B}, \sqrt[n]{A}, \sqrt{A}
 * while respecting nested curly braces.
 */
function expandLatexCommands(raw: string): string {
  let s = raw;

  // 1. Replace \frac, \dfrac, \tfrac
  let safety = 0;
  while (/\\[dt]?frac\b/.test(s) && safety++ < 40) {
    const m = s.match(/\\[dt]?frac\s*/);
    if (!m || m.index === undefined) break;
    const afterCmd = m.index + m[0].length;
    const numGroup = readBraceGroup(s, afterCmd);
    if (!numGroup) break;
    let cursor = numGroup.endIdx;
    while (cursor < s.length && /\s/.test(s[cursor])) cursor++;
    const denGroup = readBraceGroup(s, cursor);
    if (!denGroup) break;

    const num = numGroup.content.trim();
    const den = denGroup.content.trim();

    // Check for Leibniz derivatives: \frac{dy}{dx}, \frac{d^n y}{dx^n}, \frac{d^{n} y}{dx^{n}}
    const leibniz1 =
      /^d\s*y$/.test(num) && /^d\s*[xt]$/.test(den);
    const leibnizN =
      num.match(/^d\^\{?(\d+)\}?\s*y$/) && den.match(/^d\s*[xt]\^\{?(\d+)\}?$/);

    let replacement: string;
    if (leibniz1) {
      replacement = ' y1 ';
    } else if (leibnizN) {
      const n = num.match(/^d\^\{?(\d+)\}?\s*y$/)![1];
      replacement = ` y${n} `;
    } else {
      replacement = `((${expandLatexCommands(num)})/(${expandLatexCommands(den)}))`;
    }
    s = s.slice(0, m.index) + replacement + s.slice(denGroup.endIdx);
  }

  // 2. Replace \sqrt[n]{A} and \sqrt{A}
  safety = 0;
  while (/\\sqrt\b/.test(s) && safety++ < 40) {
    const m = s.match(/\\sqrt\s*/);
    if (!m || m.index === undefined) break;
    let cursor = m.index + m[0].length;
    let rootN: string | null = null;
    if (s[cursor] === '[') {
      const closeBracket = s.indexOf(']', cursor);
      if (closeBracket !== -1) {
        rootN = s.slice(cursor + 1, closeBracket).trim();
        cursor = closeBracket + 1;
        while (cursor < s.length && /\s/.test(s[cursor])) cursor++;
      }
    }
    const argGroup = readBraceGroup(s, cursor);
    if (!argGroup) break;
    const inner = expandLatexCommands(argGroup.content.trim());
    let replacement: string;
    if (!rootN || rootN === '2') replacement = `sqrt(${inner})`;
    else if (rootN === '3') replacement = `cbrt(${inner})`;
    else replacement = `((${inner})^(1/(${rootN})))`;
    s = s.slice(0, m.index) + replacement + s.slice(argGroup.endIdx);
  }

  // 3. Replace e^{...} -> exp(...)
  safety = 0;
  while (/\be\^\{/.test(s) && safety++ < 30) {
    const m = s.match(/\be\^\{/);
    if (!m || m.index === undefined) break;
    const grp = readBraceGroup(s, m.index + 2);
    if (!grp) break;
    const inner = expandLatexCommands(grp.content.trim());
    s = s.slice(0, m.index) + `exp(${inner})` + s.slice(grp.endIdx);
  }

  // 4. Replace remaining ^{...} -> ^(...)
  safety = 0;
  while (/\^\{/.test(s) && safety++ < 40) {
    const idx = s.indexOf('^{');
    const grp = readBraceGroup(s, idx + 1);
    if (!grp) break;
    const inner = grp.content.trim();
    // Preserve y^{(n)} derivative notation if preceded by y
    if (idx > 0 && s[idx - 1] === 'y' && /^\(\d+\)$/.test(inner)) {
      const n = inner.slice(1, -1);
      s = s.slice(0, idx - 1) + `y${n}` + s.slice(grp.endIdx);
    } else {
      s = s.slice(0, idx) + `^(${expandLatexCommands(inner)})` + s.slice(grp.endIdx);
    }
  }

  return s;
}

export function latexToMathExpr(rawLatex: string): string {
  let s = rawLatex.trim();

  // Strip LaTeX math environments & delimiters
  s = s.replace(/\\begin\{(?:equation|align|gather|multline)\*?\}/g, '');
  s = s.replace(/\\end\{(?:equation|align|gather|multline)\*?\}/g, '');
  s = s.replace(/\\label\{[^}]*\}/g, '');
  s = s.replace(/\\tag\{[^}]*\}/g, '');
  s = s.replace(/^\$\$|\$\$$/g, '');
  s = s.replace(/^\$|\$$/g, '');
  s = s.replace(/^\\\[|\\\]$/g, '');
  s = s.replace(/^\\\(|\\\)$/g, '');
  s = s.replace(/&/g, ' ');
  s = s.replace(/\\\\/g, ' ');
  s = s.replace(/[.;]\s*$/, '');

  // Normalize Newton dots: \dddot{y}, \ddot{y}, \dot{y}
  s = s.replace(/\\dddot\{\s*y\s*\}/g, ' y3 ');
  s = s.replace(/\\ddot\{\s*y\s*\}/g, ' y2 ');
  s = s.replace(/\\dot\{\s*y\s*\}/g, ' y1 ');

  // Normalize \left| ... \right| and |...|
  s = s.replace(/\\left\s*\|([^|]+)\\right\s*\|/g, 'abs($1)');
  s = s.replace(/\|([^|]+)\|/g, 'abs($1)');

  // Strip sizing & spacing commands
  s = s.replace(/\\(?:left|right|bigl|bigr|Bigl|Bigr|biggl|biggr|big|Big)\b/g, '');
  s = s.replace(/\\(?:quad|qquad|,|;|!|:| )/g, ' ');
  s = s.replace(/\\(?:cdot|times)/g, '*');
  s = s.replace(/−|–|—/g, '-');

  // Expand \frac, \sqrt, e^{...}, ^{...}
  s = expandLatexCommands(s);

  // Trig power shorthand: \sin^2(x) or \sin^2 x -> (sin(x))^2
  s = s.replace(
    /\\(sin|cos|tan|tg|cot|ctg|sinh|cosh|tanh)\^\(?(\d+)\)?\s*(\([^)]+\)|[a-zA-Z0-9_]+)/g,
    '($1($3))^$2'
  );

  // Known LaTeX function names
  s = s.replace(
    /\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|tg|cot|ctg|exp|ln|log|pi)\b/g,
    (_m, fn: string) => {
      if (fn === 'arcsin') return 'asin';
      if (fn === 'arccos') return 'acos';
      if (fn === 'arctan') return 'atan';
      return fn;
    }
  );
  s = s.replace(/\\operatorname\{([^}]+)\}/g, '$1');

  // Normalize y^(n) and y''' -> y3, etc. (also handle leading numeric coefficient like 2y'' -> 2 * y2)
  s = s.replace(/(\d)(y(?:\^\{?\(\d+\)\}?|'+))/g, '$1 * $2');
  s = normalizeDerivativeNotations(s);
  s = s.replace(/(\d)\s+(y\d+)\b/g, '$1 * $2');

  // Normalize y(x), y'(x), y''(x), y1(x) -> y, y1, y2 (function-of-x notation in ODEs!)
  s = s.replace(/\b(y\d*)\s*\(\s*[xt]\s*\)/g, '$1');

  // Convert remaining curly braces to parentheses
  s = s.replace(/\{/g, '(').replace(/\}/g, ')');

  // Normalize spaces
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Splits a math expression into top-level additive terms with their signs:
 * e.g. "y2 + 0.2*y1 - sin(x)" -> [{ sign: 1, term: "y2" }, { sign: 1, term: "0.2*y1" }, { sign: -1, term: "sin(x)" }]
 */
function splitTopLevelTerms(expr: string): Array<{ sign: 1 | -1; term: string }> {
  const result: Array<{ sign: 1 | -1; term: string }> = [];
  let depth = 0;
  let start = 0;
  let currentSign: 1 | -1 = 1;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === '+' || ch === '-')) {
      const piece = expr.slice(start, i).trim();
      if (piece.length > 0) {
        result.push({ sign: currentSign, term: piece });
        currentSign = ch === '+' ? 1 : -1;
        start = i + 1;
      } else {
        // Leading unary sign
        if (ch === '-') currentSign = currentSign === 1 ? -1 : 1;
        start = i + 1;
      }
    }
  }
  const tail = expr.slice(start).trim();
  if (tail.length > 0) {
    result.push({ sign: currentSign, term: tail });
  }
  return result;
}

/**
 * Attempts to algebraically isolate the highest derivative `targetVar` (e.g. `y3`)
 * from an equation `lhs = rhs`, assuming `targetVar` enters linearly.
 */
function isolateHighestDerivative(
  lhs: string,
  rhs: string,
  targetVar: string
): string | null {
  const exactRegex = new RegExp(`^${targetVar}$`);
  if (exactRegex.test(lhs.trim()) && !new RegExp(`\\b${targetVar}\\b`).test(rhs)) {
    return rhs.trim();
  }
  if (exactRegex.test(rhs.trim()) && !new RegExp(`\\b${targetVar}\\b`).test(lhs)) {
    return lhs.trim();
  }

  // Move everything to lhs - rhs = 0:
  const lhsTerms = splitTopLevelTerms(lhs);
  const rhsTerms = splitTopLevelTerms(rhs).map((t) => ({
    sign: (t.sign === 1 ? -1 : 1) as 1 | -1,
    term: t.term,
  }));
  const allTerms = [...lhsTerms, ...rhsTerms];

  const varRegex = new RegExp(`\\b${targetVar}\\b`);
  const targetTerms: Array<{ sign: 1 | -1; coeff: string }> = [];
  const otherTerms: Array<{ sign: 1 | -1; term: string }> = [];

  for (const item of allTerms) {
    if (!varRegex.test(item.term)) {
      otherTerms.push(item);
      continue;
    }
    const t = item.term.trim();
    if (t === targetVar) {
      targetTerms.push({ sign: item.sign, coeff: '1' });
      continue;
    }
    // Check coeff * targetVar or targetVar * coeff or coeff targetVar
    const prefixMatch = t.match(new RegExp(`^(.+?)\\s*\\*?\\s*${targetVar}$`));
    if (prefixMatch && !varRegex.test(prefixMatch[1])) {
      targetTerms.push({ sign: item.sign, coeff: prefixMatch[1].trim() });
      continue;
    }
    const suffixMatch = t.match(new RegExp(`^${targetVar}\\s*\\*\\s*(.+)$`));
    if (suffixMatch && !varRegex.test(suffixMatch[1])) {
      targetTerms.push({ sign: item.sign, coeff: suffixMatch[1].trim() });
      continue;
    }
    // Nonlinear occurrence (e.g. (y')^2 = ...): cannot trivially isolate linearly
    return null;
  }

  if (targetTerms.length === 0) return null;

  // Build numerator = -(otherTerms)
  const buildSignedSum = (items: Array<{ sign: 1 | -1; expr: string }>): string => {
    if (items.length === 0) return '0';
    return items
      .map((it, idx) => {
        if (idx === 0) return it.sign === -1 ? `-${it.expr}` : it.expr;
        return it.sign === -1 ? `- ${it.expr}` : `+ ${it.expr}`;
      })
      .join(' ');
  };

  const rhsSum = buildSignedSum(
    otherTerms.map((o) => ({ sign: (o.sign === 1 ? -1 : 1) as 1 | -1, expr: o.term }))
  );

  // If single target term with coeff = 1 and sign = +1
  if (targetTerms.length === 1 && targetTerms[0].coeff === '1') {
    if (targetTerms[0].sign === 1) return rhsSum;
    // sign = -1 -> negate rhsSum
    return buildSignedSum(otherTerms.map((o) => ({ sign: o.sign, expr: o.term })));
  }

  const coeffSum = buildSignedSum(
    targetTerms.map((t) => ({ sign: t.sign, expr: t.coeff }))
  );
  // Guard against degenerate cancellation such as `y'' - y'' = x` where coeffSum ≡ 0
  const compiledCoeff = compileOdeExpr(prettifyDerivatives(coeffSum));
  if (compiledCoeff.fn) {
    const probes: Array<[number, number[]]> = [
      [0.37, [0.51, -0.23, 0.77, 0.11]],
      [-1.41, [1.29, 0.63, -0.42, 0.89]],
      [2.17, [-0.83, 1.15, 0.34, -0.61]],
    ];
    const allZero = probes.every(([px, ps]) => {
      const v = compiledCoeff.fn!(px, ps);
      return Number.isFinite(v) && Math.abs(v) < 1e-12;
    });
    if (allZero) return null;
  }
  return `(${rhsSum}) / (${coeffSum})`;
}

/**
 * Formats internal canonical `y1`, `y2`, `y3`, `y4` back to readable `y'`, `y''`, `y'''`, `y^(4)`.
 */
function prettifyDerivatives(expr: string): string {
  return expr.replace(/\by(\d+)\b/g, (_m, nStr: string) => {
    const k = parseInt(nStr, 10);
    return formatDerivativeName(k);
  });
}

/**
 * Parses a highlighted LaTeX or plain-text math fragment into either:
 *  - a plottable function f(x), or
 *  - an arbitrary-order ODE y^(n) = f(x, y, y', ..., y^(n-1)) with optional inline Cauchy ICs.
 */
export function parseLatexSelection(rawSelection: string): ParsedLatexSelection | null {
  const trimmed = rawSelection.trim();
  if (!trimmed || trimmed.length > 600) return null;

  // Split optional comma/semicolon-separated clauses (e.g. "y'' + y = 0, y(0) = 1, y'(0) = 0")
  const clauses = trimmed
    .replace(/\\(?:quad|qquad|,|;)/g, ' ')
    .split(/[,;]\s*(?=(?:\\?dot|y|\\frac))/)
    .map((c) => c.trim())
    .filter(Boolean);

  const primaryRaw = clauses[0] || trimmed;
  const converted = latexToMathExpr(primaryRaw);
  if (!converted) return null;

  // Check if any derivative y1, y2, ..., y10 appears
  const derivMatches = Array.from(converted.matchAll(/\by(\d+)\b/g)).map((m) =>
    parseInt(m[1], 10)
  );
  const maxOrder = derivMatches.length > 0 ? Math.max(...derivMatches) : 0;

  if (maxOrder >= 1 && maxOrder <= 10) {
    const eqIdx = converted.indexOf('=');
    let rhsExpr: string | null = null;

    if (eqIdx !== -1) {
      const lhs = converted.slice(0, eqIdx).trim();
      const rhs = converted.slice(eqIdx + 1).trim();
      rhsExpr = isolateHighestDerivative(lhs, rhs, `y${maxOrder}`);
    } else {
      // Bare expression containing y' etc. -> treat as y^(maxOrder+1) = converted? Only if valid
      return null;
    }

    if (!rhsExpr) return null;
    const prettyRhs = prettifyDerivatives(rhsExpr);
    const check = compileOdeExpr(prettyRhs);
    if (!check.fn) return null;

    // Parse optional inline Cauchy initial conditions from remaining clauses: y(x0)=a, y'(x0)=b, ...
    let icX0: number | null = null;
    const icVals = new Map<number, number>();
    for (let i = 1; i < clauses.length; i++) {
      const normClause = normalizeDerivativeNotations(
        clauses[i].replace(/^\$|\$$/g, '').trim()
      );
      const icMatch = normClause.match(
        /^y(\d*)\s*\(\s*([-+]?\d*\.?\d+)\s*\)\s*=\s*([-+]?\d*\.?\d+)$/
      );
      if (icMatch) {
        const derivOrder = icMatch[1] ? parseInt(icMatch[1], 10) : 0;
        const xVal = parseFloat(icMatch[2]);
        const yVal = parseFloat(icMatch[3]);
        if (!Number.isNaN(xVal) && !Number.isNaN(yVal)) {
          if (icX0 === null) icX0 = xVal;
          icVals.set(derivOrder, yVal);
        }
      }
    }

    const initialCondition =
      icX0 !== null
        ? {
            x0: icX0,
            yInit: Array.from({ length: maxOrder }, (_, k) => icVals.get(k) ?? 0),
          }
        : undefined;

    const cleanDisplay = primaryRaw
      .replace(/^\$\$|\$\$$/g, '')
      .replace(/^\$|\$$/g, '')
      .replace(/^\\\[|\\\]$/g, '')
      .replace(/\\begin\{[^}]+\}|\\end\{[^}]+\}/g, '')
      .replace(/\\label\{[^}]*\}/g, '')
      .trim();

    return {
      kind: 'ode',
      order: maxOrder,
      rhsExpr: prettyRhs,
      displayTex: cleanDisplay,
      initialCondition,
    };
  }

  // Otherwise check if it's a plottable function: "y = expr", "f(x) = expr", or bare "expr"
  let fnExpr = converted;
  const assignMatch = converted.match(/^(?:[a-zA-Z]\s*\(\s*[xt]\s*\)|y)\s*=\s*(.+)$/);
  if (assignMatch) {
    fnExpr = assignMatch[1].trim();
  } else if (converted.includes('=')) {
    // Non-function equality like "a = b" without y/f(x)
    return null;
  }

  // Normalize independent variable t -> x (including implicit coeff like 2t^3, excluding identifiers like tan/sqrt/cbrt)
  const normalizedX = fnExpr.replace(/(?<![a-zA-Z_])t(?![a-zA-Z0-9_])/g, 'x');
  const checkFn = compileMathExpr(normalizedX);
  if (!checkFn.fn) return null;

  // Avoid triggering on trivial bare numbers like "42" or single variable "x" without assignment
  if (!assignMatch && /^[-+]?\d*\.?\d+$/.test(normalizedX.trim())) {
    return null;
  }

  const cleanDisplay = primaryRaw
    .replace(/^\$\$|\$\$$/g, '')
    .replace(/^\$|\$$/g, '')
    .replace(/^\\\[|\\\]$/g, '')
    .replace(/\\begin\{[^}]+\}|\\end\{[^}]+\}/g, '')
    .replace(/\\label\{[^}]*\}/g, '')
    .trim();

  return {
    kind: 'function',
    expr: normalizedX,
    displayTex: cleanDisplay,
  };
}

/**
 * Generates an immediately compilable TikZ figure from a parsed selection
 * (used for 1-click "Вставить график ниже" right in the editor!).
 */
export function generateQuickTikzFromSelection(parsed: ParsedLatexSelection): string {
  if (parsed.kind === 'function') {
    return generateTikzCode(
      [
        {
          id: 'sel-fn',
          kind: 'formula',
          expr: parsed.expr,
          colorId: 'blue',
          strokeStyle: 'solid',
          lineWidth: 'very thick',
          label: `$${parsed.displayTex}$`,
        },
      ],
      {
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
        caption: `График $${parsed.displayTex}$`,
      }
    );
  }

  // ODE: build default Cauchy ICs (or use inline ICs if user selected them!)
  const cfg: OdeSolveConfig = {
    order: parsed.order,
    rhsExpr: parsed.rhsExpr,
    xMin: parsed.order === 1 ? -4 : 0,
    xMax: parsed.order === 1 ? 4 : 10,
    yMin: -4,
    yMax: 4,
    showSlopeField: parsed.order === 1,
    slopeDensity: 14,
    detectSingular: true,
    showDerivative: false,
    phasePortrait: false,
    tikzScale: 0.85,
    wrapInFigure: true,
    caption: `Численное решение ОДУ $${parsed.displayTex}$`,
  };

  let ics: OdeInitialCondition[];
  if (parsed.initialCondition) {
    ics = [
      {
        id: 'sel-ic-0',
        x0: parsed.initialCondition.x0,
        yInit: parsed.initialCondition.yInit,
        colorId: 'blue',
      },
    ];
  } else if (parsed.order === 1) {
    ics = [
      { id: 'ic-1', x0: 0, yInit: [0.5], colorId: 'blue' },
      { id: 'ic-2', x0: 0, yInit: [1.5], colorId: 'emerald' },
      { id: 'ic-3', x0: 0, yInit: [-1], colorId: 'violet' },
    ];
  } else {
    const init1 = Array.from({ length: parsed.order }, (_, k) => (k === 0 ? 1 : 0));
    const init2 = Array.from({ length: parsed.order }, (_, k) => (k === 1 ? 1 : 0));
    ics = [
      { id: 'ic-1', x0: 0, yInit: init1, colorId: 'blue' },
      { id: 'ic-2', x0: 0, yInit: init2, colorId: 'emerald' },
    ];
  }

  const { results } = solveCauchyProblems(ics, cfg);
  const singulars = detectSingularSolutions(cfg);
  return generateOdeTikzCode(results, singulars, cfg);
}
