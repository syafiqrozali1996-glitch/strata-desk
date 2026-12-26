import type { Candle, OrderBookLevel } from '../types/trading';

function smaArray(vals: number[], period: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i];
    if (i >= period) sum -= vals[i - period];
    out.push(sum / Math.min(i + 1, period));
  }
  return out;
}

function emaArray(vals: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = vals[0] ?? 0;
  for (let i = 0; i < vals.length; i++) {
    prev = i === 0 ? vals[i] : vals[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function wmaArray(vals: number[], period: number): number[] {
  const out: number[] = [];
  const denom = (period * (period + 1)) / 2;
  for (let i = 0; i < vals.length; i++) {
    if (i < period - 1) {
      out.push(vals[i]);
      continue;
    }
    let acc = 0;
    for (let j = 0; j < period; j++) {
      acc += vals[i - period + 1 + j] * (j + 1);
    }
    out.push(acc / denom);
  }
  return out;
}

export function computeHullMA(candles: Candle[], period = 16): number[] {
  const closes = candles.map((c) => c.close);
  if (closes.length === 0) return [];
  const half = Math.max(1, Math.floor(period / 2));
  const sq = Math.max(1, Math.round(Math.sqrt(period)));
  const w1 = wmaArray(closes, half);
  const w2 = wmaArray(closes, period);
  return wmaArray(
    w1.map((v, i) => 2 * v - w2[i]),
    sq
  );
}

export function computeAnchoredVwap(candles: Candle[]): {
  fromHigh: (number | null)[];
  fromLow: (number | null)[];
  highIdx: number;
  lowIdx: number;
} {
  if (candles.length === 0) return { fromHigh: [], fromLow: [], highIdx: 0, lowIdx: 0 };
  let highIdx = 0;
  let lowIdx = 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].high > candles[highIdx].high) highIdx = i;
    if (candles[i].low < candles[lowIdx].low) lowIdx = i;
  }

  const calc = (start: number) => {
    const out: (number | null)[] = new Array(candles.length).fill(null);
    let pv = 0;
    let vol = 0;
    for (let i = start; i < candles.length; i++) {
      const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
      const v = Math.max(1, candles[i].volume);
      pv += typical * v;
      vol += v;
      out[i] = pv / vol;
    }
    return out;
  };

  return { fromHigh: calc(highIdx), fromLow: calc(lowIdx), highIdx, lowIdx };
}

export function computeKeltnerAndSqueeze(
  candles: Candle[],
  emaPeriod = 20,
  atrMult = 1.5
): {
  mid: number[];
  upper: number[];
  lower: number[];
  squeezeOn: boolean[];
} {
  const closes = candles.map((c) => c.close);
  const mid = emaArray(closes, emaPeriod);
  const upper = mid.map((m, i) => m + candles[i].atr * atrMult);
  const lower = mid.map((m, i) => m - candles[i].atr * atrMult);

  const sma20 = smaArray(closes, 20);
  const squeezeOn = closes.map((_, i) => {
    const start = Math.max(0, i - 19);
    const slice = closes.slice(start, i + 1);
    const variance = slice.reduce((s, v) => s + (v - sma20[i]) ** 2, 0) / Math.max(1, slice.length);
    const sd = Math.sqrt(variance);
    const bbUp = sma20[i] + sd * 2;
    const bbLo = sma20[i] - sd * 2;
    return bbUp < upper[i] && bbLo > lower[i];
  });

  return { mid, upper, lower, squeezeOn };
}

export function computeLinearRegressionChannel(
  candles: Candle[],
  lookback = 80
): {
  startIndex: number;
  endIndex: number;
  midStart: number;
  midEnd: number;
  upperStart: number;
  upperEnd: number;
  lowerStart: number;
  lowerEnd: number;
  rSquared: number;
  slope: number;
} | null {
  if (candles.length < 15) return null;
  const startIndex = Math.max(0, candles.length - lookback);
  const slice = candles.slice(startIndex);
  const n = slice.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = slice[i].close;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  const meanY = sumY / n;

  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const fit = intercept + slope * i;
    const y = slice[i].close;
    ssTot += (y - meanY) ** 2;
    ssRes += (y - fit) ** 2;
  }
  const rSquared = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;
  const stdErr = Math.sqrt(ssRes / Math.max(1, n - 2));
  const midStart = intercept;
  const midEnd = intercept + slope * (n - 1);

  return {
    startIndex,
    endIndex: candles.length - 1,
    midStart,
    midEnd,
    upperStart: midStart + stdErr * 2,
    upperEnd: midEnd + stdErr * 2,
    lowerStart: midStart - stdErr * 2,
    lowerEnd: midEnd - stdErr * 2,
    rSquared,
    slope,
  };
}

export function computeDonchianChannels(candles: Candle[], period = 20): {
  upper: number[];
  lower: number[];
} {
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const start = Math.max(0, i - period + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = start; j <= i; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
    }
    upper.push(hi);
    lower.push(lo);
  }
  return { upper, lower };
}

export function computePivotLevels(candles: Candle[]): {
  classic: { p: number; r1: number; s1: number; r2: number; s2: number };
  camarilla: { r3: number; r4: number; s3: number; s4: number };
  fib: { r1: number; r2: number; s1: number; s2: number };
} | null {
  if (candles.length < 10) return null;
  const half = Math.max(5, Math.floor(candles.length * 0.5));
  const ref = candles.slice(0, half);
  let high = -Infinity;
  let low = Infinity;
  for (const c of ref) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
  }
  const close = ref[ref.length - 1].close;
  const range = Math.max(1e-9, high - low);
  const p = (high + low + close) / 3;
  return {
    classic: {
      p,
      r1: 2 * p - low,
      s1: 2 * p - high,
      r2: p + range,
      s2: p - range,
    },
    camarilla: {
      r3: close + (range * 1.1) / 4,
      r4: close + (range * 1.1) / 2,
      s3: close - (range * 1.1) / 4,
      s4: close - (range * 1.1) / 2,
    },
    fib: {
      r1: p + range * 0.382,
      r2: p + range * 0.618,
      s1: p - range * 0.382,
      s2: p - range * 0.618,
    },
  };
}

export function computeSupertrend(
  candles: Candle[],
  multiplier = 2.6
): { line: number[]; direction: (1 | -1)[] } {
  if (candles.length === 0) return { line: [], direction: [] };
  const line: number[] = [];
  const direction: (1 | -1)[] = [];
  let upperBand = candles[0].high;
  let lowerBand = candles[0].low;
  let dir: 1 | -1 = 1;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    const basicUp = hl2 + multiplier * c.atr;
    const basicDn = hl2 - multiplier * c.atr;
    if (i > 0) {
      const prevClose = candles[i - 1].close;
      upperBand = basicUp < upperBand || prevClose > upperBand ? basicUp : upperBand;
      lowerBand = basicDn > lowerBand || prevClose < lowerBand ? basicDn : lowerBand;
      if (dir === -1 && c.close > upperBand) dir = 1;
      else if (dir === 1 && c.close < lowerBand) dir = -1;
    } else {
      upperBand = basicUp;
      lowerBand = basicDn;
    }
    direction.push(dir);
    line.push(dir === 1 ? lowerBand : upperBand);
  }
  return { line, direction };
}

export function computeIchimoku(candles: Candle[]): {
  tenkan: number[];
  kijun: number[];
  spanA: number[];
  spanB: number[];
} {
  const midHL = (idx: number, len: number) => {
    const start = Math.max(0, idx - len + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = start; j <= idx; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
    }
    return (hi + lo) / 2;
  };
  const tenkan = candles.map((_, i) => midHL(i, 9));
  const kijun = candles.map((_, i) => midHL(i, 26));
  const spanA = tenkan.map((t, i) => (t + kijun[i]) / 2);
  const spanB = candles.map((_, i) => midHL(i, 52));
  return { tenkan, kijun, spanA, spanB };
}

export function computeMacd(candles: Candle[], fast = 12, slow = 26, signalLen = 9): {
  macd: number[];
  signal: number[];
  hist: number[];
} {
  const closes = candles.map((c) => c.close);
  if (closes.length === 0) return { macd: [], signal: [], hist: [] };
  const ef = emaArray(closes, fast);
  const es = emaArray(closes, slow);
  const macd = ef.map((v, i) => v - es[i]);
  const signal = emaArray(macd, signalLen);
  const hist = macd.map((v, i) => v - signal[i]);
  return { macd, signal, hist };
}

export function computeCvdAndDelta(candles: Candle[]): {
  delta: number[];
  cvd: number[];
} {
  const delta: number[] = [];
  const cvd: number[] = [];
  let running = 0;
  for (const c of candles) {
    const buy = c.volume * c.buyRatio;
    const sell = c.volume * (1 - c.buyRatio);
    const d = buy - sell;
    running += d;
    delta.push(d);
    cvd.push(running);
  }
  return { delta, cvd };
}

export function computeAdxDmi(candles: Candle[], period = 14): {
  adx: number[];
  plusDi: number[];
  minusDi: number[];
} {
  const n = candles.length;
  const plusDi = new Array<number>(n).fill(0);
  const minusDi = new Array<number>(n).fill(0);
  const dx = new Array<number>(n).fill(0);
  let smTr = 0;
  let smPlus = 0;
  let smMinus = 0;

  for (let i = 1; i < n; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const up = cur.high - prev.high;
    const dn = prev.low - cur.low;
    const pdm = up > dn && up > 0 ? up : 0;
    const mdm = dn > up && dn > 0 ? dn : 0;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));

    if (i <= period) {
      smTr += tr;
      smPlus += pdm;
      smMinus += mdm;
    } else {
      smTr = smTr - smTr / period + tr;
      smPlus = smPlus - smPlus / period + pdm;
      smMinus = smMinus - smMinus / period + mdm;
    }
    const pdi = smTr > 0 ? (100 * smPlus) / smTr : 0;
    const mdi = smTr > 0 ? (100 * smMinus) / smTr : 0;
    plusDi[i] = pdi;
    minusDi[i] = mdi;
    dx[i] = pdi + mdi > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
  }

  const adx = emaArray(dx, period);
  return { adx, plusDi, minusDi };
}

export function analyzeOrderBookMetrics(
  bids: OrderBookLevel[],
  asks: OrderBookLevel[],
  fallbackMid: number
): {
  midPrice: number;
  microprice: number;
  imbalanceRatio: number;
  spreadBps: number;
  bidWallPrice: number | null;
  askWallPrice: number | null;
} {
  const bestBid = bids[0];
  const bestAsk = asks[asks.length - 1] ?? asks[0];
  const bidPx = bestBid?.price ?? fallbackMid;
  const askPx = bestAsk?.price ?? fallbackMid;
  const midPrice = bidPx > 0 && askPx > 0 ? (bidPx + askPx) / 2 : fallbackMid;
  const spreadBps = midPrice > 0 ? Math.max(0.1, ((askPx - bidPx) / midPrice) * 10000) : 0;

  const bidVol = bids.reduce((s, l) => s + l.size, 0);
  const askVol = asks.reduce((s, l) => s + l.size, 0);
  const imbalanceRatio = askVol > 0 ? Number((bidVol / askVol).toFixed(2)) : 1;

  const bestBidSz = Math.max(1e-6, bestBid?.size ?? 1);
  const bestAskSz = Math.max(1e-6, bestAsk?.size ?? 1);
  const microprice = (bidPx * bestAskSz + askPx * bestBidSz) / (bestBidSz + bestAskSz);

  const bidSizes = bids.map((l) => l.size).sort((a, b) => a - b);
  const askSizes = asks.map((l) => l.size).sort((a, b) => a - b);
  const medBid = bidSizes[Math.floor(bidSizes.length / 2)] ?? 0;
  const medAsk = askSizes[Math.floor(askSizes.length / 2)] ?? 0;

  const bidWall = bids.find((l) => medBid > 0 && l.size >= medBid * 2.4);
  const askWall = [...asks].reverse().find((l) => medAsk > 0 && l.size >= medAsk * 2.4);

  return {
    midPrice,
    microprice,
    imbalanceRatio,
    spreadBps: Number(spreadBps.toFixed(2)),
    bidWallPrice: bidWall?.price ?? null,
    askWallPrice: askWall?.price ?? null,
  };
}
