/**
 * Formal Language Theory Verification against REAL production code:
 *   1. Independent LaTeX Pushdown Automaton (PDA) verifying `smartInsertImageInTex`
 *      and `smartInsertBlockInTex` (electron/services/texInserter.ts).
 *   2. Context-Free Grammar (CFG) & Algebraic Soundness Verifier for
 *      `parseLatexSelection`, `compileMathExpr`, and `compileOdeExpr`.
 *   3. Path Confinement Formal Property Checker for `safeResolve`.
 */

import {
  smartInsertBlockInTex,
  smartInsertImageInTex,
} from '../electron/services/texInserter';
import { safeResolve } from '../electron/services/projectService';
import { compareSemver } from '../electron/services/updateService';
import {
  getUpdateInstallMode,
  selectReleaseAssetForPlatform,
} from '../electron/platform';
import { compileMathExpr } from '../src/utils/graphTikz';
import { compileOdeExpr } from '../src/utils/odeSolver';
import { parseLatexSelection } from '../src/utils/latexFormulaParser';

export interface FormalCheckFailure {
  suite: string;
  caseName: string;
  details: string;
}

export interface FormalSuiteSummary {
  suite: string;
  totalChecks: number;
  passed: number;
  failures: FormalCheckFailure[];
}

// ============================================================================
// 1. Independent LaTeX Pushdown Automaton (PDA) P = (Q, Σ, Γ, δ, q0, Z0)
// ============================================================================

const PROTECTED_ENVS = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
  'flalign',
  'flalign*',
  'eqnarray',
  'eqnarray*',
  'tabular',
  'tabular*',
  'table',
  'table*',
  'figure',
  'figure*',
  'tikzpicture',
  'lstlisting',
  'verbatim',
  'minted',
  'matrix',
  'pmatrix',
  'bmatrix',
  'cases',
]);

/**
 * Exact formal-language comment stripper using backslash-run parity:
 * A `%` begins a comment iff it is preceded by an EVEN number of backslashes.
 *   `% comment`      -> 0 backslashes (even) -> comment
 *   `\% literal`     -> 1 backslash   (odd)  -> NOT a comment
 *   `\\% comment`    -> 2 backslashes (even) -> comment!
 *   `\\\% literal`   -> 3 backslashes (odd)  -> NOT a comment
 */
function pdaStripComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%') {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) backslashes++;
      if (backslashes % 2 === 0) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

interface PdaLineReport {
  stackBefore: string[];
  stackAfter: string[];
  balanceError: string | null;
}

/**
 * Runs an independent left-to-right lexical Pushdown Automaton over all lines of a LaTeX doc.
 * Stack alphabet Γ = env names ∪ {'\\[', '$$'}.
 */
function runLatexPda(content: string): {
  lines: string[];
  reports: PdaLineReport[];
  finalStack: string[];
  balanceErrors: string[];
  activePreamblePackages: Set<string>;
  beginDocLine: number; // 1-based, or -1
  endDocLine: number; // 1-based, or -1
} {
  const lines = content.split(/\r?\n/);
  const stack: string[] = [];
  const reports: PdaLineReport[] = [];
  const balanceErrors: string[] = [];
  const activePreamblePackages = new Set<string>();
  let beginDocLine = -1;
  let endDocLine = -1;

  for (let idx = 0; idx < lines.length; idx++) {
    const code = pdaStripComment(lines[idx]);
    const stackBefore = [...stack];
    let lineErr: string | null = null;

    if (beginDocLine === -1 && /\\begin\{document\}/.test(code)) {
      beginDocLine = idx + 1;
    }
    if (endDocLine === -1 && /\\end\{document\}/.test(code)) {
      endDocLine = idx + 1;
    }

    if (beginDocLine === -1) {
      for (const m of code.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g)) {
        for (const pkg of m[1].split(',')) {
          const clean = pkg.trim();
          if (clean) activePreamblePackages.add(clean);
        }
      }
    }

    // Left-to-right lexical scan of control tokens
    let i = 0;
    while (i < code.length) {
      if (code[i] === '\\') {
        // Count consecutive backslashes so `\\[` (linebreak + optional spacing) is NOT parsed as `\[`!
        let bs = 0;
        while (i + bs < code.length && code[i + bs] === '\\') bs++;
        const afterBs = i + bs;

        if (bs % 2 === 0) {
          // Even backslashes = line break `\\` (or `\\\\`), NOT escaping the next character!
          i = afterBs;
          continue;
        }

        // Odd backslashes: the final `\` introduces a control sequence starting at `afterBs - 1`
        const cmdStart = afterBs - 1;
        const nextChar = code[afterBs];
        if (nextChar === '[') {
          stack.push('\\[');
          i = afterBs + 1;
          continue;
        }
        if (nextChar === ']') {
          if (stack[stack.length - 1] === '\\[') {
            stack.pop();
          } else {
            lineErr = `Line ${idx + 1}: unmatched \\] (stack=${JSON.stringify(stack)})`;
          }
          i = afterBs + 1;
          continue;
        }

        const rest = code.slice(cmdStart);
        const envMatch = rest.match(/^\\(begin|end)\{([^}]+)\}/);
        if (envMatch) {
          const kind = envMatch[1];
          const envName = envMatch[2];
          if (envName !== 'document') {
            if (kind === 'begin') {
              stack.push(envName);
            } else {
              if (stack[stack.length - 1] === envName) {
                stack.pop();
              } else {
                lineErr = `Line ${idx + 1}: unmatched \\end{${envName}} (stack=${JSON.stringify(stack)})`;
              }
            }
          }
          i = cmdStart + envMatch[0].length;
          continue;
        }

        i = afterBs + 1;
        continue;
      }

      if (code[i] === '$' && code[i + 1] === '$') {
        if (stack[stack.length - 1] === '$$') stack.pop();
        else stack.push('$$');
        i += 2;
        continue;
      }

      i++;
    }

    if (lineErr) balanceErrors.push(lineErr);
    reports.push({ stackBefore, stackAfter: [...stack], balanceError: lineErr });
  }

  return {
    lines,
    reports,
    finalStack: stack,
    balanceErrors,
    activePreamblePackages,
    beginDocLine,
    endDocLine,
  };
}

export function verifyTexInserterPda(): FormalSuiteSummary {
  const failures: FormalCheckFailure[] = [];
  let totalChecks = 0;

  interface DocCase {
    name: string;
    content: string;
    targetLines: number[];
    /** Optional max expected insertedLine (relative to original body) to catch false pushes to \end{document} */
    mustNotJumpToEndForLine?: number;
    expectedPackages: string[];
  }

  const cases: DocCase[] = [
    {
      name: 'Standard doc with equation and paragraph',
      content: [
        '\\documentclass{article}',
        '\\begin{document}',
        'First paragraph text.',
        '\\begin{equation}',
        '  E = mc^2',
        '\\end{equation}',
        'Second paragraph.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Line break with optional spacing \\\\[6pt] (NOT display math \\[ !)',
      content: [
        '\\documentclass{article}',
        '\\usepackage{graphicx}',
        '\\usepackage{float}',
        '\\begin{document}',
        'Line one\\\\[6pt]',
        'Line two in first paragraph.',
        '',
        'Second paragraph far below.',
        'Third paragraph far below.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [5, 6],
      mustNotJumpToEndForLine: 6,
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Line break followed by comment \\\\% \\begin{equation}',
      content: [
        '\\documentclass{article}',
        '\\usepackage{graphicx}',
        '\\usepackage{float}',
        '\\begin{document}',
        'Some line\\\\% \\begin{equation}',
        'Still normal text.',
        '',
        'Later paragraph.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [5, 6],
      mustNotJumpToEndForLine: 6,
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Commented-out \\usepackage{graphicx} in preamble',
      content: [
        '\\documentclass{article}',
        '% \\usepackage{graphicx}',
        '% \\usepackage{float}',
        '\\begin{document}',
        'Hello world.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [5],
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Same-line display math close then open: \\] text \\[',
      content: [
        '\\documentclass{article}',
        '\\usepackage{graphicx}',
        '\\usepackage{float}',
        '\\begin{document}',
        '\\[',
        '  a = 1',
        '\\] middle text \\[',
        '  b = 2',
        '\\]',
        'After math.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [5, 6, 7, 8, 9, 10],
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Nested protected environments (table -> tabular) + $$ display math',
      content: [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\begin{table}[h]',
        '  \\begin{tabular}{cc}',
        '    a & b\\\\[4pt]',
        '    c & d',
        '  \\end{tabular}',
        '\\end{table}',
        '$$',
        '  x^2 + y^2 = 1',
        '$$',
        'Closing text.',
        '\\end{document}',
      ].join('\n'),
      targetLines: [3, 4, 5, 6, 7, 9, 10, 11, 12],
      expectedPackages: ['graphicx', 'float'],
    },
    {
      name: 'Empty document body (\\begin{document} immediately followed by \\end{document})',
      content: ['\\documentclass{article}', '\\begin{document}', '\\end{document}'].join('\n'),
      targetLines: [1, 2, 3],
      expectedPackages: ['graphicx', 'float'],
    },
  ];

  for (const c of cases) {
    for (const targetLine of c.targetLines) {
      // Check both smartInsertImageInTex and smartInsertBlockInTex
      for (const op of ['image', 'block'] as const) {
        totalChecks++;
        const res =
          op === 'image'
            ? smartInsertImageInTex({
                content: c.content,
                targetLine,
                imageRelPath: 'images/test.png',
                placement: 'here',
              })
            : smartInsertBlockInTex({
                content: c.content,
                targetLine,
                snippet: '\\begin{figure}[H]\n\\begin{tikzpicture}\n\\draw (0,0)--(1,1);\n\\end{tikzpicture}\n\\end{figure}',
                requiredPackages: ['tikz', 'float'],
              });

        const pda = runLatexPda(res.updatedContent);

        // Invariant L1: PDA balanced stack
        if (pda.balanceErrors.length > 0 || pda.finalStack.length > 0) {
          failures.push({
            suite: 'LaTeX PDA',
            caseName: `${c.name} [${op}, line=${targetLine}]`,
            details: `PDA stack unbalanced! finalStack=${JSON.stringify(pda.finalStack)} errors=${pda.balanceErrors.join('; ')}`,
          });
          continue;
        }

        // Invariant L2: Inserted block NEVER starts inside a protected environment or display math
        const startReport = pda.reports[res.insertedLine - 1];
        const insideProtected = startReport?.stackBefore.some(
          (e) => PROTECTED_ENVS.has(e) || e === '\\[' || e === '$$'
        );
        if (insideProtected) {
          failures.push({
            suite: 'LaTeX PDA',
            caseName: `${c.name} [${op}, line=${targetLine}]`,
            details: `Inserted block at line ${res.insertedLine} INSIDE protected stack ${JSON.stringify(startReport.stackBefore)}`,
          });
          continue;
        }

        // Invariant L3: Inserted strictly between \begin{document} and \end{document}
        if (
          pda.beginDocLine !== -1 &&
          pda.endDocLine !== -1 &&
          (res.insertedLine <= pda.beginDocLine || res.insertedEndLine >= pda.endDocLine)
        ) {
          failures.push({
            suite: 'LaTeX PDA',
            caseName: `${c.name} [${op}, line=${targetLine}]`,
            details: `Inserted lines ${res.insertedLine}..${res.insertedEndLine} outside document body (${pda.beginDocLine}..${pda.endDocLine})`,
          });
          continue;
        }

        // Invariant L3b: Not falsely pushed to \end{document} by \\[6pt] or \\%
        if (
          c.mustNotJumpToEndForLine === targetLine &&
          pda.endDocLine !== -1 &&
          res.insertedEndLine >= pda.endDocLine - 2
        ) {
          failures.push({
            suite: 'LaTeX PDA',
            caseName: `${c.name} [${op}, line=${targetLine}]`,
            details: `False-positive protected-env leak pushed insertion all the way to line ${res.insertedLine}..${res.insertedEndLine} (endDoc=${pda.endDocLine})`,
          });
          continue;
        }

        // Invariant L4: Required packages are actively loaded (uncommented!) in preamble
        const reqPkgs = op === 'image' ? c.expectedPackages : ['tikz', 'float'];
        const missingActive = reqPkgs.filter((p) => !pda.activePreamblePackages.has(p));
        if (missingActive.length > 0) {
          failures.push({
            suite: 'LaTeX PDA',
            caseName: `${c.name} [${op}, line=${targetLine}]`,
            details: `Required packages not actively loaded in preamble (possibly fooled by commented % \\usepackage): missing ${missingActive.join(', ')}`,
          });
        }
      }
    }
  }

  return {
    suite: 'LaTeX Environment Pushdown Automaton (texInserter.ts)',
    totalChecks,
    passed: totalChecks - failures.length,
    failures,
  };
}

// ============================================================================
// 2. Context-Free Grammar (CFG) & Algebraic Soundness Verifier for Math/ODE
// ============================================================================

export function verifyMathAndOdeGrammar(): FormalSuiteSummary {
  const failures: FormalCheckFailure[] = [];
  let totalChecks = 0;

  // 2A. Valid CFG-derived LaTeX functions that MUST parse and evaluate accurately
  const validFunctions: Array<{ tex: string; x: number; expected: number }> = [
    { tex: 'y = \\sin(x) + \\cos(2x)', x: 0.7, expected: Math.sin(0.7) + Math.cos(1.4) },
    { tex: 'f(x) = \\frac{x^2 - 1}{x^2 + 1}', x: 3, expected: 8 / 10 },
    { tex: 'y = e^{-x^2}', x: 1, expected: Math.exp(-1) },
    { tex: 'y = \\sqrt[3]{x}', x: 8, expected: 2 },
    { tex: 'y = \\sqrt[3]{x}', x: -8, expected: -2 },
    { tex: 'y = \\sin^2(x) + \\cos^2(x)', x: 1.23, expected: 1 },
    { tex: 'y = \\sin^{2}(x)', x: Math.PI / 6, expected: 0.25 },
    { tex: 'y = \\left|x^2 - 4\\right|', x: 1, expected: 3 },
    { tex: 'y = \\ln(x + 1)', x: Math.E - 1, expected: 1 },
    { tex: 'f(t) = 2t^3 - 3t + 1', x: 2, expected: 11 },
  ];

  for (const tc of validFunctions) {
    totalChecks++;
    const parsed = parseLatexSelection(tc.tex);
    if (!parsed || parsed.kind !== 'function') {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `Valid function: ${tc.tex}`,
        details: `Failed to parse as function (got ${parsed ? parsed.kind : 'null'})`,
      });
      continue;
    }
    const compiled = compileMathExpr(parsed.expr);
    if (!compiled.fn) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `Valid function compile: ${tc.tex}`,
        details: `Parsed expr "${parsed.expr}" failed compileMathExpr: ${compiled.error}`,
      });
      continue;
    }
    const val = compiled.fn(tc.x);
    if (!Number.isFinite(val) || Math.abs(val - tc.expected) > 1e-6) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `Valid function eval: ${tc.tex}`,
        details: `At x=${tc.x}: got ${val}, expected ${tc.expected} (expr="${parsed.expr}")`,
      });
    }
  }

  // 2B. Valid ODEs across notations & orders + algebraic residual check
  const validOdes: Array<{
    tex: string;
    expectedOrder: number;
    testX: number;
    testState: number[]; // [y, y', ..., y^(n-1)]
    expectedYn: number;
  }> = [
    {
      tex: "y'' + 2y' + 5y = \\sin(x)",
      expectedOrder: 2,
      testX: 0.5,
      testState: [1.2, -0.4],
      expectedYn: Math.sin(0.5) - 2 * -0.4 - 5 * 1.2,
    },
    {
      tex: '2\\frac{d^2 y}{dx^2} + 4y = 6x',
      expectedOrder: 2,
      testX: 2,
      testState: [1.5, 0],
      expectedYn: (6 * 2 - 4 * 1.5) / 2,
    },
    {
      tex: '\\dddot{y} - y = 0',
      expectedOrder: 3,
      testX: 1,
      testState: [2.5, 0, 0],
      expectedYn: 2.5,
    },
    {
      tex: "y^{(4)} + y'' + y = 0, y(0)=1, y'(0)=0",
      expectedOrder: 4,
      testX: 0,
      testState: [2, 3, 5, 7],
      expectedYn: -5 - 2,
    },
    {
      tex: "y' = y(1-y)",
      expectedOrder: 1,
      testX: 0,
      testState: [0.3],
      expectedYn: 0.3 * 0.7,
    },
  ];

  for (const tc of validOdes) {
    totalChecks++;
    const parsed = parseLatexSelection(tc.tex);
    if (!parsed || parsed.kind !== 'ode' || parsed.order !== tc.expectedOrder) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `Valid ODE: ${tc.tex}`,
        details: `Expected ODE order ${tc.expectedOrder}, got ${JSON.stringify(parsed)}`,
      });
      continue;
    }
    const compiled = compileOdeExpr(parsed.rhsExpr);
    if (!compiled.fn) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `ODE compile: ${tc.tex}`,
        details: `RHS "${parsed.rhsExpr}" failed compileOdeExpr: ${compiled.error}`,
      });
      continue;
    }
    if (compiled.maxReferencedDerivative >= tc.expectedOrder) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `ODE isolation soundness: ${tc.tex}`,
        details: `RHS "${parsed.rhsExpr}" still references derivative order ${compiled.maxReferencedDerivative} >= ${tc.expectedOrder}`,
      });
      continue;
    }
    const val = compiled.fn(tc.testX, tc.testState);
    if (!Number.isFinite(val) || Math.abs(val - tc.expectedYn) > 1e-6) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: `ODE residual: ${tc.tex}`,
        details: `Got y^(${tc.expectedOrder})=${val}, expected ${tc.expectedYn} (rhs="${parsed.rhsExpr}")`,
      });
    }
  }

  // 2C. Degenerate / Invalid / Adversarial inputs that MUST NOT crash or produce invalid ODEs
  const invalidOrDegenerateOdes: Array<{ name: string; tex: string }> = [
    { name: 'Degenerate cancellation y\'\' - y\'\' = x (0/0)', tex: "y'' - y'' = x" },
    { name: 'Degenerate identity y\'\' = y\'\' + y', tex: "y'' = y'' + y" },
    { name: 'Nonlinear highest derivative (y\')^2 = x', tex: "(y')^2 = x" },
    { name: 'Unbalanced braces \\frac{x+1{2}', tex: '\\frac{x+1{2}' },
    { name: 'Deeply nested incomplete \\frac', tex: '\\frac{\\frac{\\frac{x' },
    { name: 'Empty math $$ $$', tex: '$$ $$' },
    { name: 'Non-function equality a = b', tex: 'a = b' },
    { name: 'Bare number 42', tex: '42' },
    { name: 'Double equals y = x = 1', tex: 'y = x = 1' },
    { name: 'Malformed ODE y\'\' + = x', tex: "y'' + = x" },
    { name: 'Null/control chars', tex: 'y = sin(x)\0\n\t' },
    { name: 'Huge 1000-char garbage', tex: '('.repeat(500) + 'x' + ')'.repeat(499) },
  ];

  for (const tc of invalidOrDegenerateOdes) {
    totalChecks++;
    try {
      const parsed = parseLatexSelection(tc.tex);
      if (parsed && parsed.kind === 'ode') {
        // If it somehow returned an ODE for a degenerate cancellation (0 * y'' = x),
        // check whether evaluating produces NaN/Infinity everywhere!
        const compiled = compileOdeExpr(parsed.rhsExpr);
        const testVal = compiled.fn ? compiled.fn(1.3, [0.7, 0.2, 0.1]) : NaN;
        if (!Number.isFinite(testVal)) {
          failures.push({
            suite: 'Math/ODE CFG',
            caseName: tc.name,
            details: `Accepted degenerate ODE "${tc.tex}" -> rhs="${parsed.rhsExpr}" which evaluates to ${testVal}!`,
          });
        }
      }
    } catch (err) {
      failures.push({
        suite: 'Math/ODE CFG',
        caseName: tc.name,
        details: `Uncaught exception on adversarial input: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return {
    suite: 'Math & ODE Context-Free Grammar / Algebraic Verifier',
    totalChecks,
    passed: totalChecks - failures.length,
    failures,
  };
}

// ============================================================================
// 3. Path Confinement Formal Security Invariant (safeResolve)
// ============================================================================

export function verifyPathConfinement(): FormalSuiteSummary {
  const failures: FormalCheckFailure[] = [];
  let totalChecks = 0;

  const root = '/tmp/owl-formal-verify-project';

  const maliciousPaths = [
    '../secret.tex',
    '../../etc/passwd',
    'images/../../outside.png',
    '/etc/passwd',
    '/tmp/owl-formal-verify-project-evil/main.tex',
    '../owl-formal-verify-project-evil/main.tex',
    './a/b/../../../escape.tex',
  ];

  for (const p of maliciousPaths) {
    totalChecks++;
    let escaped = false;
    try {
      safeResolve(root, p);
      escaped = true;
    } catch {
      escaped = false;
    }
    if (escaped) {
      failures.push({
        suite: 'Path Confinement',
        caseName: `Escape attempt: ${p}`,
        details: `safeResolve allowed path outside root: ${p}`,
      });
    }
  }

  const legitimatePaths = [
    'main.tex',
    'images/photo.png',
    'chapters/ch1.tex',
    './sections/../main.tex',
    'fonts/MyHandwriting.otf',
  ];

  for (const p of legitimatePaths) {
    totalChecks++;
    try {
      const resolved = safeResolve(root, p);
      if (!resolved.startsWith(root)) {
        failures.push({
          suite: 'Path Confinement',
          caseName: `Legit path: ${p}`,
          details: `Resolved outside root: ${resolved}`,
        });
      }
    } catch (err) {
      failures.push({
        suite: 'Path Confinement',
        caseName: `Legit path: ${p}`,
        details: `Rejected valid path: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return {
    suite: 'Path Confinement Invariant (projectService.ts: safeResolve)',
    totalChecks,
    passed: totalChecks - failures.length,
    failures,
  };
}

// ============================================================================
// 4. Hybrid Auto-Updater Semver Order & Cross-Platform Asset Selection
// ============================================================================

export function verifyUpdateLogic(): FormalSuiteSummary {
  const failures: FormalCheckFailure[] = [];
  let totalChecks = 0;

  const semverCases: Array<[string, string, number]> = [
    ['v1.0.2', '1.0.1', 1],
    ['1.0.10', '1.0.2', 1],
    ['2.0.0', '1.9.99', 1],
    ['1.0.0', '1.0.0-beta.1', 1],
    ['v1.0.0', '1.0.0', 0],
    ['1.0.1', 'v1.0.2', -1],
  ];

  for (const [a, b, expectedSign] of semverCases) {
    totalChecks++;
    const got = Math.sign(compareSemver(a, b));
    if (got !== expectedSign) {
      failures.push({
        suite: 'Auto-Updater',
        caseName: `compareSemver(${a}, ${b})`,
        details: `Expected sign ${expectedSign}, got ${got}`,
      });
    }
  }

  const assets = [
    { name: 'Overleaf-Without-Limits-1.0.2-mac-arm64.dmg', browser_download_url: 'https://x/mac-arm64.dmg', size: 100 },
    { name: 'Overleaf-Without-Limits-1.0.2-mac-x64.dmg', browser_download_url: 'https://x/mac-x64.dmg', size: 100 },
    { name: 'Overleaf-Without-Limits-Setup-1.0.2-win-x64.exe', browser_download_url: 'https://x/win-setup.exe', size: 100 },
    { name: 'Overleaf-Without-Limits-Portable-1.0.2-win-x64.exe', browser_download_url: 'https://x/win-portable.exe', size: 100 },
    { name: 'Overleaf-Without-Limits-1.0.2-linux-x64.AppImage', browser_download_url: 'https://x/linux.AppImage', size: 100 },
    { name: 'Overleaf-Without-Limits-1.0.2-linux-x64.deb', browser_download_url: 'https://x/linux.deb', size: 100 },
  ];

  const assetCases: Array<{
    label: string;
    os: 'macos' | 'windows' | 'linux';
    arch: string;
    appImage: boolean;
    expectedName: string;
    expectedMode: string;
  }> = [
    {
      label: 'macOS arm64 packaged',
      os: 'macos',
      arch: 'arm64',
      appImage: false,
      expectedName: 'Overleaf-Without-Limits-1.0.2-mac-arm64.dmg',
      expectedMode: 'dmg-download',
    },
    {
      label: 'macOS x64 packaged',
      os: 'macos',
      arch: 'x64',
      appImage: false,
      expectedName: 'Overleaf-Without-Limits-1.0.2-mac-x64.dmg',
      expectedMode: 'dmg-download',
    },
    {
      label: 'Windows x64 NSIS auto-installer',
      os: 'windows',
      arch: 'x64',
      appImage: false,
      expectedName: 'Overleaf-Without-Limits-Setup-1.0.2-win-x64.exe',
      expectedMode: 'auto-installer',
    },
    {
      label: 'Linux AppImage auto-installer',
      os: 'linux',
      arch: 'x64',
      appImage: true,
      expectedName: 'Overleaf-Without-Limits-1.0.2-linux-x64.AppImage',
      expectedMode: 'auto-installer',
    },
    {
      label: 'Linux deb download',
      os: 'linux',
      arch: 'x64',
      appImage: false,
      expectedName: 'Overleaf-Without-Limits-1.0.2-linux-x64.deb',
      expectedMode: 'dmg-download',
    },
  ];

  for (const tc of assetCases) {
    totalChecks++;
    const picked = selectReleaseAssetForPlatform(assets, tc.os, tc.arch, tc.appImage);
    const mode = getUpdateInstallMode(false, picked?.name, tc.os, tc.appImage);
    if (picked?.name !== tc.expectedName || mode !== tc.expectedMode) {
      failures.push({
        suite: 'Auto-Updater',
        caseName: tc.label,
        details: `Expected (${tc.expectedName}, ${tc.expectedMode}), got (${picked?.name}, ${mode})`,
      });
    }
  }

  // Git source checkout always selects git-source auto-update
  totalChecks++;
  if (getUpdateInstallMode(true, assets[0].name, 'macos', false) !== 'git-source') {
    failures.push({
      suite: 'Auto-Updater',
      caseName: 'Git source install mode',
      details: 'Expected git-source for non-packaged git checkout',
    });
  }

  return {
    suite: 'Hybrid Auto-Updater Semver & Asset Selection (updateService.ts / platform)',
    totalChecks,
    passed: totalChecks - failures.length,
    failures,
  };
}
