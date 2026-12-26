import type { Candle, QuantRegimeMetrics, TradeRecord } from '../types/trading';

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdev(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1));
}

function logReturns(closes: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      out.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  return out;
}

/**
 * Rescaled Range (R/S) Hurst Exponent estimator.
 * H > 0.55 trending, H < 0.45 mean-reverting, ~0.50 random walk.
 */
export function computeHurstExponent(closes: number[]): number {
  const rets = logReturns(closes);
  if (rets.length < 40) return 0.5;
  const scales = [8, 16, 32, 64].filter((s) => s <= Math.floor(rets.length / 2));
  if (scales.length < 2) return 0.5;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of scales) {
    const chunks = Math.floor(rets.length / s);
    let rsSum = 0;
    let valid = 0;
    for (let c = 0; c < chunks; c++) {
      const seg = rets.slice(c * s, (c + 1) * s);
      const m = mean(seg);
      let cum = 0;
      let maxC = -Infinity;
      let minC = Infinity;
      for (const v of seg) {
        cum += v - m;
        if (cum > maxC) maxC = cum;
        if (cum < minC) minC = cum;
      }
      const sd = stdev(seg);
      if (sd > 1e-10) {
        rsSum += (maxC - minC) / sd;
        valid++;
      }
    }
    if (valid > 0 && rsSum > 0) {
      xs.push(Math.log(s));
      ys.push(Math.log(rsSum / valid));
    }
  }
  if (xs.length < 2) return 0.5;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const h = den > 0 ? num / den : 0.5;
  return Number(Math.max(0.05, Math.min(0.95, h)).toFixed(3));
}

/**
 * Ornstein-Uhlenbeck Half-Life estimator via lag-1 regression: dX = a + b*X_{t-1}.
 */
export function computeOuHalfLife(closes: number[]): number | null {
  if (closes.length < 30) return null;
  const x = closes.slice(0, -1);
  const y = closes.slice(1).map((c, i) => c - x[i]);
  const mx = mean(x);
  const my = mean(y);
  let num = 0;
  let den = 0;
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - mx) * (y[i] - my);
    den += (x[i] - mx) ** 2;
  }
  const beta = den > 0 ? num / den : 0;
  if (beta >= -1e-6) return null;
  const hl = -Math.log(2) / beta;
  if (!Number.isFinite(hl) || hl <= 0 || hl > 500) return null;
  return Number(hl.toFixed(1));
}

/**
 * 1D Kalman Filter returning smoothed price and velocity (per-bar drift).
 */
export function computeKalmanSeries(closes: number[]): {
  prices: number[];
  velocity: number;
} {
  if (closes.length === 0) return { prices: [], velocity: 0 };
  const q = 0.0004;
  const r = 0.025;
  let x = closes[0];
  let p = 1.0;
  const out: number[] = [];
  for (const z of closes) {
    p += q;
    const k = p / (p + r);
    x = x + k * (z - x);
    p = (1 - k) * p;
    out.push(x);
  }
  const tail = Math.min(5, out.length - 1);
  const velocity = tail > 0 ? (out[out.length - 1] - out[out.length - 1 - tail]) / tail : 0;
  return { prices: out, velocity };
}

/**
 * Normalized Shannon Entropy of return distribution (0 = orderly/predictable, 1 = pure noise).
 */
export function computeShannonEntropy(closes: number[], bins = 12): number {
  const rets = logReturns(closes);
  if (rets.length < 15) return 0.5;
  const minR = Math.min(...rets);
  const maxR = Math.max(...rets);
  const span = Math.max(1e-9, maxR - minR);
  const counts = new Array<number>(bins).fill(0);
  for (const r of rets) {
    const idx = Math.min(bins - 1, Math.floor(((r - minR) / span) * bins));
    counts[idx] += 1;
  }
  let h = 0;
  for (const c of counts) {
    if (c === 0) continue;
    const p = c / rets.length;
    h -= p * Math.log2(p);
  }
  return Number((h / Math.log2(bins)).toFixed(3));
}

/**
 * Kaufman Market Efficiency Ratio (0 = choppy sideways, 1 = pure straight trend).
 */
export function computeEfficiencyRatio(closes: number[], lookback = 20): number {
  if (closes.length <= lookback) return 0;
  const slice = closes.slice(-lookback - 1);
  const netMove = Math.abs(slice[slice.length - 1] - slice[0]);
  let pathLen = 0;
  for (let i = 1; i < slice.length; i++) {
    pathLen += Math.abs(slice[i] - slice[i - 1]);
  }
  return pathLen > 0 ? Number((netMove / pathLen).toFixed(3)) : 0;
}

/**
 * Lo-MacKinlay Variance Ratio VR(q) = Var(r_q) / (q * Var(r_1)).
 * VR > 1 momentum/trending; VR < 1 mean-reverting.
 */
export function computeVarianceRatio(closes: number[], q = 4): number {
  const r1 = logReturns(closes);
  if (r1.length < q * 6) return 1;
  const var1 = stdev(r1) ** 2;
  if (var1 <= 1e-12) return 1;
  const rq: number[] = [];
  for (let i = q; i < closes.length; i++) {
    if (closes[i - q] > 0 && closes[i] > 0) {
      rq.push(Math.log(closes[i] / closes[i - q]));
    }
  }
  const varQ = stdev(rq) ** 2;
  return Number((varQ / (q * var1)).toFixed(3));
}

/**
 * Fractal Dimension Index (1.0 = smooth trend, 1.5 = random, ~2.0 = extreme chop).
 */
export function computeFractalDimension(candles: Candle[], lookback = 30): number {
  if (candles.length < lookback) return 1.5;
  const slice = candles.slice(-lookback);
  let hi = -Infinity;
  let lo = Infinity;
  for (const c of slice) {
    if (c.high > hi) hi = c.high;
    if (c.low < lo) lo = c.low;
  }
  const range = Math.max(1e-9, hi - lo);
  let length = 0;
  for (let i = 1; i < slice.length; i++) {
    const dy = (slice[i].close - slice[i - 1].close) / range;
    const dx = 1 / (slice.length - 1);
    length += Math.sqrt(dx * dx + dy * dy);
  }
  if (length <= 0) return 1.5;
  const fdi = 1 + (Math.log(length) + Math.log(2)) / Math.log(2 * (slice.length - 1));
  return Number(Math.max(1.0, Math.min(2.0, fdi)).toFixed(3));
}

/**
 * Spectral DFT Dominant Cycle Period detector (auto-identifies strongest repeating bar cycle).
 */
export function detectDominantCycleFft(closes: number[]): { period: number; confidence: number } {
  const n = Math.min(128, closes.length);
  if (n < 32) return { period: 20, confidence: 0 };
  const slice = closes.slice(-n);
  const m = mean(slice);
  // Linear detrend + Hann window
  const x = slice.map((v, i) => {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    return (v - m) * w;
  });

  let maxPow = 0;
  let totalPow = 0;
  let bestK = 2;
  const maxK = Math.floor(n / 3);
  for (let k = 2; k <= maxK; k++) {
    let re = 0;
    let im = 0;
    for (let t = 0; t < n; t++) {
      const ang = (2 * Math.PI * k * t) / n;
      re += x[t] * Math.cos(ang);
      im -= x[t] * Math.sin(ang);
    }
    const pow = re * re + im * im;
    totalPow += pow;
    if (pow > maxPow) {
      maxPow = pow;
      bestK = k;
    }
  }
  const period = Math.max(4, Math.min(64, Math.round(n / bestK)));
  const confidence = totalPow > 0 ? Number(Math.min(1, maxPow / totalPow).toFixed(2)) : 0;
  return { period, confidence };
}

/**
 * Kelly Criterion & simplified Risk of Ruin from recent trade outcomes.
 */
export function computeKellySizing(trades: TradeRecord[], maxDrawdownBudgetPct = 6): {
  fullPct: number;
  halfPct: number;
  quarterPct: number;
  riskOfRuinPct: number;
} {
  if (trades.length < 4) {
    return { fullPct: 0, halfPct: 0, quarterPct: 0, riskOfRuinPct: 0 };
  }
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const p = wins.length / trades.length;
  const avgWin = wins.length > 0 ? mean(wins.map((t) => t.pnl)) : 0;
  const avgLoss = losses.length > 0 ? Math.abs(mean(losses.map((t) => t.pnl))) : 0;
  if (avgWin <= 0 || avgLoss <= 0) {
    return { fullPct: p > 0.5 ? 2 : 0, halfPct: p > 0.5 ? 1 : 0, quarterPct: p > 0.5 ? 0.5 : 0, riskOfRuinPct: p < 0.5 ? 85 : 5 };
  }
  const b = avgWin / avgLoss;
  const rawKelly = (p * b - (1 - p)) / b;
  const fullPct = Math.max(0, Math.min(25, rawKelly * 100));
  const halfPct = fullPct / 2;
  const quarterPct = fullPct / 4;

  const edge = p - (1 - p) / b;
  const ruin =
    edge <= 0
      ? 100
      : Math.min(99.9, Math.max(0.1, Math.pow((1 - edge) / (1 + edge), Math.max(2, maxDrawdownBudgetPct)) * 100));

  return {
    fullPct: Number(fullPct.toFixed(2)),
    halfPct: Number(halfPct.toFixed(2)),
    quarterPct: Number(quarterPct.toFixed(2)),
    riskOfRuinPct: Number(ruin.toFixed(1)),
  };
}

export function computeQuantRegime(
  candles: Candle[],
  trades: TradeRecord[],
  timeframe: '1m' | '5m' | '15m' | '1h' | '4h' | '1d',
  maxDrawdownBudgetPct = 6
): QuantRegimeMetrics {
  const closes = candles.map((c) => c.close);
  const hurst = computeHurstExponent(closes);
  const hurstRegime: QuantRegimeMetrics['hurstRegime'] =
    hurst > 0.55 ? 'Trending' : hurst < 0.45 ? 'Mean-Reverting' : 'Random Walk';

  const zSlice = closes.slice(-20);
  const zMean = mean(zSlice);
  const zStd = stdev(zSlice);
  const lastClose = closes[closes.length - 1] ?? 0;
  const zScore = zStd > 1e-9 ? Number(((lastClose - zMean) / zStd).toFixed(2)) : 0;

  const ouHalfLifeBars = computeOuHalfLife(closes);
  const kalman = computeKalmanSeries(closes);
  const shannonEntropy = computeShannonEntropy(closes);
  const efficiencyRatio = computeEfficiencyRatio(closes, 20);
  const varianceRatio = computeVarianceRatio(closes, 4);
  const fractalDimension = computeFractalDimension(candles, 30);
  const fft = detectDominantCycleFft(closes);

  const barsPerYear =
    timeframe === '1m'
      ? 98280
      : timeframe === '5m'
        ? 19656
        : timeframe === '15m'
          ? 6552
          : timeframe === '1h'
            ? 1638
            : timeframe === '4h'
              ? 504
              : 252;
  const rv = (len: number) => {
    const r = logReturns(closes.slice(-len));
    return Number((stdev(r) * Math.sqrt(barsPerYear) * 100).toFixed(1));
  };
  const realizedVolAnnualPct = rv(30);
  const volConePct20 = rv(20);
  const volConePct60 = rv(60);
  const volConePct120 = rv(Math.min(120, closes.length));

  const kelly = computeKellySizing(trades, maxDrawdownBudgetPct);

  return {
    hurst,
    hurstRegime,
    zScore,
    ouHalfLifeBars,
    kalmanPrice: kalman.prices[kalman.prices.length - 1] ?? lastClose,
    kalmanVelocity: kalman.velocity,
    shannonEntropy,
    efficiencyRatio,
    varianceRatio,
    fractalDimension,
    realizedVolAnnualPct,
    volConePct20,
    volConePct60,
    volConePct120,
    fftDominantPeriod: fft.period,
    fftConfidence: fft.confidence,
    kellyFullPct: kelly.fullPct,
    kellyHalfPct: kelly.halfPct,
    kellyQuarterPct: kelly.quarterPct,
    riskOfRuinPct: kelly.riskOfRuinPct,
  };
}

export function computeCorrelationMatrix(
  seriesBySymbol: Record<string, number[]>
): { symbols: string[]; matrix: number[][] } {
  const symbols = Object.keys(seriesBySymbol);
  const rets = symbols.map((s) => logReturns(seriesBySymbol[s]));
  const matrix = symbols.map((_, i) =>
    symbols.map((__, j) => {
      if (i === j) return 1;
      const a = rets[i];
      const b = rets[j];
      const n = Math.min(a.length, b.length);
      if (n < 8) return 0;
      const sa = a.slice(-n);
      const sb = b.slice(-n);
      const ma = mean(sa);
      const mb = mean(sb);
      let num = 0;
      let da = 0;
      let db = 0;
      for (let k = 0; k < n; k++) {
        num += (sa[k] - ma) * (sb[k] - mb);
        da += (sa[k] - ma) ** 2;
        db += (sb[k] - mb) ** 2;
      }
      const denom = Math.sqrt(da * db);
      return denom > 0 ? Number((num / denom).toFixed(2)) : 0;
    })
  );
  return { symbols, matrix };
}

export function computePairsAndPortfolioRisk(opts: {
  activeCloses: number[];
  benchmarkCloses: number[];
  equity: number;
}): {
  beta: number;
  spreadZScore: number;
  cointegrated: boolean;
  var95Dollars: number;
  cvar95Dollars: number;
} {
  const { activeCloses, benchmarkCloses, equity } = opts;
  const rA = logReturns(activeCloses);
  const rB = logReturns(benchmarkCloses);
  const n = Math.min(rA.length, rB.length);

  let beta = 1;
  if (n >= 10) {
    const a = rA.slice(-n);
    const b = rB.slice(-n);
    const ma = mean(a);
    const mb = mean(b);
    let cov = 0;
    let varB = 0;
    for (let i = 0; i < n; i++) {
      cov += (a[i] - ma) * (b[i] - mb);
      varB += (b[i] - mb) ** 2;
    }
    beta = varB > 1e-12 ? Number((cov / varB).toFixed(2)) : 1;
  }

  let spreadZScore = 0;
  let cointegrated = false;
  if (n >= 20) {
    const sa = activeCloses.slice(-n);
    const sb = benchmarkCloses.slice(-n);
    const ratio = sa.map((v, i) => (sb[i] > 0 ? v / sb[i] : 1));
    const mr = mean(ratio);
    const sr = stdev(ratio);
    spreadZScore = sr > 1e-9 ? Number(((ratio[ratio.length - 1] - mr) / sr).toFixed(2)) : 0;
    const hl = computeOuHalfLife(ratio);
    cointegrated = hl !== null && hl < 30;
  }

  const sortedRets = rA.slice().sort((a, b) => a - b);
  const cutIdx = Math.max(0, Math.floor(sortedRets.length * 0.05));
  const varPct = sortedRets.length > 0 ? Math.abs(Math.min(0, sortedRets[cutIdx])) : 0.005;
  const tailSlice = sortedRets.slice(0, Math.max(1, cutIdx + 1));
  const cvarPct = tailSlice.length > 0 ? Math.abs(Math.min(0, mean(tailSlice))) : varPct;

  return {
    beta,
    spreadZScore,
    cointegrated,
    var95Dollars: Number((equity * varPct).toFixed(2)),
    cvar95Dollars: Number((equity * cvarPct).toFixed(2)),
  };
}
