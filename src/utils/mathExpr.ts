/**
 * Arithmetic typed into a number field: `1.5+2`, `(3-1)*4`, `10/3`, `2^3`, `-x` signs. A comma is a
 * decimal point (a Russian keyboard), `−`, `×`, `÷` work as their ASCII twins, spaces and the unit
 * marks a field shows (`°`, `%`, `px`) are skipped. Null when the text is not such a sum or the
 * answer is not a finite number (division by zero).
 */
export function evalNumber(text: string): number | null {
  // "1 2" is a slip, not 12.
  if (/[\d.]\s+[\d.]/.test(text)) return null;
  const src = text
    .replace(/,/g, '.')
    .replace(/[−–—]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/[÷:]/g, '/')
    .replace(/px|[\s°%]/gi, '');
  if (!src) return null;
  let i = 0;
  const peek = () => src[i];

  const atom = (): number => {
    if (peek() === '(') {
      i++;
      const v = sum();
      if (peek() !== ')') throw new Error(')');
      i++;
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
    if (!m) throw new Error('number');
    i += m[0].length;
    return Number(m[0]);
  };
  const unary = (): number => {
    if (peek() === '-') return i++, -unary();
    if (peek() === '+') return i++, unary();
    return power();
  };
  const power = (): number => {
    const base = atom();
    if (peek() !== '^') return base;
    i++;
    return base ** unary();
  };
  const product = (): number => {
    let v = unary();
    while (peek() === '*' || peek() === '/') v = src[i++] === '*' ? v * unary() : v / unary();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === '+' || peek() === '-') v = src[i++] === '+' ? v + product() : v - product();
    return v;
  };

  try {
    const v = sum();
    return i === src.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
