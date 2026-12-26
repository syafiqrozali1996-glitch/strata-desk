import type { Candle } from '../types/trading';

/**
 * Safe, zero-eval expression parser & series evaluator for custom indicators and backtester rules.
 * Supports:
 * - Series variables: open, high, low, close, volume, buyRatio, hl2, hlc3, ohlc4, barIndex, val
 * - Functions: sma(x,n), ema(x,n), hma(x,n), rsi(x,n), atr(n), stdev(x,n), highest(x,n),
 *              lowest(x,n), zscore(x,n), roc(x,n), lag(x,n), abs(x), sqrt(x), log(x), min(a,b), max(a,b)
 * - Operators: + - * / ^ ( ) > < >= <= == !=
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

type AstNode =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '-' | '+'; arg: AstNode }
  | { kind: 'bin'; op: string; left: AstNode; right: AstNode }
  | { kind: 'call'; name: string; args: AstNode[] };

const ALLOWED_VARS = new Set([
  'open',
  'high',
  'low',
  'close',
  'volume',
  'buyratio',
  'hl2',
  'hlc3',
  'ohlc4',
  'barindex',
  'val',
]);

const ALLOWED_FUNCS = new Set([
  'sma',
  'ema',
  'hma',
  'rsi',
  'atr',
  'stdev',
  'highest',
  'lowest',
  'zscore',
  'roc',
  'lag',
  'abs',
  'sqrt',
  'log',
  'min',
  'max',
]);

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${numStr}"`);
      tokens.push({ type: 'number', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ type: 'ident', value: id });
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '==' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^><'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }
  return tokens;
}

function parseExpression(expr: string): AstNode {
  if (!expr.trim()) throw new Error('Expression is empty.');
  if (expr.length > 320) throw new Error('Expression exceeds 320 characters.');
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseComparison = (): AstNode => {
    let left = parseAddSub();
    while (peek()?.type === 'op' && ['>', '<', '>=', '<=', '==', '!='].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parseAddSub();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  };

  const parseAddSub = (): AstNode => {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && ['+', '-'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  };

  const parseMulDiv = (): AstNode => {
    let left = parsePower();
    while (peek()?.type === 'op' && ['*', '/'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parsePower();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  };

  const parsePower = (): AstNode => {
    let left = parseUnary();
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      const right = parsePower();
      left = { kind: 'bin', op: '^', left, right };
    }
    return left;
  };

  const parseUnary = (): AstNode => {
    if (peek()?.type === 'op' && ((peek() as { value: string }).value === '-' || (peek() as { value: string }).value === '+')) {
      const op = (consume() as { value: '+' | '-' }).value;
      return { kind: 'unary', op, arg: parseUnary() };
    }
    return parsePrimary();
  };

  const parsePrimary = (): AstNode => {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression.');
    if (t.type === 'number') {
      consume();
      return { kind: 'num', value: t.value };
    }
    if (t.type === 'paren' && t.value === '(') {
      consume();
      const node = parseComparison();
      const close = consume();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing closing parenthesis ")".');
      }
      return node;
    }
    if (t.type === 'ident') {
      consume();
      const lower = t.value.toLowerCase();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        if (!ALLOWED_FUNCS.has(lower)) {
          throw new Error(`Unknown function "${t.value}".`);
        }
        consume();
        const args: AstNode[] = [];
        if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
          while (true) {
            args.push(parseComparison());
            if (peek()?.type === 'comma') {
              consume();
            } else {
              break;
            }
          }
        }
        const close = consume();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error(`Missing ")" in call to ${t.value}.`);
        }
        return { kind: 'call', name: lower, args };
      }
      if (!ALLOWED_VARS.has(lower)) {
        throw new Error(`Unknown identifier "${t.value}".`);
      }
      return { kind: 'var', name: lower };
    }
    throw new Error('Invalid syntax in expression.');
  };

  const root = parseComparison();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens.');
  }
  return root;
}

function clampPeriod(n: number, fallback = 14): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(200, Math.round(n)));
}

function seriesSma(src: number[], n: number): number[] {
  const len = clampPeriod(n, 14);
  const out = new Array<number>(src.length).fill(NaN);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (Number.isFinite(v)) {
      sum += v;
      count++;
    }
    if (i >= len) {
      const drop = src[i - len];
      if (Number.isFinite(drop)) {
        sum -= drop;
        count--;
      }
    }
    if (i >= len - 1 && count > 0) {
      out[i] = sum / count;
    } else if (count > 0) {
      out[i] = sum / count;
    }
  }
  return out;
}

function seriesWma(src: number[], n: number): number[] {
  const len = clampPeriod(n, 14);
  const out = new Array<number>(src.length).fill(0);
  const denom = (len * (len + 1)) / 2;
  for (let i = 0; i < src.length; i++) {
    if (i < len - 1) {
      out[i] = src[i];
      continue;
    }
    let acc = 0;
    for (let k = 0; k < len; k++) {
      acc += (src[i - len + 1 + k] || 0) * (k + 1);
    }
    out[i] = acc / denom;
  }
  return out;
}

function seriesEma(src: number[], n: number): number[] {
  const len = clampPeriod(n, 14);
  const k = 2 / (len + 1);
  const out = new Array<number>(src.length).fill(0);
  let prev = Number.isFinite(src[0]) ? src[0] : 0;
  for (let i = 0; i < src.length; i++) {
    const v = Number.isFinite(src[i]) ? src[i] : prev;
    prev = i === 0 ? v : v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function seriesHma(src: number[], n: number): number[] {
  const len = clampPeriod(n, 16);
  const half = Math.max(1, Math.floor(len / 2));
  const sqrtLen = Math.max(1, Math.round(Math.sqrt(len)));
  const w1 = seriesWma(src, half);
  const w2 = seriesWma(src, len);
  const diff = w1.map((v, i) => 2 * v - w2[i]);
  return seriesWma(diff, sqrtLen);
}

function seriesRsi(src: number[], n: number): number[] {
  const len = clampPeriod(n, 14);
  const out = new Array<number>(src.length).fill(50);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < src.length; i++) {
    const diff = src[i] - src[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= len) {
      avgGain = (avgGain * (i - 1) + gain) / i;
      avgLoss = (avgLoss * (i - 1) + loss) / i;
    } else {
      avgGain = (avgGain * (len - 1) + gain) / len;
      avgLoss = (avgLoss * (len - 1) + loss) / len;
    }
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    out[i] = 100 - 100 / (1 + rs);
  }
  return out;
}

function seriesAtr(candles: Candle[], n: number): number[] {
  const len = clampPeriod(n, 14);
  const out = new Array<number>(candles.length).fill(0);
  let atr = candles.length > 0 ? candles[0].high - candles[0].low : 0;
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      out[0] = atr;
      continue;
    }
    const bar = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(bar.high - bar.low, Math.abs(bar.high - prev.close), Math.abs(bar.low - prev.close));
    atr = i < len ? (atr * (i - 1) + tr) / i : (atr * (len - 1) + tr) / len;
    out[i] = atr;
  }
  return out;
}

function seriesStdev(src: number[], n: number): number[] {
  const len = clampPeriod(n, 20);
  const out = new Array<number>(src.length).fill(0);
  for (let i = 0; i < src.length; i++) {
    const start = Math.max(0, i - len + 1);
    const slice = src.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
    const variance = slice.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, slice.length);
    out[i] = Math.sqrt(variance);
  }
  return out;
}

function seriesExtreme(src: number[], n: number, mode: 'max' | 'min'): number[] {
  const len = clampPeriod(n, 20);
  const out = new Array<number>(src.length).fill(0);
  for (let i = 0; i < src.length; i++) {
    const start = Math.max(0, i - len + 1);
    let best = src[start];
    for (let j = start + 1; j <= i; j++) {
      best = mode === 'max' ? Math.max(best, src[j]) : Math.min(best, src[j]);
    }
    out[i] = best;
  }
  return out;
}

function evalNode(node: AstNode, candles: Candle[], valSeries?: number[]): number[] {
  const len = candles.length;
  if (node.kind === 'num') return new Array<number>(len).fill(node.value);
  if (node.kind === 'var') {
    switch (node.name) {
      case 'open':
        return candles.map((c) => c.open);
      case 'high':
        return candles.map((c) => c.high);
      case 'low':
        return candles.map((c) => c.low);
      case 'close':
        return candles.map((c) => c.close);
      case 'volume':
        return candles.map((c) => c.volume);
      case 'buyratio':
        return candles.map((c) => c.buyRatio);
      case 'hl2':
        return candles.map((c) => (c.high + c.low) / 2);
      case 'hlc3':
        return candles.map((c) => (c.high + c.low + c.close) / 3);
      case 'ohlc4':
        return candles.map((c) => (c.open + c.high + c.low + c.close) / 4);
      case 'barindex':
        return candles.map((_, i) => i);
      case 'val':
        return valSeries ? valSeries.slice() : new Array<number>(len).fill(0);
      default:
        return new Array<number>(len).fill(0);
    }
  }
  if (node.kind === 'unary') {
    const arg = evalNode(node.arg, candles, valSeries);
    return node.op === '-' ? arg.map((v) => -v) : arg;
  }
  if (node.kind === 'bin') {
    const l = evalNode(node.left, candles, valSeries);
    const r = evalNode(node.right, candles, valSeries);
    return l.map((lv, i) => {
      const rv = r[i];
      switch (node.op) {
        case '+':
          return lv + rv;
        case '-':
          return lv - rv;
        case '*':
          return lv * rv;
        case '/':
          return Math.abs(rv) < 1e-12 ? 0 : lv / rv;
        case '^':
          return Math.pow(lv, rv);
        case '>':
          return lv > rv ? 1 : 0;
        case '<':
          return lv < rv ? 1 : 0;
        case '>=':
          return lv >= rv ? 1 : 0;
        case '<=':
          return lv <= rv ? 1 : 0;
        case '==':
          return Math.abs(lv - rv) < 1e-9 ? 1 : 0;
        case '!=':
          return Math.abs(lv - rv) >= 1e-9 ? 1 : 0;
        default:
          return 0;
      }
    });
  }

  // Function calls
  const args = node.args.map((a) => evalNode(a, candles, valSeries));
  const lastNum = (idx: number, fallback: number) => {
    const arr = args[idx];
    return arr && arr.length > 0 ? arr[arr.length - 1] : fallback;
  };
  switch (node.name) {
    case 'sma':
      return seriesSma(args[0] ?? [], lastNum(1, 14));
    case 'ema':
      return seriesEma(args[0] ?? [], lastNum(1, 14));
    case 'hma':
      return seriesHma(args[0] ?? [], lastNum(1, 16));
    case 'rsi':
      return seriesRsi(args[0] ?? [], lastNum(1, 14));
    case 'atr':
      return seriesAtr(candles, lastNum(0, 14));
    case 'stdev':
      return seriesStdev(args[0] ?? [], lastNum(1, 20));
    case 'highest':
      return seriesExtreme(args[0] ?? [], lastNum(1, 20), 'max');
    case 'lowest':
      return seriesExtreme(args[0] ?? [], lastNum(1, 20), 'min');
    case 'zscore': {
      const src = args[0] ?? [];
      const p = clampPeriod(lastNum(1, 20), 20);
      const mean = seriesSma(src, p);
      const sd = seriesStdev(src, p);
      return src.map((v, i) => (sd[i] > 1e-9 ? (v - mean[i]) / sd[i] : 0));
    }
    case 'roc': {
      const src = args[0] ?? [];
      const p = clampPeriod(lastNum(1, 10), 10);
      return src.map((v, i) => (i >= p && Math.abs(src[i - p]) > 1e-9 ? ((v - src[i - p]) / src[i - p]) * 100 : 0));
    }
    case 'lag': {
      const src = args[0] ?? [];
      const p = clampPeriod(lastNum(1, 1), 1);
      return src.map((_, i) => (i >= p ? src[i - p] : src[0] ?? 0));
    }
    case 'abs':
      return (args[0] ?? []).map((v) => Math.abs(v));
    case 'sqrt':
      return (args[0] ?? []).map((v) => Math.sqrt(Math.max(0, v)));
    case 'log':
      return (args[0] ?? []).map((v) => Math.log(Math.max(1e-9, v)));
    case 'min': {
      const a = args[0] ?? [];
      const b = args[1] ?? [];
      return a.map((v, i) => Math.min(v, b[i] ?? v));
    }
    case 'max': {
      const a = args[0] ?? [];
      const b = args[1] ?? [];
      return a.map((v, i) => Math.max(v, b[i] ?? v));
    }
    default:
      return new Array<number>(len).fill(0);
  }
}

export function validateFormula(expr: string): { ok: boolean; error?: string } {
  try {
    parseExpression(expr);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid formula.' };
  }
}

export function evaluateFormulaSeries(
  expression: string,
  candles: Candle[],
  valSeries?: number[]
): { ok: boolean; values: number[]; error?: string } {
  if (candles.length === 0) return { ok: true, values: [] };
  try {
    const ast = parseExpression(expression);
    const raw = evalNode(ast, candles, valSeries);
    const clean = raw.map((v) => (Number.isFinite(v) ? v : 0));
    return { ok: true, values: clean };
  } catch (err) {
    return {
      ok: false,
      values: new Array<number>(candles.length).fill(0),
      error: err instanceof Error ? err.message : 'Evaluation failed.',
    };
  }
}

export const CUSTOM_INDICATOR_TEMPLATES: Array<{
  name: string;
  shortCode: string;
  placement: 'overlay' | 'subpane';
  expression: string;
  color: string;
  entryRule: string;
  exitRule: string;
  description: string;
}> = [
  {
    name: 'Hull Fast Trend (16)',
    shortCode: 'HMA16',
    placement: 'overlay',
    expression: 'hma(close, 16)',
    color: '#A78BFA',
    entryRule: 'close > val',
    exitRule: 'close < val',
    description: 'Low-lag Hull Moving Average tuned for intraday trend pulls.',
  },
  {
    name: 'Rolling Z-Score (20)',
    shortCode: 'Z20',
    placement: 'subpane',
    expression: 'zscore(close, 20)',
    color: '#38BDF8',
    entryRule: 'val < -1.5',
    exitRule: 'val > 0.5',
    description: 'Standard deviations from 20-bar mean for mean-reversion timing.',
  },
  {
    name: 'ATR-Normalized Momentum',
    shortCode: 'ATRMOM',
    placement: 'subpane',
    expression: '(ema(close, 9) - ema(close, 21)) / atr(14)',
    color: '#34D399',
    entryRule: 'val > 0.35',
    exitRule: 'val < -0.1',
    description: 'EMA trend separation divided by ATR to normalize volatility across symbols.',
  },
  {
    name: 'Orderflow Bias Oscillator',
    shortCode: 'OFB',
    placement: 'subpane',
    expression: 'ema((buyRatio - 0.5) * 200, 8)',
    color: '#F59E0B',
    entryRule: 'val > 12',
    exitRule: 'val < -8',
    description: 'Smoothed delta buy/sell imbalance oscillator scaled -100 to +100.',
  },
];
