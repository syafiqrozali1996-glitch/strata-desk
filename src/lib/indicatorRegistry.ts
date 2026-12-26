import type { Candle } from '../types/trading';

export type IndicatorCategory = 'Trend & MAs' | 'Momentum' | 'Volatility' | 'Volume & Structure';

export interface IndicatorParamSpec {
  key: string;
  label: string;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
}

export interface IndicatorMeta {
  id: string;
  name: string;
  shortName: string;
  category: IndicatorCategory;
  placement: 'overlay' | 'pane';
  color: string;
  params: IndicatorParamSpec[];
  description: string;
}

export interface IndicatorSeriesLine {
  label: string;
  values: number[];
  color: string;
  lineWidth?: number;
  dashed?: boolean;
}

export interface IndicatorComputedResult {
  meta: IndicatorMeta;
  lines: IndicatorSeriesLine[];
  histogram?: { values: number[]; posColor: string; negColor: string };
  fillBand?: { upper: number[]; lower: number[]; color: string };
  refLines?: number[];
  zeroLine?: boolean;
  fixedRange?: [number, number];
}

export interface ActiveIndicatorInstance {
  instanceId: string;
  id: string;
  params: Record<string, number>;
  visible: boolean;
}

// ─── Core Math Primitives ───────────────────────────────────────────────────
const sma = (arr: number[], period: number): number[] => {
  const n = arr.length;
  const p = Math.max(1, Math.round(period));
  const out = new Array(n).fill(NaN);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += arr[i];
    if (i >= p) sum -= arr[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
};

const ema = (arr: number[], period: number): number[] => {
  const n = arr.length;
  const p = Math.max(1, period);
  const k = 2 / (p + 1);
  const out = new Array(n).fill(NaN);
  let prev = NaN;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(arr[i])) continue;
    prev = Number.isFinite(prev) ? arr[i] * k + prev * (1 - k) : arr[i];
    out[i] = prev;
  }
  return out;
};

const wma = (arr: number[], period: number): number[] => {
  const n = arr.length;
  const p = Math.max(1, Math.round(period));
  const denom = (p * (p + 1)) / 2;
  const out = new Array(n).fill(NaN);
  for (let i = p - 1; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < p; j++) acc += arr[i - p + 1 + j] * (j + 1);
    out[i] = acc / denom;
  }
  return out;
};

const rma = (arr: number[], period: number): number[] => {
  const n = arr.length;
  const p = Math.max(1, period);
  const out = new Array(n).fill(NaN);
  let prev = NaN;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(arr[i])) continue;
    prev = Number.isFinite(prev) ? (prev * (p - 1) + arr[i]) / p : arr[i];
    out[i] = prev;
  }
  return out;
};

const stdev = (arr: number[], period: number): number[] => {
  const n = arr.length;
  const p = Math.max(2, Math.round(period));
  const means = sma(arr, p);
  const out = new Array(n).fill(NaN);
  for (let i = p - 1; i < n; i++) {
    let sq = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const d = arr[j] - means[i];
      sq += d * d;
    }
    out[i] = Math.sqrt(sq / p);
  }
  return out;
};

const highest = (arr: number[], period: number): number[] => {
  const p = Math.max(1, Math.round(period));
  return arr.map((_, i) => {
    let m = -Infinity;
    for (let j = Math.max(0, i - p + 1); j <= i; j++) if (arr[j] > m) m = arr[j];
    return m;
  });
};

const lowest = (arr: number[], period: number): number[] => {
  const p = Math.max(1, Math.round(period));
  return arr.map((_, i) => {
    let m = Infinity;
    for (let j = Math.max(0, i - p + 1); j <= i; j++) if (arr[j] < m) m = arr[j];
    return m;
  });
};

const hma = (arr: number[], period: number): number[] => {
  const p = Math.max(2, Math.round(period));
  const half = wma(arr, Math.max(1, Math.round(p / 2)));
  const full = wma(arr, p);
  const diff = arr.map((_, i) => (Number.isFinite(half[i]) && Number.isFinite(full[i]) ? 2 * half[i] - full[i] : NaN));
  const clean = diff.map((v, i) => (Number.isFinite(v) ? v : arr[i]));
  return wma(clean, Math.max(1, Math.round(Math.sqrt(p))));
};

const trueRange = (candles: Candle[]): number[] =>
  candles.map((c, i) =>
    i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close))
  );

const rsiSeries = (closes: number[], period: number): number[] => {
  const gains = closes.map((c, i) => (i > 0 && c > closes[i - 1] ? c - closes[i - 1] : 0));
  const losses = closes.map((c, i) => (i > 0 && c < closes[i - 1] ? closes[i - 1] - c : 0));
  const ag = rma(gains, period);
  const al = rma(losses, period);
  return closes.map((_, i) => {
    if (!Number.isFinite(ag[i]) || !Number.isFinite(al[i])) return 50;
    if (al[i] === 0) return 100;
    return 100 - 100 / (1 + ag[i] / al[i]);
  });
};

const linRegValue = (arr: number[], period: number): number[] => {
  const p = Math.max(2, Math.round(period));
  return arr.map((_, i) => {
    if (i < p - 1) return NaN;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let j = 0; j < p; j++) {
      const y = arr[i - p + 1 + j];
      sx += j; sy += y; sxx += j * j; sxy += j * y;
    }
    const denom = Math.max(1e-9, p * sxx - sx * sx);
    const slope = (p * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / p;
    return intercept + slope * (p - 1);
  });
};

// ─── Catalog: 68 Parameterized TradingView-Grade Indicators ─────────────────
export const INDICATOR_CATALOG: IndicatorMeta[] = [
  // Trend & Moving Averages (22)
  { id: 'sma', name: 'Simple Moving Average (SMA)', shortName: 'SMA', category: 'Trend & MAs', placement: 'overlay', color: '#38BDF8', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 2, max: 300, step: 1 }], description: 'Unweighted mean of closing prices.' },
  { id: 'ema', name: 'Exponential Moving Average (EMA)', shortName: 'EMA', category: 'Trend & MAs', placement: 'overlay', color: '#F59E0B', params: [{ key: 'period', label: 'Length', defaultValue: 21, min: 2, max: 300, step: 1 }], description: 'Recency-weighted exponential average.' },
  { id: 'ema50', name: 'EMA 50 Institutional Trend', shortName: 'EMA50', category: 'Trend & MAs', placement: 'overlay', color: '#A78BFA', params: [{ key: 'period', label: 'Length', defaultValue: 50, min: 5, max: 300, step: 1 }], description: 'Intermediate trend filter.' },
  { id: 'ema200', name: 'EMA 200 Secular Baseline', shortName: 'EMA200', category: 'Trend & MAs', placement: 'overlay', color: '#F43F5E', params: [{ key: 'period', label: 'Length', defaultValue: 200, min: 20, max: 400, step: 1 }], description: 'Long-term bull/bear dividing line.' },
  { id: 'wma', name: 'Weighted Moving Average (WMA)', shortName: 'WMA', category: 'Trend & MAs', placement: 'overlay', color: '#22D3EE', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 2, max: 200, step: 1 }], description: 'Linearly weighted average.' },
  { id: 'dema', name: 'Double Exponential MA (DEMA)', shortName: 'DEMA', category: 'Trend & MAs', placement: 'overlay', color: '#34D399', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 2, max: 200, step: 1 }], description: 'Low-lag double EMA.' },
  { id: 'tema', name: 'Triple Exponential MA (TEMA)', shortName: 'TEMA', category: 'Trend & MAs', placement: 'overlay', color: '#2DD4BF', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 2, max: 200, step: 1 }], description: 'Ultra-responsive triple EMA.' },
  { id: 'hma', name: 'Hull Moving Average (HMA)', shortName: 'HMA', category: 'Trend & MAs', placement: 'overlay', color: '#38BDF8', params: [{ key: 'period', label: 'Length', defaultValue: 21, min: 4, max: 200, step: 1 }], description: 'Smooth near-zero-lag moving average.' },
  { id: 'kama', name: 'Kaufman Adaptive MA (KAMA)', shortName: 'KAMA', category: 'Trend & MAs', placement: 'overlay', color: '#C084FC', params: [{ key: 'period', label: 'Length', defaultValue: 10, min: 4, max: 100, step: 1 }], description: 'Adapts speed by efficiency ratio.' },
  { id: 'alma', name: 'Arnaud Legoux MA (ALMA)', shortName: 'ALMA', category: 'Trend & MAs', placement: 'overlay', color: '#818CF8', params: [{ key: 'period', label: 'Length', defaultValue: 15, min: 4, max: 100, step: 1 }], description: 'Gaussian-weighted low-overshoot MA.' },
  { id: 'smma', name: 'Smoothed Moving Average (SMMA)', shortName: 'SMMA', category: 'Trend & MAs', placement: 'overlay', color: '#94A3B8', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 2, max: 200, step: 1 }], description: 'Wilder-smoothed moving average.' },
  { id: 'vwma', name: 'Volume Weighted MA (VWMA)', shortName: 'VWMA', category: 'Trend & MAs', placement: 'overlay', color: '#FBBF24', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 2, max: 200, step: 1 }], description: 'Weights each bar close by volume.' },
  { id: 'zlema', name: 'Zero-Lag EMA (ZLEMA)', shortName: 'ZLEMA', category: 'Trend & MAs', placement: 'overlay', color: '#0ECB81', params: [{ key: 'period', label: 'Length', defaultValue: 21, min: 4, max: 150, step: 1 }], description: 'Lag-compensated EMA.' },
  { id: 'mcginley', name: 'McGinley Dynamic', shortName: 'MDYN', category: 'Trend & MAs', placement: 'overlay', color: '#FB923C', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 4, max: 100, step: 1 }], description: 'Self-adjusting tracking speed line.' },
  { id: 'lsma', name: 'Linear Regression Line (LSMA)', shortName: 'LSMA', category: 'Trend & MAs', placement: 'overlay', color: '#60A5FA', params: [{ key: 'period', label: 'Length', defaultValue: 25, min: 5, max: 200, step: 1 }], description: 'Least-squares regression endpoint.' },
  { id: 'supertrend', name: 'Supertrend', shortName: 'ST', category: 'Trend & MAs', placement: 'overlay', color: '#0ECB81', params: [{ key: 'period', label: 'ATR Len', defaultValue: 10, min: 3, max: 50, step: 1 }, { key: 'mult', label: 'Mult', defaultValue: 3, min: 1, max: 6, step: 0.5 }], description: 'ATR-based trend flip band.' },
  { id: 'psar', name: 'Parabolic SAR', shortName: 'PSAR', category: 'Trend & MAs', placement: 'overlay', color: '#F59E0B', params: [{ key: 'step', label: 'Step', defaultValue: 0.02, min: 0.005, max: 0.1, step: 0.005 }, { key: 'max', label: 'Max', defaultValue: 0.2, min: 0.05, max: 0.5, step: 0.05 }], description: 'Stop-and-reverse trailing dots.' },
  { id: 'ichimoku', name: 'Ichimoku Cloud', shortName: 'ICHI', category: 'Trend & MAs', placement: 'overlay', color: '#38BDF8', params: [{ key: 'conv', label: 'Tenkan', defaultValue: 9, min: 4, max: 30, step: 1 }, { key: 'base', label: 'Kijun', defaultValue: 26, min: 10, max: 80, step: 1 }], description: 'Tenkan, Kijun & Senkou span cloud.' },
  { id: 'alligator', name: 'Williams Alligator', shortName: 'ALLI', category: 'Trend & MAs', placement: 'overlay', color: '#22D3EE', params: [], description: 'Jaw (13), Teeth (8) & Lips (5) SMMA.' },
  { id: 'ema_ribbon', name: 'EMA Ribbon (8/13/21/34/55)', shortName: 'RIBN', category: 'Trend & MAs', placement: 'overlay', color: '#F59E0B', params: [], description: 'Five-line Fibonacci EMA stack.' },
  { id: 't3', name: 'Tillson T3 Moving Average', shortName: 'T3', category: 'Trend & MAs', placement: 'overlay', color: '#E879F9', params: [{ key: 'period', label: 'Length', defaultValue: 10, min: 2, max: 60, step: 1 }], description: 'Six-stage smoothed T3 filter.' },
  { id: 'aroon', name: 'Aroon Up / Down', shortName: 'AROON', category: 'Trend & MAs', placement: 'pane', color: '#38BDF8', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 80, step: 1 }], description: 'Measures bars since recent high/low.' },

  // Momentum & Oscillators (20)
  { id: 'rsi', name: 'Relative Strength Index (RSI)', shortName: 'RSI', category: 'Momentum', placement: 'pane', color: '#A78BFA', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 2, max: 60, step: 1 }], description: 'Wilder momentum oscillator 0–100.' },
  { id: 'stoch', name: 'Stochastic (%K / %D)', shortName: 'STOCH', category: 'Momentum', placement: 'pane', color: '#38BDF8', params: [{ key: 'period', label: '%K', defaultValue: 14, min: 3, max: 50, step: 1 }], description: 'Close relative to high-low range.' },
  { id: 'stoch_rsi', name: 'Stochastic RSI', shortName: 'SRSI', category: 'Momentum', placement: 'pane', color: '#22D3EE', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 50, step: 1 }], description: 'Stochastic oscillator applied to RSI.' },
  { id: 'macd', name: 'MACD (12, 26, 9)', shortName: 'MACD', category: 'Momentum', placement: 'pane', color: '#38BDF8', params: [{ key: 'fast', label: 'Fast', defaultValue: 12, min: 3, max: 40, step: 1 }, { key: 'slow', label: 'Slow', defaultValue: 26, min: 10, max: 80, step: 1 }], description: 'Trend-following momentum histogram.' },
  { id: 'cci', name: 'Commodity Channel Index (CCI)', shortName: 'CCI', category: 'Momentum', placement: 'pane', color: '#F59E0B', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 80, step: 1 }], description: 'Statistical deviation from mean typical price.' },
  { id: 'williams_r', name: 'Williams %R', shortName: '%R', category: 'Momentum', placement: 'pane', color: '#FB7185', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 60, step: 1 }], description: 'Inverted stochastic range oscillator.' },
  { id: 'roc', name: 'Rate of Change (ROC)', shortName: 'ROC', category: 'Momentum', placement: 'pane', color: '#34D399', params: [{ key: 'period', label: 'Length', defaultValue: 12, min: 1, max: 60, step: 1 }], description: 'Percentage change over N bars.' },
  { id: 'momentum', name: 'Momentum (MOM)', shortName: 'MOM', category: 'Momentum', placement: 'pane', color: '#60A5FA', params: [{ key: 'period', label: 'Length', defaultValue: 10, min: 1, max: 60, step: 1 }], description: 'Close minus close N bars ago.' },
  { id: 'awesome', name: 'Awesome Oscillator (AO)', shortName: 'AO', category: 'Momentum', placement: 'pane', color: '#0ECB81', params: [], description: '5/34 SMA of median price.' },
  { id: 'adx', name: 'ADX / +DI / -DI', shortName: 'ADX', category: 'Momentum', placement: 'pane', color: '#F59E0B', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 60, step: 1 }], description: 'Directional trend strength.' },
  { id: 'trix', name: 'TRIX Triple-Smoothed ROC', shortName: 'TRIX', category: 'Momentum', placement: 'pane', color: '#C084FC', params: [{ key: 'period', label: 'Length', defaultValue: 15, min: 5, max: 50, step: 1 }], description: 'Noise-filtered momentum slope.' },
  { id: 'cmo', name: 'Chande Momentum Oscillator', shortName: 'CMO', category: 'Momentum', placement: 'pane', color: '#2DD4BF', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 50, step: 1 }], description: 'Symmetric up vs down momentum (-100 to +100).' },
  { id: 'dpo', name: 'Detrended Price Oscillator', shortName: 'DPO', category: 'Momentum', placement: 'pane', color: '#818CF8', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 6, max: 80, step: 1 }], description: 'Isolates short-term cycle swings.' },
  { id: 'uo', name: 'Ultimate Oscillator', shortName: 'UO', category: 'Momentum', placement: 'pane', color: '#38BDF8', params: [], description: 'Multi-timeframe (7/14/28) buying pressure.' },
  { id: 'ppo', name: 'Percentage Price Oscillator', shortName: 'PPO', category: 'Momentum', placement: 'pane', color: '#FBBF24', params: [{ key: 'fast', label: 'Fast', defaultValue: 12, min: 3, max: 40, step: 1 }, { key: 'slow', label: 'Slow', defaultValue: 26, min: 10, max: 80, step: 1 }], description: 'Normalized percentage MACD.' },
  { id: 'fisher', name: 'Fisher Transform', shortName: 'FISH', category: 'Momentum', placement: 'pane', color: '#22D3EE', params: [{ key: 'period', label: 'Length', defaultValue: 9, min: 4, max: 40, step: 1 }], description: 'Gaussian-sharpened turning points.' },
  { id: 'connors_rsi', name: 'Connors RSI (CRSI)', shortName: 'CRSI', category: 'Momentum', placement: 'pane', color: '#E879F9', params: [], description: 'Mean-reversion blend of RSI, streak & rank.' },
  { id: 'tsi', name: 'True Strength Index (TSI)', shortName: 'TSI', category: 'Momentum', placement: 'pane', color: '#34D399', params: [], description: 'Double-smoothed price momentum.' },
  { id: 'rvi', name: 'Relative Vigor Index (RVI)', shortName: 'RVI', category: 'Momentum', placement: 'pane', color: '#0ECB81', params: [{ key: 'period', label: 'Length', defaultValue: 10, min: 4, max: 40, step: 1 }], description: 'Close-open conviction relative to range.' },
  { id: 'bop', name: 'Balance of Power (BOP)', shortName: 'BOP', category: 'Momentum', placement: 'pane', color: '#94A3B8', params: [{ key: 'period', label: 'Smooth', defaultValue: 14, min: 1, max: 40, step: 1 }], description: 'Buyer vs seller control per bar.' },

  // Volatility (12)
  { id: 'bb', name: 'Bollinger Bands (BB)', shortName: 'BB', category: 'Volatility', placement: 'overlay', color: '#38BDF8', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 100, step: 1 }, { key: 'mult', label: 'StdDev', defaultValue: 2, min: 1, max: 4, step: 0.2 }], description: 'SMA with upper/lower std-dev envelopes.' },
  { id: 'bb_width', name: 'Bollinger Band Width', shortName: 'BBW', category: 'Volatility', placement: 'pane', color: '#38BDF8', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 100, step: 1 }], description: 'Detects volatility squeezes & expansions.' },
  { id: 'bb_pctb', name: 'Bollinger %B', shortName: '%B', category: 'Volatility', placement: 'pane', color: '#A78BFA', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 100, step: 1 }], description: 'Position of price inside Bollinger Bands.' },
  { id: 'keltner', name: 'Keltner Channels (KC)', shortName: 'KC', category: 'Volatility', placement: 'overlay', color: '#F59E0B', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 100, step: 1 }, { key: 'mult', label: 'ATR Mult', defaultValue: 1.5, min: 0.5, max: 4, step: 0.25 }], description: 'EMA with ATR envelope.' },
  { id: 'donchian', name: 'Donchian Channels', shortName: 'DC', category: 'Volatility', placement: 'overlay', color: '#22D3EE', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 120, step: 1 }], description: 'N-bar rolling high/low breakout box.' },
  { id: 'atr', name: 'Average True Range (ATR)', shortName: 'ATR', category: 'Volatility', placement: 'pane', color: '#FB923C', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 2, max: 60, step: 1 }], description: 'Absolute price range volatility.' },
  { id: 'natr', name: 'Normalized ATR (%)', shortName: 'NATR', category: 'Volatility', placement: 'pane', color: '#FBBF24', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 2, max: 60, step: 1 }], description: 'Percentage ATR comparable across symbols.' },
  { id: 'hv', name: 'Historical Volatility (HV)', shortName: 'HV', category: 'Volatility', placement: 'pane', color: '#F43F5E', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 100, step: 1 }], description: 'Annualized log-return standard deviation.' },
  { id: 'chaikin_vol', name: 'Chaikin Volatility', shortName: 'CVOL', category: 'Volatility', placement: 'pane', color: '#C084FC', params: [{ key: 'period', label: 'Length', defaultValue: 10, min: 4, max: 40, step: 1 }], description: 'Rate of change of EMA high-low spread.' },
  { id: 'ulcer', name: 'Ulcer Index', shortName: 'UI', category: 'Volatility', placement: 'pane', color: '#F6465D', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 60, step: 1 }], description: 'Downside drawdown stress index.' },
  { id: 'squeeze', name: 'TTM Squeeze Momentum', shortName: 'SQZ', category: 'Volatility', placement: 'pane', color: '#0ECB81', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 8, max: 60, step: 1 }], description: 'BB-inside-KC compression momentum.' },
  { id: 'chandelier', name: 'Chandelier Exit', shortName: 'CHEX', category: 'Volatility', placement: 'overlay', color: '#FB7185', params: [{ key: 'period', label: 'Length', defaultValue: 22, min: 5, max: 60, step: 1 }, { key: 'mult', label: 'Mult', defaultValue: 3, min: 1, max: 5, step: 0.5 }], description: 'ATR trailing exit from highest high.' },

  // Volume, Orderflow & Structure (14)
  { id: 'obv', name: 'On-Balance Volume (OBV)', shortName: 'OBV', category: 'Volume & Structure', placement: 'pane', color: '#38BDF8', params: [], description: 'Cumulative signed volume flow.' },
  { id: 'mfi', name: 'Money Flow Index (MFI)', shortName: 'MFI', category: 'Volume & Structure', placement: 'pane', color: '#34D399', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 5, max: 60, step: 1 }], description: 'Volume-weighted RSI (0–100).' },
  { id: 'cmf', name: 'Chaikin Money Flow (CMF)', shortName: 'CMF', category: 'Volume & Structure', placement: 'pane', color: '#0ECB81', params: [{ key: 'period', label: 'Length', defaultValue: 20, min: 5, max: 60, step: 1 }], description: 'Buying/selling pressure over window.' },
  { id: 'adl', name: 'Accumulation / Distribution', shortName: 'A/D', category: 'Volume & Structure', placement: 'pane', color: '#A78BFA', params: [], description: 'Cumulative money flow volume.' },
  { id: 'vwap_ind', name: 'Session VWAP + Bands', shortName: 'VWAP', category: 'Volume & Structure', placement: 'overlay', color: '#38BDF8', params: [{ key: 'mult', label: 'Band σ', defaultValue: 1.5, min: 0.5, max: 3, step: 0.25 }], description: 'Volume-weighted average price & σ bands.' },
  { id: 'cvd_ind', name: 'Cumulative Volume Delta (CVD)', shortName: 'CVD', category: 'Volume & Structure', placement: 'pane', color: '#0ECB81', params: [], description: 'Proxy buy-minus-sell aggressive delta.' },
  { id: 'vol_osc', name: 'Volume Oscillator', shortName: 'VOSC', category: 'Volume & Structure', placement: 'pane', color: '#FBBF24', params: [{ key: 'fast', label: 'Fast', defaultValue: 5, min: 2, max: 20, step: 1 }, { key: 'slow', label: 'Slow', defaultValue: 10, min: 5, max: 50, step: 1 }], description: 'Fast vs slow volume EMA spread.' },
  { id: 'rvol', name: 'Relative Volume (RVOL)', shortName: 'RVOL', category: 'Volume & Structure', placement: 'pane', color: '#22D3EE', params: [{ key: 'period', label: 'Avg Len', defaultValue: 20, min: 5, max: 100, step: 1 }], description: 'Current bar volume / rolling mean.' },
  { id: 'force_index', name: 'Elder Force Index (EFI)', shortName: 'EFI', category: 'Volume & Structure', placement: 'pane', color: '#818CF8', params: [{ key: 'period', label: 'EMA Len', defaultValue: 13, min: 2, max: 50, step: 1 }], description: 'Price change × volume momentum.' },
  { id: 'pvt', name: 'Price Volume Trend (PVT)', shortName: 'PVT', category: 'Volume & Structure', placement: 'pane', color: '#60A5FA', params: [], description: 'Cumulative % return weighted by volume.' },
  { id: 'eom', name: 'Ease of Movement (EOM)', shortName: 'EOM', category: 'Volume & Structure', placement: 'pane', color: '#2DD4BF', params: [{ key: 'period', label: 'Length', defaultValue: 14, min: 4, max: 40, step: 1 }], description: 'Price travel efficiency per unit volume.' },
  { id: 'klinger', name: 'Klinger Volume Oscillator', shortName: 'KVO', category: 'Volume & Structure', placement: 'pane', color: '#F59E0B', params: [], description: 'Long-term money flow convergence.' },
  { id: 'vrvp_poc', name: 'Visible Range Volume Profile (POC/VA)', shortName: 'VRVP', category: 'Volume & Structure', placement: 'overlay', color: '#FBBF24', params: [{ key: 'bins', label: 'Bins', defaultValue: 24, min: 10, max: 48, step: 2 }], description: 'Plots session POC, VAH (70%) and VAL.' },
  { id: 'pivot_cam', name: 'Camarilla Pivot Points', shortName: 'CAM', category: 'Volume & Structure', placement: 'overlay', color: '#E879F9', params: [], description: 'Intraday R3/R4 & S3/S4 mean-reversion pivots.' },
];

export const INDICATOR_META_MAP: Record<string, IndicatorMeta> = Object.fromEntries(
  INDICATOR_CATALOG.map((m) => [m.id, m])
);

export function getDefaultParams(id: string): Record<string, number> {
  const meta = INDICATOR_META_MAP[id];
  if (!meta) return {};
  return Object.fromEntries(meta.params.map((p) => [p.key, p.defaultValue]));
}

export function computeIndicatorSeries(
  id: string,
  candles: Candle[],
  params: Record<string, number> = {}
): IndicatorComputedResult | null {
  const meta = INDICATOR_META_MAP[id];
  if (!meta || candles.length === 0) return null;
  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const opens = candles.map((c) => c.open);
  const vols = candles.map((c) => c.volume);
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const tr = trueRange(candles);

  const p = (k: string, fb: number) => (Number.isFinite(params[k]) ? params[k] : fb);

  switch (id) {
    case 'sma': return { meta, lines: [{ label: `SMA ${p('period', 20)}`, values: sma(closes, p('period', 20)), color: meta.color, lineWidth: 1.5 }] };
    case 'ema': return { meta, lines: [{ label: `EMA ${p('period', 21)}`, values: ema(closes, p('period', 21)), color: meta.color, lineWidth: 1.5 }] };
    case 'ema50': return { meta, lines: [{ label: `EMA ${p('period', 50)}`, values: ema(closes, p('period', 50)), color: meta.color, lineWidth: 1.6 }] };
    case 'ema200': return { meta, lines: [{ label: `EMA ${p('period', 200)}`, values: ema(closes, p('period', 200)), color: meta.color, lineWidth: 1.8 }] };
    case 'wma': return { meta, lines: [{ label: `WMA ${p('period', 20)}`, values: wma(closes, p('period', 20)), color: meta.color, lineWidth: 1.5 }] };
    case 'dema': {
      const len = p('period', 20);
      const e1 = ema(closes, len);
      const e2 = ema(e1, len);
      return { meta, lines: [{ label: `DEMA ${len}`, values: e1.map((v, i) => 2 * v - e2[i]), color: meta.color, lineWidth: 1.5 }] };
    }
    case 'tema': {
      const len = p('period', 20);
      const e1 = ema(closes, len);
      const e2 = ema(e1, len);
      const e3 = ema(e2, len);
      return { meta, lines: [{ label: `TEMA ${len}`, values: e1.map((v, i) => 3 * v - 3 * e2[i] + e3[i]), color: meta.color, lineWidth: 1.5 }] };
    }
    case 'hma': return { meta, lines: [{ label: `HMA ${p('period', 21)}`, values: hma(closes, p('period', 21)), color: meta.color, lineWidth: 1.6 }] };
    case 'smma': return { meta, lines: [{ label: `SMMA ${p('period', 14)}`, values: rma(closes, p('period', 14)), color: meta.color, lineWidth: 1.5 }] };
    case 'kama': {
      const len = Math.max(2, Math.round(p('period', 10)));
      const out = new Array(n).fill(closes[0]);
      const fastSC = 2 / 3;
      const slowSC = 2 / 31;
      for (let i = 1; i < n; i++) {
        if (i < len) { out[i] = closes[i]; continue; }
        const change = Math.abs(closes[i] - closes[i - len]);
        let vol = 0;
        for (let j = i - len + 1; j <= i; j++) vol += Math.abs(closes[j] - closes[j - 1]);
        const er = vol > 0 ? change / vol : 0;
        const sc = Math.pow(er * (fastSC - slowSC) + slowSC, 2);
        out[i] = out[i - 1] + sc * (closes[i] - out[i - 1]);
      }
      return { meta, lines: [{ label: `KAMA ${len}`, values: out, color: meta.color, lineWidth: 1.5 }] };
    }
    case 'alma': {
      const len = Math.max(3, Math.round(p('period', 15)));
      const offset = 0.85, sigma = 6;
      const m = offset * (len - 1);
      const s = len / sigma;
      const weights = Array.from({ length: len }, (_, j) => Math.exp(-((j - m) ** 2) / (2 * s * s)));
      const wsum = weights.reduce((a, b) => a + b, 0);
      const out = closes.map((_, i) => {
        if (i < len - 1) return NaN;
        let acc = 0;
        for (let j = 0; j < len; j++) acc += closes[i - len + 1 + j] * weights[j];
        return acc / wsum;
      });
      return { meta, lines: [{ label: `ALMA ${len}`, values: out, color: meta.color, lineWidth: 1.5 }] };
    }
    case 'vwma': {
      const len = Math.max(2, Math.round(p('period', 20)));
      const out = closes.map((_, i) => {
        if (i < len - 1) return NaN;
        let pv = 0, v = 0;
        for (let j = i - len + 1; j <= i; j++) { pv += closes[j] * vols[j]; v += vols[j]; }
        return v > 0 ? pv / v : closes[i];
      });
      return { meta, lines: [{ label: `VWMA ${len}`, values: out, color: meta.color, lineWidth: 1.5 }] };
    }
    case 'zlema': {
      const len = Math.max(2, Math.round(p('period', 21)));
      const lag = Math.max(1, Math.floor((len - 1) / 2));
      const adj = closes.map((c, i) => (i >= lag ? c + (c - closes[i - lag]) : c));
      return { meta, lines: [{ label: `ZLEMA ${len}`, values: ema(adj, len), color: meta.color, lineWidth: 1.5 }] };
    }
    case 'mcginley': {
      const len = Math.max(2, p('period', 14));
      const out = [closes[0]];
      for (let i = 1; i < n; i++) {
        const prev = Math.max(1e-6, out[i - 1]);
        const ratio = closes[i] / prev;
        out.push(prev + (closes[i] - prev) / (len * Math.pow(ratio, 4)));
      }
      return { meta, lines: [{ label: `MDYN ${len}`, values: out, color: meta.color, lineWidth: 1.5 }] };
    }
    case 'lsma': return { meta, lines: [{ label: `LSMA ${p('period', 25)}`, values: linRegValue(closes, p('period', 25)), color: meta.color, lineWidth: 1.5 }] };
    case 't3': {
      const len = p('period', 10);
      const e1 = ema(closes, len), e2 = ema(e1, len), e3 = ema(e2, len), e4 = ema(e3, len), e5 = ema(e4, len), e6 = ema(e5, len);
      const b = 0.7;
      const c1 = -(b ** 3), c2 = 3 * b ** 2 + 3 * b ** 3, c3 = -6 * b ** 2 - 3 * b - 3 * b ** 3, c4 = 1 + 3 * b + b ** 3 + 3 * b ** 2;
      return { meta, lines: [{ label: `T3 ${len}`, values: closes.map((_, i) => c1 * e6[i] + c2 * e5[i] + c3 * e4[i] + c4 * e3[i]), color: meta.color, lineWidth: 1.5 }] };
    }
    case 'supertrend': {
      const len = Math.round(p('period', 10)), mult = p('mult', 3);
      const atr = rma(tr, len);
      const st = new Array(n).fill(closes[0]);
      let dir = 1, upper = closes[0], lower = closes[0];
      for (let i = 1; i < n; i++) {
        const hl2 = (highs[i] + lows[i]) / 2;
        const bu = hl2 + mult * atr[i];
        const bl = hl2 - mult * atr[i];
        upper = bu < upper || closes[i - 1] > upper ? bu : upper;
        lower = bl > lower || closes[i - 1] < lower ? bl : lower;
        if (closes[i] > upper) dir = 1;
        else if (closes[i] < lower) dir = -1;
        st[i] = dir === 1 ? lower : upper;
      }
      return { meta, lines: [{ label: `ST(${len},${mult})`, values: st, color: meta.color, lineWidth: 1.7 }] };
    }
    case 'psar': {
      const step = p('step', 0.02), maxAF = p('max', 0.2);
      const sar = new Array(n).fill(lows[0]);
      let up = true, af = step, ep = highs[0];
      for (let i = 1; i < n; i++) {
        const prev = sar[i - 1];
        let next = prev + af * (ep - prev);
        if (up) {
          if (lows[i] < next) { up = false; next = ep; ep = lows[i]; af = step; }
          else if (highs[i] > ep) { ep = highs[i]; af = Math.min(maxAF, af + step); }
        } else {
          if (highs[i] > next) { up = true; next = ep; ep = highs[i]; af = step; }
          else if (lows[i] < ep) { ep = lows[i]; af = Math.min(maxAF, af + step); }
        }
        sar[i] = next;
      }
      return { meta, lines: [{ label: 'PSAR', values: sar, color: meta.color, lineWidth: 1.2, dashed: true }] };
    }
    case 'ichimoku': {
      const cLen = Math.round(p('conv', 9)), bLen = Math.round(p('base', 26));
      const ch = highest(highs, cLen), cl = lowest(lows, cLen);
      const bh = highest(highs, bLen), bl = lowest(lows, bLen);
      const tenkan = ch.map((v, i) => (v + cl[i]) / 2);
      const kijun = bh.map((v, i) => (v + bl[i]) / 2);
      return {
        meta,
        lines: [
          { label: 'Tenkan', values: tenkan, color: '#38BDF8', lineWidth: 1.2 },
          { label: 'Kijun', values: kijun, color: '#F6465D', lineWidth: 1.2 },
        ],
        fillBand: { upper: tenkan, lower: kijun, color: 'rgba(56, 189, 248, 0.08)' },
      };
    }
    case 'alligator':
      return {
        meta,
        lines: [
          { label: 'Jaw', values: rma(tp, 13), color: '#38BDF8', lineWidth: 1.2 },
          { label: 'Teeth', values: rma(tp, 8), color: '#F6465D', lineWidth: 1.2 },
          { label: 'Lips', values: rma(tp, 5), color: '#0ECB81', lineWidth: 1.2 },
        ],
      };
    case 'ema_ribbon':
      return {
        meta,
        lines: [
          { label: 'E8', values: ema(closes, 8), color: '#0ECB81', lineWidth: 1 },
          { label: 'E13', values: ema(closes, 13), color: '#34D399', lineWidth: 1 },
          { label: 'E21', values: ema(closes, 21), color: '#FBBF24', lineWidth: 1 },
          { label: 'E34', values: ema(closes, 34), color: '#FB923C', lineWidth: 1 },
          { label: 'E55', values: ema(closes, 55), color: '#F6465D', lineWidth: 1.2 },
        ],
      };
    case 'aroon': {
      const len = Math.max(2, Math.round(p('period', 14)));
      const up = new Array(n).fill(50), dn = new Array(n).fill(50);
      for (let i = len; i < n; i++) {
        let hiIdx = i, loIdx = i;
        for (let j = i - len; j <= i; j++) {
          if (highs[j] >= highs[hiIdx]) hiIdx = j;
          if (lows[j] <= lows[loIdx]) loIdx = j;
        }
        up[i] = ((len - (i - hiIdx)) / len) * 100;
        dn[i] = ((len - (i - loIdx)) / len) * 100;
      }
      return { meta, lines: [{ label: 'Up', values: up, color: '#0ECB81' }, { label: 'Down', values: dn, color: '#F6465D' }], fixedRange: [0, 100], refLines: [30, 70] };
    }

    // ─── Momentum ────────────────────────────────────────────────────────
    case 'rsi': return { meta, lines: [{ label: `RSI ${p('period', 14)}`, values: rsiSeries(closes, p('period', 14)), color: meta.color }], fixedRange: [0, 100], refLines: [30, 50, 70] };
    case 'stoch': {
      const len = Math.round(p('period', 14));
      const hh = highest(highs, len), ll = lowest(lows, len);
      const k = closes.map((c, i) => (hh[i] > ll[i] ? ((c - ll[i]) / (hh[i] - ll[i])) * 100 : 50));
      const d = sma(k, 3);
      return { meta, lines: [{ label: '%K', values: k, color: '#38BDF8' }, { label: '%D', values: d, color: '#F59E0B' }], fixedRange: [0, 100], refLines: [20, 80] };
    }
    case 'stoch_rsi': {
      const len = Math.round(p('period', 14));
      const r = rsiSeries(closes, len);
      const hh = highest(r, len), ll = lowest(r, len);
      const k = sma(r.map((v, i) => (hh[i] > ll[i] ? ((v - ll[i]) / (hh[i] - ll[i])) * 100 : 50)), 3);
      const d = sma(k, 3);
      return { meta, lines: [{ label: 'K', values: k, color: '#22D3EE' }, { label: 'D', values: d, color: '#F59E0B' }], fixedRange: [0, 100], refLines: [20, 80] };
    }
    case 'macd': {
      const m = ema(closes, p('fast', 12)).map((v, i) => v - ema(closes, p('slow', 26))[i]);
      const sig = ema(m, 9);
      const hist = m.map((v, i) => v - sig[i]);
      return { meta, lines: [{ label: 'MACD', values: m, color: '#38BDF8' }, { label: 'Sig', values: sig, color: '#F59E0B' }], histogram: { values: hist, posColor: '#0ECB81', negColor: '#F6465D' }, zeroLine: true };
    }
    case 'cci': {
      const len = Math.round(p('period', 20));
      const mean = sma(tp, len);
      const out = tp.map((v, i) => {
        if (i < len - 1) return 0;
        let md = 0;
        for (let j = i - len + 1; j <= i; j++) md += Math.abs(tp[j] - mean[i]);
        md /= len;
        return md > 0 ? (v - mean[i]) / (0.015 * md) : 0;
      });
      return { meta, lines: [{ label: `CCI ${len}`, values: out, color: meta.color }], refLines: [-100, 100], zeroLine: true };
    }
    case 'williams_r': {
      const len = Math.round(p('period', 14));
      const hh = highest(highs, len), ll = lowest(lows, len);
      return { meta, lines: [{ label: '%R', values: closes.map((c, i) => (hh[i] > ll[i] ? ((hh[i] - c) / (hh[i] - ll[i])) * -100 : -50)), color: meta.color }], fixedRange: [-100, 0], refLines: [-20, -80] };
    }
    case 'roc': {
      const len = Math.max(1, Math.round(p('period', 12)));
      return { meta, lines: [{ label: `ROC ${len}`, values: closes.map((c, i) => (i >= len && closes[i - len] > 0 ? ((c - closes[i - len]) / closes[i - len]) * 100 : 0)), color: meta.color }], zeroLine: true };
    }
    case 'momentum': {
      const len = Math.max(1, Math.round(p('period', 10)));
      return { meta, lines: [{ label: `MOM ${len}`, values: closes.map((c, i) => (i >= len ? c - closes[i - len] : 0)), color: meta.color }], zeroLine: true };
    }
    case 'awesome': {
      const mp = highs.map((h, i) => (h + lows[i]) / 2);
      const ao = sma(mp, 5).map((v, i) => (Number.isFinite(v) && Number.isFinite(sma(mp, 34)[i]) ? v - sma(mp, 34)[i] : 0));
      return { meta, lines: [], histogram: { values: ao, posColor: '#0ECB81', negColor: '#F6465D' }, zeroLine: true };
    }
    case 'adx': {
      const len = Math.round(p('period', 14));
      const pdm = highs.map((h, i) => (i > 0 && h - highs[i - 1] > lows[i - 1] - lows[i] ? Math.max(0, h - highs[i - 1]) : 0));
      const mdm = lows.map((l, i) => (i > 0 && lows[i - 1] - l > highs[i] - highs[i - 1] ? Math.max(0, lows[i - 1] - l) : 0));
      const atr = rma(tr, len);
      const pdi = rma(pdm, len).map((v, i) => (atr[i] > 0 ? (v / atr[i]) * 100 : 0));
      const mdi = rma(mdm, len).map((v, i) => (atr[i] > 0 ? (v / atr[i]) * 100 : 0));
      const dx = pdi.map((v, i) => (v + mdi[i] > 0 ? (Math.abs(v - mdi[i]) / (v + mdi[i])) * 100 : 0));
      return { meta, lines: [{ label: 'ADX', values: rma(dx, len), color: '#F59E0B' }, { label: '+DI', values: pdi, color: '#0ECB81' }, { label: '-DI', values: mdi, color: '#F6465D' }], fixedRange: [0, 70], refLines: [25] };
    }
    case 'trix': {
      const e3 = ema(ema(ema(closes, p('period', 15)), p('period', 15)), p('period', 15));
      return { meta, lines: [{ label: 'TRIX', values: e3.map((v, i) => (i > 0 && e3[i - 1] !== 0 ? ((v - e3[i - 1]) / e3[i - 1]) * 10000 : 0)), color: meta.color }], zeroLine: true };
    }
    case 'cmo': {
      const len = Math.max(2, Math.round(p('period', 14)));
      const out = closes.map((_, i) => {
        if (i < len) return 0;
        let up = 0, dn = 0;
        for (let j = i - len + 1; j <= i; j++) {
          const d = closes[j] - closes[j - 1];
          if (d > 0) up += d; else dn -= d;
        }
        return up + dn > 0 ? ((up - dn) / (up + dn)) * 100 : 0;
      });
      return { meta, lines: [{ label: 'CMO', values: out, color: meta.color }], fixedRange: [-100, 100], refLines: [-50, 50], zeroLine: true };
    }
    case 'dpo': {
      const len = Math.max(4, Math.round(p('period', 20)));
      const s = sma(closes, len);
      const shift = Math.floor(len / 2) + 1;
      return { meta, lines: [{ label: 'DPO', values: closes.map((c, i) => (i >= shift && Number.isFinite(s[i - shift]) ? c - s[i - shift] : 0)), color: meta.color }], zeroLine: true };
    }
    case 'uo': {
      const bp = closes.map((c, i) => c - (i > 0 ? Math.min(lows[i], closes[i - 1]) : lows[i]));
      const sumWin = (arr: number[], len: number) => arr.map((_, i) => { let s = 0; for (let j = Math.max(0, i - len + 1); j <= i; j++) s += arr[j]; return s; });
      const r7 = sumWin(bp, 7).map((v, i) => v / Math.max(1e-9, sumWin(tr, 7)[i]));
      const r14 = sumWin(bp, 14).map((v, i) => v / Math.max(1e-9, sumWin(tr, 14)[i]));
      const r28 = sumWin(bp, 28).map((v, i) => v / Math.max(1e-9, sumWin(tr, 28)[i]));
      return { meta, lines: [{ label: 'UO', values: r7.map((v, i) => ((4 * v + 2 * r14[i] + r28[i]) / 7) * 100), color: meta.color }], fixedRange: [0, 100], refLines: [30, 70] };
    }
    case 'ppo': {
      const ef = ema(closes, p('fast', 12)), es = ema(closes, p('slow', 26));
      const ppo = ef.map((v, i) => (es[i] !== 0 ? ((v - es[i]) / es[i]) * 100 : 0));
      return { meta, lines: [{ label: 'PPO', values: ppo, color: meta.color }, { label: 'Sig', values: ema(ppo, 9), color: '#38BDF8' }], zeroLine: true };
    }
    case 'fisher': {
      const len = Math.max(3, Math.round(p('period', 9)));
      const hh = highest(highs, len), ll = lowest(lows, len);
      const out = new Array(n).fill(0);
      let val = 0;
      for (let i = 1; i < n; i++) {
        const raw = hh[i] > ll[i] ? 0.66 * ((tp[i] - ll[i]) / (hh[i] - ll[i]) - 0.5) + 0.67 * val : 0;
        val = Math.max(-0.999, Math.min(0.999, raw));
        out[i] = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * out[i - 1];
      }
      return { meta, lines: [{ label: 'Fisher', values: out, color: meta.color }], zeroLine: true, refLines: [-1.5, 1.5] };
    }
    case 'connors_rsi': {
      const r3 = rsiSeries(closes, 3);
      const r2 = rsiSeries(closes.map((c, i) => (i > 0 ? Math.sign(c - closes[i - 1]) : 0)), 2);
      const crsi = r3.map((v, i) => (v * 2 + r2[i]) / 3);
      return { meta, lines: [{ label: 'CRSI', values: crsi, color: meta.color }], fixedRange: [0, 100], refLines: [15, 85] };
    }
    case 'tsi': {
      const chg = closes.map((c, i) => (i > 0 ? c - closes[i - 1] : 0));
      const d1 = ema(ema(chg, 25), 13);
      const d2 = ema(ema(chg.map(Math.abs), 25), 13);
      const tsi = d1.map((v, i) => (d2[i] > 0 ? (v / d2[i]) * 100 : 0));
      return { meta, lines: [{ label: 'TSI', values: tsi, color: meta.color }, { label: 'Sig', values: ema(tsi, 7), color: '#F59E0B' }], zeroLine: true };
    }
    case 'rvi': {
      const len = Math.max(2, Math.round(p('period', 10)));
      const num = sma(closes.map((c, i) => c - opens[i]), len);
      const den = sma(highs.map((h, i) => Math.max(1e-6, h - lows[i])), len);
      const rvi = num.map((v, i) => (den[i] > 0 ? v / den[i] : 0));
      return { meta, lines: [{ label: 'RVI', values: rvi, color: meta.color }, { label: 'Sig', values: sma(rvi, 4), color: '#F6465D' }], zeroLine: true };
    }
    case 'bop':
      return { meta, lines: [{ label: 'BOP', values: sma(closes.map((c, i) => (highs[i] > lows[i] ? (c - opens[i]) / (highs[i] - lows[i]) : 0)), p('period', 14)), color: meta.color }], fixedRange: [-1, 1], zeroLine: true };

    // ─── Volatility ──────────────────────────────────────────────────────
    case 'bb': {
      const len = p('period', 20), mult = p('mult', 2);
      const m = sma(closes, len), sd = stdev(closes, len);
      const up = m.map((v, i) => v + mult * sd[i]), dn = m.map((v, i) => v - mult * sd[i]);
      return { meta, lines: [{ label: 'BB Mid', values: m, color: '#94A3B8', lineWidth: 1, dashed: true }, { label: 'BB Up', values: up, color: meta.color, lineWidth: 1.1 }, { label: 'BB Low', values: dn, color: meta.color, lineWidth: 1.1 }], fillBand: { upper: up, lower: dn, color: 'rgba(56,189,248,0.06)' } };
    }
    case 'bb_width': {
      const len = p('period', 20);
      const m = sma(closes, len), sd = stdev(closes, len);
      return { meta, lines: [{ label: 'BBW%', values: m.map((v, i) => (v > 0 ? ((4 * sd[i]) / v) * 100 : 0)), color: meta.color }] };
    }
    case 'bb_pctb': {
      const len = p('period', 20);
      const m = sma(closes, len), sd = stdev(closes, len);
      return { meta, lines: [{ label: '%B', values: closes.map((c, i) => (sd[i] > 0 ? (c - (m[i] - 2 * sd[i])) / (4 * sd[i]) : 0.5)), color: meta.color }], refLines: [0, 0.5, 1] };
    }
    case 'keltner': {
      const len = p('period', 20), mult = p('mult', 1.5);
      const m = ema(closes, len), atr = rma(tr, len);
      const up = m.map((v, i) => v + mult * atr[i]), dn = m.map((v, i) => v - mult * atr[i]);
      return { meta, lines: [{ label: 'KC Up', values: up, color: meta.color, lineWidth: 1.1 }, { label: 'KC Low', values: dn, color: meta.color, lineWidth: 1.1 }], fillBand: { upper: up, lower: dn, color: 'rgba(245,158,11,0.06)' } };
    }
    case 'donchian': {
      const len = p('period', 20);
      const up = highest(highs, len), dn = lowest(lows, len);
      return { meta, lines: [{ label: 'DC High', values: up, color: meta.color, lineWidth: 1.1 }, { label: 'DC Low', values: dn, color: meta.color, lineWidth: 1.1 }], fillBand: { upper: up, lower: dn, color: 'rgba(34,211,238,0.05)' } };
    }
    case 'atr': return { meta, lines: [{ label: `ATR ${p('period', 14)}`, values: rma(tr, p('period', 14)), color: meta.color }] };
    case 'natr': return { meta, lines: [{ label: `NATR%`, values: rma(tr, p('period', 14)).map((v, i) => (closes[i] > 0 ? (v / closes[i]) * 100 : 0)), color: meta.color }] };
    case 'hv': {
      const len = Math.max(5, Math.round(p('period', 20)));
      const lr = closes.map((c, i) => (i > 0 && closes[i - 1] > 0 ? Math.log(c / closes[i - 1]) : 0));
      return { meta, lines: [{ label: 'HV%', values: stdev(lr, len).map((v) => v * Math.sqrt(252) * 100), color: meta.color }] };
    }
    case 'chaikin_vol': {
      const e = ema(highs.map((h, i) => h - lows[i]), p('period', 10));
      const len = Math.max(2, Math.round(p('period', 10)));
      return { meta, lines: [{ label: 'CVOL%', values: e.map((v, i) => (i >= len && e[i - len] > 0 ? ((v - e[i - len]) / e[i - len]) * 100 : 0)), color: meta.color }], zeroLine: true };
    }
    case 'ulcer': {
      const len = Math.max(3, Math.round(p('period', 14)));
      const hh = highest(closes, len);
      const ddSq = closes.map((c, i) => (hh[i] > 0 ? (((c - hh[i]) / hh[i]) * 100) ** 2 : 0));
      return { meta, lines: [{ label: 'UI', values: sma(ddSq, len).map((v) => Math.sqrt(Math.max(0, v))), color: meta.color }] };
    }
    case 'squeeze': {
      const len = Math.round(p('period', 20));
      const mom = linRegValue(closes.map((c, i) => c - (highest(highs, len)[i] + lowest(lows, len)[i]) / 2), len);
      return { meta, lines: [], histogram: { values: mom.map((v) => (Number.isFinite(v) ? v : 0)), posColor: '#0ECB81', negColor: '#F6465D' }, zeroLine: true };
    }
    case 'chandelier': {
      const len = Math.round(p('period', 22)), mult = p('mult', 3);
      const atr = rma(tr, len);
      return { meta, lines: [{ label: 'Long Exit', values: highest(highs, len).map((h, i) => h - mult * atr[i]), color: '#0ECB81', dashed: true }, { label: 'Short Exit', values: lowest(lows, len).map((l, i) => l + mult * atr[i]), color: '#F6465D', dashed: true }] };
    }

    // ─── Volume & Structure ──────────────────────────────────────────────
    case 'obv': {
      const out = [0];
      for (let i = 1; i < n; i++) out.push(out[i - 1] + (closes[i] > closes[i - 1] ? vols[i] : closes[i] < closes[i - 1] ? -vols[i] : 0));
      return { meta, lines: [{ label: 'OBV', values: out, color: meta.color }] };
    }
    case 'mfi': {
      const len = Math.max(2, Math.round(p('period', 14)));
      const out = new Array(n).fill(50);
      for (let i = len; i < n; i++) {
        let pos = 0, neg = 0;
        for (let j = i - len + 1; j <= i; j++) {
          const mf = tp[j] * vols[j];
          if (tp[j] >= tp[j - 1]) pos += mf; else neg += mf;
        }
        out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
      }
      return { meta, lines: [{ label: 'MFI', values: out, color: meta.color }], fixedRange: [0, 100], refLines: [20, 80] };
    }
    case 'cmf': {
      const len = Math.max(2, Math.round(p('period', 20)));
      const mfv = closes.map((c, i) => (highs[i] > lows[i] ? (((c - lows[i]) - (highs[i] - c)) / (highs[i] - lows[i])) * vols[i] : 0));
      const out = closes.map((_, i) => {
        let a = 0, b = 0;
        for (let j = Math.max(0, i - len + 1); j <= i; j++) { a += mfv[j]; b += vols[j]; }
        return b > 0 ? a / b : 0;
      });
      return { meta, lines: [{ label: 'CMF', values: out, color: meta.color }], fixedRange: [-1, 1], zeroLine: true };
    }
    case 'adl': {
      const out: number[] = [];
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const mfm = highs[i] > lows[i] ? ((closes[i] - lows[i]) - (highs[i] - closes[i])) / (highs[i] - lows[i]) : 0;
        acc += mfm * vols[i];
        out.push(acc);
      }
      return { meta, lines: [{ label: 'A/D', values: out, color: meta.color }] };
    }
    case 'vwap_ind': {
      const mult = p('mult', 1.5);
      let pv = 0, v = 0, pv2 = 0;
      const mid: number[] = [], up: number[] = [], dn: number[] = [];
      for (let i = 0; i < n; i++) {
        pv += tp[i] * vols[i]; v += vols[i]; pv2 += tp[i] * tp[i] * vols[i];
        const m = v > 0 ? pv / v : tp[i];
        const sd = v > 0 ? Math.sqrt(Math.max(0, pv2 / v - m * m)) : 0;
        mid.push(m); up.push(m + mult * sd); dn.push(m - mult * sd);
      }
      return { meta, lines: [{ label: 'VWAP', values: mid, color: meta.color, lineWidth: 1.5 }, { label: '+σ', values: up, color: '#38BDF8', dashed: true }, { label: '-σ', values: dn, color: '#38BDF8', dashed: true }] };
    }
    case 'cvd_ind': {
      const out: number[] = [];
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const rng = Math.max(1e-6, highs[i] - lows[i]);
        const delta = vols[i] * ((2 * closes[i] - lows[i] - highs[i]) / rng);
        acc += delta;
        out.push(acc);
      }
      return { meta, lines: [{ label: 'CVD', values: out, color: meta.color }], zeroLine: true };
    }
    case 'vol_osc': {
      const ef = ema(vols, p('fast', 5)), es = ema(vols, p('slow', 10));
      return { meta, lines: [{ label: 'VOSC%', values: ef.map((v, i) => (es[i] > 0 ? ((v - es[i]) / es[i]) * 100 : 0)), color: meta.color }], zeroLine: true };
    }
    case 'rvol': {
      const m = sma(vols, p('period', 20));
      return { meta, lines: [{ label: 'RVOL', values: vols.map((v, i) => (m[i] > 0 ? v / m[i] : 1)), color: meta.color }], refLines: [1, 2] };
    }
    case 'force_index':
      return { meta, lines: [{ label: 'EFI', values: ema(closes.map((c, i) => (i > 0 ? (c - closes[i - 1]) * vols[i] : 0)), p('period', 13)), color: meta.color }], zeroLine: true };
    case 'pvt': {
      const out = [0];
      for (let i = 1; i < n; i++) out.push(out[i - 1] + (closes[i - 1] > 0 ? ((closes[i] - closes[i - 1]) / closes[i - 1]) * vols[i] : 0));
      return { meta, lines: [{ label: 'PVT', values: out, color: meta.color }] };
    }
    case 'eom': {
      const raw = candles.map((c, i) => {
        if (i === 0) return 0;
        const dm = (c.high + c.low) / 2 - (highs[i - 1] + lows[i - 1]) / 2;
        const br = vols[i] > 0 && c.high > c.low ? vols[i] / 10000 / (c.high - c.low) : 1;
        return br > 0 ? dm / br : 0;
      });
      return { meta, lines: [{ label: 'EOM', values: sma(raw, p('period', 14)), color: meta.color }], zeroLine: true };
    }
    case 'klinger': {
      const vf = candles.map((c, i) => (i > 0 ? (tp[i] >= tp[i - 1] ? vols[i] : -vols[i]) * Math.abs(c.high - c.low) : 0));
      const kvo = ema(vf, 34).map((v, i) => v - ema(vf, 55)[i]);
      return { meta, lines: [{ label: 'KVO', values: kvo, color: meta.color }, { label: 'Sig', values: ema(kvo, 13), color: '#38BDF8' }], zeroLine: true };
    }
    case 'vrvp_poc': {
      const bins = Math.max(8, Math.round(p('bins', 24)));
      const lo = Math.min(...lows), hi = Math.max(...highs);
      const step = Math.max(1e-6, (hi - lo) / bins);
      const hist = new Array(bins).fill(0);
      for (const c of candles) {
        const b = Math.min(bins - 1, Math.max(0, Math.floor(((c.high + c.low + c.close) / 3 - lo) / step)));
        hist[b] += c.volume;
      }
      let pocBin = 0;
      for (let i = 1; i < bins; i++) if (hist[i] > hist[pocBin]) pocBin = i;
      const totalV = hist.reduce((a, b) => a + b, 0);
      let acc = hist[pocBin], loB = pocBin, hiB = pocBin;
      while (acc < totalV * 0.7 && (loB > 0 || hiB < bins - 1)) {
        const upV = hiB < bins - 1 ? hist[hiB + 1] : -1;
        const dnV = loB > 0 ? hist[loB - 1] : -1;
        if (upV >= dnV && hiB < bins - 1) { hiB++; acc += hist[hiB]; }
        else if (loB > 0) { loB--; acc += hist[loB]; }
        else break;
      }
      const poc = lo + (pocBin + 0.5) * step;
      const vah = lo + (hiB + 1) * step;
      const val = lo + loB * step;
      return {
        meta,
        lines: [
          { label: 'POC', values: new Array(n).fill(poc), color: '#FBBF24', lineWidth: 1.5 },
          { label: 'VAH', values: new Array(n).fill(vah), color: '#38BDF8', dashed: true },
          { label: 'VAL', values: new Array(n).fill(val), color: '#38BDF8', dashed: true },
        ],
      };
    }
    case 'pivot_cam': {
      const look = Math.min(n, 48);
      const slice = candles.slice(n - look);
      const h = Math.max(...slice.map((c) => c.high));
      const l = Math.min(...slice.map((c) => c.low));
      const cl = slice[slice.length - 1].close;
      const rng = h - l;
      return {
        meta,
        lines: [
          { label: 'R4', values: new Array(n).fill(cl + rng * 1.1 / 2), color: '#F6465D', dashed: true },
          { label: 'R3', values: new Array(n).fill(cl + rng * 1.1 / 4), color: '#FB7185', dashed: true },
          { label: 'S3', values: new Array(n).fill(cl - rng * 1.1 / 4), color: '#34D399', dashed: true },
          { label: 'S4', values: new Array(n).fill(cl - rng * 1.1 / 2), color: '#0ECB81', dashed: true },
        ],
      };
    }
    default:
      return null;
  }
}
