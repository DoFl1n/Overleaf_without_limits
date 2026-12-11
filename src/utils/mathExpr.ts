/**
 * Shared safe recursive-descent math expression tokenizer and compiler.
 * Used by both TikZ Graph Studio (`compileMathExpr`) and ODE Visualizer (`compileOdeExpr`)
 * so operator precedence, implicit multiplication, and built-in math functions stay consistent.
 */

export type MathToken =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

export const MATH_FUNCS: Record<string, (v: number) => number> = {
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
 * Tokenizes an algebraic formula and inserts implicit multiplication (`2x` -> `2*x`, `)(` -> `)*(`).
 */
export function tokenizeMathExpr(input: string): MathToken[] {
  const tokens: MathToken[] = [];
  const s = input.trim();
  let i = 0;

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

  const out: MathToken[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const prev = out[out.length - 1];
    const curr = tokens[k];
    if (prev) {
      const prevIsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'id' && !(prev.value in MATH_FUNCS));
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
 * Compiles tokenized math expression into a typed evaluator with standard precedence:
 *   Expr (+/-) -> Term (*, /) -> Unary (+/-) -> Power (right-assoc ^, so -x^2 = -(x^2) and 2^-3 works) -> Primary
 */
export function compileParameterizedMathExpr<Args extends unknown[]>(
  input: string,
  resolveIdentifier: (name: string) => ((...args: Args) => number) | null,
  emptyErrorMsg = 'Введите формулу'
): {
  fn: ((...args: Args) => number) | null;
  error: string | null;
} {
  try {
    const tokens = tokenizeMathExpr(input);
    if (tokens.length === 0) {
      return { fn: null, error: emptyErrorMsg };
    }

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpr = (): ((...args: Args) => number) => {
      let left = parseTerm();
      while (peek()?.type === 'op' && /^[+-]$/.test((peek() as { value: string }).value)) {
        const op = (consume() as { value: string }).value;
        const right = parseTerm();
        const prev = left;
        left =
          op === '+'
            ? (...args) => prev(...args) + right(...args)
            : (...args) => prev(...args) - right(...args);
      }
      return left;
    };

    const parseTerm = (): ((...args: Args) => number) => {
      let left = parseUnary();
      while (peek()?.type === 'op' && /^[*/]$/.test((peek() as { value: string }).value)) {
        const op = (consume() as { value: string }).value;
        const right = parseUnary();
        const prev = left;
        left =
          op === '*'
            ? (...args) => prev(...args) * right(...args)
            : (...args) => prev(...args) / right(...args);
      }
      return left;
    };

    const parseUnary = (): ((...args: Args) => number) => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const operand = parseUnary();
        return tok.value === '-' ? (...args) => -operand(...args) : operand;
      }
      return parsePower();
    };

    const parsePower = (): ((...args: Args) => number) => {
      const base = parsePrimary();
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
        consume();
        const exp = parseUnary();
        return (...args) => Math.pow(base(...args), exp(...args));
      }
      return base;
    };

    const parsePrimary = (): ((...args: Args) => number) => {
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

        const fn = MATH_FUNCS[name];
        if (fn) {
          if (peek()?.type === 'lparen') {
            consume();
            const arg = parseExpr();
            if (peek()?.type !== 'rparen') throw new Error(`Ожидалась ) после ${name}(`);
            consume();
            return (...args) => fn(arg(...args));
          }
          // Allow sin x without parentheses
          const arg = parseUnary();
          return (...args) => fn(arg(...args));
        }

        const customResolved = resolveIdentifier(name);
        if (customResolved) return customResolved;

        throw new Error(`Неизвестный символ или переменная: «${name}»`);
      }

      throw new Error('Синтаксическая ошибка в формуле');
    };

    const fn = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Лишние символы в конце выражения');
    }
    return { fn, error: null };
  } catch (err: unknown) {
    return {
      fn: null,
      error: err instanceof Error ? err.message : 'Ошибка разбора формулы',
    };
  }
}
