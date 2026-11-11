/**
 * The sums a `{…}` of the editor may hold: `{room.coins * 2}`, `{player.pos.x + 1.5}`, `{Random(0, 10)}`.
 * Numbers (a point for a decimal), names of variables and positions (`room.coins`, `player.pos.x`,
 * `time.hours`), `+ - * / % ^`, brackets, and a few functions: Random(a, b), Round, Floor, Ceil, Abs,
 * Sqrt, Min, Max. Pure: where a name's value comes from is the caller's (`ExprEnv`).
 */

export type Ast =
  | { t: 'num'; v: number }
  | { t: 'id'; name: string }
  | { t: 'neg'; a: Ast }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '%' | '^'; a: Ast; b: Ast }
  | { t: 'fn'; name: FnName; args: Ast[] };

const FUNCTIONS = {
  random: [1, 2],
  round: [1, 1],
  floor: [1, 1],
  ceil: [1, 1],
  abs: [1, 1],
  sqrt: [1, 1],
  min: [1, 8],
  max: [1, 8],
} as const;
export type FnName = keyof typeof FUNCTIONS;

/** What a name is worth and where the dice come from. */
export interface ExprEnv {
  /** The number a name stands for; undefined: nothing known by that name (the sum has no answer). */
  ident(name: string): number | undefined;
  random(): number;
}

const NUMBER = /^(?:\d+(?:\.\d+)?|\.\d+)/;
const IDENT = /^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}\p{N}_]+)*/u;

/** The text as the parser reads it: typographic signs as their ASCII twins. */
const clean = (src: string) => src.replace(/[−–—]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/');

/** The syntax tree of a sum, or null when it isn't one (a stray sign, an unknown function, a wrong number of arguments). */
export function parseExpr(source: string): Ast | null {
  const src = clean(source);
  let i = 0;
  const skip = () => {
    while (src[i] === ' ' || src[i] === '\t') i++;
  };
  const peek = () => (skip(), src[i]);
  const fail = (): never => {
    throw new Error('syntax');
  };

  const sum = (): Ast => {
    let a = product();
    for (let c = peek(); c === '+' || c === '-'; c = peek()) {
      i++;
      a = { t: 'bin', op: c, a, b: product() };
    }
    return a;
  };
  const product = (): Ast => {
    let a = unary();
    for (let c = peek(); c === '*' || c === '/' || c === '%'; c = peek()) {
      i++;
      a = { t: 'bin', op: c, a, b: unary() };
    }
    return a;
  };
  const unary = (): Ast => {
    const c = peek();
    if (c === '-') return i++, { t: 'neg', a: unary() };
    if (c === '+') return i++, unary();
    return power();
  };
  const power = (): Ast => {
    const a = atom();
    if (peek() !== '^') return a;
    i++;
    return { t: 'bin', op: '^', a, b: unary() };
  };
  const atom = (): Ast => {
    const c = peek();
    if (c === '(') {
      i++;
      const a = sum();
      if (peek() !== ')') fail();
      i++;
      return a;
    }
    const rest = src.slice(i);
    const num = NUMBER.exec(rest);
    if (num) {
      i += num[0].length;
      return { t: 'num', v: Number(num[0]) };
    }
    const id = IDENT.exec(rest);
    if (!id) return fail();
    i += id[0].length;
    if (peek() !== '(') return { t: 'id', name: id[0] };
    // A name with a bracket after it is a function.
    const name = id[0].toLowerCase();
    if (!Object.hasOwn(FUNCTIONS, name)) return fail();
    i++;
    const args: Ast[] = [];
    if (peek() !== ')') {
      args.push(sum());
      while (peek() === ',') {
        i++;
        args.push(sum());
      }
    }
    if (peek() !== ')') fail();
    i++;
    const [least, most] = FUNCTIONS[name as FnName];
    if (args.length < least || args.length > most) fail();
    return { t: 'fn', name: name as FnName, args };
  };

  try {
    const ast = sum();
    skip();
    return i === src.length ? ast : null;
  } catch {
    return null;
  }
}

/** The names a sum reads, each once, in the order they stand. */
export function exprNames(ast: Ast): string[] {
  const out = new Set<string>();
  const walk = (a: Ast): void => {
    if (a.t === 'id') out.add(a.name);
    else if (a.t === 'neg') walk(a.a);
    else if (a.t === 'bin') {
      walk(a.a);
      walk(a.b);
    }
    else if (a.t === 'fn') a.args.forEach(walk);
  };
  walk(ast);
  return [...out];
}

/** Whether it is a sum worth the name: more than a lone number or name, which a `{…}` reads in its own way. */
export const isCompound = (ast: Ast): boolean => ast.t !== 'num' && ast.t !== 'id';

/** Random(a, b): a whole number from a to b, both ends in, when both are whole; else any number between. */
function dice(a: number, b: number, random: () => number): number {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return Number.isInteger(lo) && Number.isInteger(hi) ? lo + Math.floor(random() * (hi - lo + 1)) : lo + random() * (hi - lo);
}

/** The value of a sum, or null: a name nobody knows, a division by zero, a number past reason. */
export function evalAst(ast: Ast, env: ExprEnv): number | null {
  const go = (a: Ast): number => {
    switch (a.t) {
      case 'num':
        return a.v;
      case 'id': {
        const v = env.ident(a.name);
        if (v === undefined || !Number.isFinite(v)) throw new Error('name');
        return v;
      }
      case 'neg':
        return -go(a.a);
      case 'bin': {
        const x = go(a.a);
        const y = go(a.b);
        switch (a.op) {
          case '+':
            return x + y;
          case '-':
            return x - y;
          case '*':
            return x * y;
          case '/':
            return x / y;
          case '%':
            return x % y;
          case '^':
            return x ** y;
        }
        break;
      }
      case 'fn': {
        const v = a.args.map(go);
        switch (a.name) {
          case 'random':
            return v.length === 1 ? dice(0, v[0]!, env.random) : dice(v[0]!, v[1]!, env.random);
          case 'round':
            return Math.round(v[0]!);
          case 'floor':
            return Math.floor(v[0]!);
          case 'ceil':
            return Math.ceil(v[0]!);
          case 'abs':
            return Math.abs(v[0]!);
          case 'sqrt':
            return Math.sqrt(v[0]!);
          case 'min':
            return Math.min(...v);
          case 'max':
            return Math.max(...v);
        }
      }
    }
    throw new Error('ast');
  };
  try {
    const v = go(ast);
    return Number.isFinite(v) && Math.abs(v) <= 1e12 ? v : null;
  } catch {
    return null;
  }
}

/** A number as a text shows it: whole as it is, else up to four decimals without the trailing zeros. */
export function formatNumber(v: number): string {
  if (Number.isInteger(v)) return String(v);
  const s = String(Number(v.toFixed(4)));
  return s === '-0' ? '0' : s;
}
