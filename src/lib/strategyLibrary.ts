import type { Candle, InstrumentSpec } from '../types/trading';

export type StrategyCategory =
  | 'Trend'
  | 'Mean Reversion'
  | 'Volatility & Breakout'
  | 'Momentum'
  | 'SMC & Structure'
  | 'Regime & Meta';

export interface StrategyDefinition {
  id: string;
  name: string;
  category: StrategyCategory;
  description: string;
  signalFn: (candles: Candle[], i: number) => 'long' | 'short' | 'flat';
}

export interface StrategyBacktestRow {
  id: string;
  name: string;
  category: StrategyCategory;
  description: string;
  trades: number;
  winRate: number;
  profitFactor: number;
  netPnl: number;
  returnPct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  avgR: number;
  passedProp: boolean;
}

export interface MonteCarloSummary {
  runs: number;
  medianFinalEquity: number;
  p5FinalEquity: number;
  p95FinalEquity: number;
  medianMaxDdPct: number;
  p95MaxDdPct: number;
  ruinProbabilityPct: number;
  passProbabilityPct: number;
}

// Fast bar helpers (zero look-ahead — strictly reads <= i)
const avgClose = (c: Candle[], i: number, len: number) => {
  const s = Math.max(0, i - len + 1);
  let sum = 0;
  for (let j = s; j <= i; j++) sum += c[j].close;
  return sum / (i - s + 1);
};
const hiRange = (c: Candle[], i: number, len: number) => {
  const s = Math.max(0, i - len);
  let m = -Infinity;
  for (let j = s; j < i; j++) if (c[j].high > m) m = c[j].high;
  return m;
};
const loRange = (c: Candle[], i: number, len: number) => {
  const s = Math.max(0, i - len);
  let m = Infinity;
  for (let j = s; j < i; j++) if (c[j].low < m) m = c[j].low;
  return m;
};
const barRsi = (c: Candle[], i: number, len = 14) => {
  const s = Math.max(1, i - len + 1);
  let g = 0, l = 0;
  for (let j = s; j <= i; j++) {
    const d = c[j].close - c[j - 1].close;
    if (d > 0) g += d; else l -= d;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
};
const barStd = (c: Candle[], i: number, len = 20) => {
  const m = avgClose(c, i, len);
  const s = Math.max(0, i - len + 1);
  let sq = 0;
  for (let j = s; j <= i; j++) sq += (c[j].close - m) ** 2;
  return Math.sqrt(sq / (i - s + 1));
};
const barAvgVol = (c: Candle[], i: number, len = 20) => {
  const s = Math.max(0, i - len + 1);
  let sum = 0;
  for (let j = s; j <= i; j++) sum += c[j].volume;
  return sum / (i - s + 1);
};
const barVwap = (c: Candle[], i: number, len = 24) => {
  const s = Math.max(0, i - len + 1);
  let pv = 0;
  let v = 0;
  for (let j = s; j <= i; j++) {
    const tp = (c[j].high + c[j].low + c[j].close) / 3;
    pv += tp * c[j].volume;
    v += c[j].volume;
  }
  return v > 0 ? pv / v : c[i].close;
};

/** 44 Pluggable Institutional Quant Strategies */
export const STRATEGY_LIBRARY: StrategyDefinition[] = [
  // Trend (10)
  { id: 'ema-cross-9-21', name: 'EMA 9/21 Crossover', category: 'Trend', description: 'Classic fast/slow EMA trend flip.', signalFn: (c, i) => (i < 22 ? 'flat' : avgClose(c, i, 9) > avgClose(c, i, 21) && avgClose(c, i - 1, 9) <= avgClose(c, i - 1, 21) ? 'long' : avgClose(c, i, 9) < avgClose(c, i, 21) && avgClose(c, i - 1, 9) >= avgClose(c, i - 1, 21) ? 'short' : 'flat') },
  { id: 'sma-20-50', name: 'Golden/Death SMA 20/50', category: 'Trend', description: 'Institutional MA trend cross.', signalFn: (c, i) => (i < 52 ? 'flat' : avgClose(c, i, 20) > avgClose(c, i, 50) && avgClose(c, i - 1, 20) <= avgClose(c, i - 1, 50) ? 'long' : avgClose(c, i, 20) < avgClose(c, i, 50) && avgClose(c, i - 1, 20) >= avgClose(c, i - 1, 50) ? 'short' : 'flat') },
  { id: 'triple-ma-stack', name: 'Triple MA Ribbon (8/21/55)', category: 'Trend', description: 'Enters when all 3 MAs align in order.', signalFn: (c, i) => (i < 56 ? 'flat' : avgClose(c, i, 8) > avgClose(c, i, 21) && avgClose(c, i, 21) > avgClose(c, i, 55) && c[i].close > c[i - 1].close ? 'long' : avgClose(c, i, 8) < avgClose(c, i, 21) && avgClose(c, i, 21) < avgClose(c, i, 55) && c[i].close < c[i - 1].close ? 'short' : 'flat') },
  { id: 'supertrend-flip', name: 'Supertrend ATR Flip', category: 'Trend', description: 'ATR band trend reversal follower.', signalFn: (c, i) => { if (i < 15) return 'flat'; const mid = (c[i].high + c[i].low) / 2; const atr = c[i].atr || (c[i].high - c[i].low); return c[i].close > mid + atr * 0.65 && c[i - 1].close <= avgClose(c, i - 1, 10) ? 'long' : c[i].close < mid - atr * 0.65 && c[i - 1].close >= avgClose(c, i - 1, 10) ? 'short' : 'flat'; } },
  { id: 'vwap-trend-pullback', name: 'VWAP Pullback Continuation', category: 'Trend', description: 'Buys dips back into rising VWAP.', signalFn: (c, i) => { if (i < 20) return 'flat'; const vw = barVwap(c, i); return c[i].close > vw && c[i].low <= vw * 1.001 && avgClose(c, i, 10) > avgClose(c, i - 5, 10) ? 'long' : c[i].close < vw && c[i].high >= vw * 0.999 && avgClose(c, i, 10) < avgClose(c, i - 5, 10) ? 'short' : 'flat'; } },
  { id: 'hull-slope', name: 'Fast MA Slope Thrust', category: 'Trend', description: 'Rides sharp acceleration of 12-bar mean.', signalFn: (c, i) => (i < 16 ? 'flat' : avgClose(c, i, 12) > avgClose(c, i - 2, 12) && c[i].close > avgClose(c, i, 12) && c[i - 1].close <= avgClose(c, i - 1, 12) ? 'long' : avgClose(c, i, 12) < avgClose(c, i - 2, 12) && c[i].close < avgClose(c, i, 12) && c[i - 1].close >= avgClose(c, i - 1, 12) ? 'short' : 'flat') },
  { id: 'ichimoku-tk', name: 'Ichimoku Tenkan/Kijun Cross', category: 'Trend', description: '9/26 midpoint cross trend engine.', signalFn: (c, i) => { if (i < 27) return 'flat'; const t = (hiRange(c, i, 9) + loRange(c, i, 9)) / 2; const k = (hiRange(c, i, 26) + loRange(c, i, 26)) / 2; return c[i].close > k && t > k && c[i - 1].close <= k ? 'long' : c[i].close < k && t < k && c[i - 1].close >= k ? 'short' : 'flat'; } },
  { id: 'tsmom-20', name: 'Time-Series Momentum (TSMOM)', category: 'Trend', description: 'Moskowitz-style 20-bar directional return.', signalFn: (c, i) => (i < 22 ? 'flat' : c[i].close > c[i - 20].close * 1.004 && c[i].close > avgClose(c, i, 20) ? 'long' : c[i].close < c[i - 20].close * 0.996 && c[i].close < avgClose(c, i, 20) ? 'short' : 'flat') },
  { id: 'adx-trend-rider', name: 'ADX Strong Trend Rider', category: 'Trend', description: 'Trades pullbacks only in directional bars.', signalFn: (c, i) => { if (i < 20) return 'flat'; const disp = Math.abs(c[i].close - c[i - 14].close); let path = 0; for (let j = i - 13; j <= i; j++) path += Math.abs(c[j].close - c[j - 1].close); const er = path > 0 ? disp / path : 0; if (er < 0.35) return 'flat'; return c[i].close > c[i - 14].close && c[i].close > c[i].open ? 'long' : c[i].close < c[i - 14].close && c[i].close < c[i].open ? 'short' : 'flat'; } },
  { id: 'chandelier-trend', name: 'Chandelier Trailing Entry', category: 'Trend', description: 'Enters when price reclaims ATR trail.', signalFn: (c, i) => { if (i < 22) return 'flat'; const hh = hiRange(c, i, 20); const ll = loRange(c, i, 20); const atr = c[i].atr || 1; return c[i].close > ll + atr * 2.5 && c[i - 1].close <= ll + atr * 2.5 ? 'long' : c[i].close < hh - atr * 2.5 && c[i - 1].close >= hh - atr * 2.5 ? 'short' : 'flat'; } },

  // Mean Reversion & Stat-Arb (9)
  { id: 'rsi-2-connors', name: 'Connors RSI(2) Snapback', category: 'Mean Reversion', description: 'Fades extreme 2-bar RSI dips/spikes.', signalFn: (c, i) => (i < 20 ? 'flat' : barRsi(c, i, 2) < 12 ? 'long' : barRsi(c, i, 2) > 88 ? 'short' : 'flat') },
  { id: 'rsi-14-rev', name: 'RSI(14) 30/70 Reversal', category: 'Mean Reversion', description: 'Classic oversold/overbought reversal.', signalFn: (c, i) => (i < 16 ? 'flat' : barRsi(c, i, 14) < 32 && c[i].close > c[i].open ? 'long' : barRsi(c, i, 14) > 68 && c[i].close < c[i].open ? 'short' : 'flat') },
  { id: 'bb-fade', name: 'Bollinger 2σ Fade', category: 'Mean Reversion', description: 'Mean-reverts touches outside 2σ band.', signalFn: (c, i) => { if (i < 22) return 'flat'; const m = avgClose(c, i, 20); const sd = barStd(c, i, 20); return c[i].close < m - 2 * sd ? 'long' : c[i].close > m + 2 * sd ? 'short' : 'flat'; } },
  { id: 'zscore-20', name: 'Z-Score ±2.0 Stat-Arb', category: 'Mean Reversion', description: 'Statistical fade when z-score exceeds ±2.', signalFn: (c, i) => { if (i < 22) return 'flat'; const sd = Math.max(1e-6, barStd(c, i, 20)); const z = (c[i].close - avgClose(c, i, 20)) / sd; return z < -1.9 ? 'long' : z > 1.9 ? 'short' : 'flat'; } },
  { id: 'vwap-band-rev', name: 'VWAP Deviation Fade', category: 'Mean Reversion', description: 'Fades stretch away from session VWAP.', signalFn: (c, i) => { if (i < 20) return 'flat'; const vw = barVwap(c, i); const atr = c[i].atr || (c[i].high - c[i].low); return c[i].close < vw - atr * 2.1 ? 'long' : c[i].close > vw + atr * 2.1 ? 'short' : 'flat'; } },
  { id: 'keltner-fade', name: 'Keltner Band Reversion', category: 'Mean Reversion', description: 'Fades extreme ATR channel overshoots.', signalFn: (c, i) => { if (i < 20) return 'flat'; const m = avgClose(c, i, 20); const atr = c[i].atr || 1; return c[i].low < m - atr * 2.2 && c[i].close > c[i].open ? 'long' : c[i].high > m + atr * 2.2 && c[i].close < c[i].open ? 'short' : 'flat'; } },
  { id: 'ibs-reversion', name: 'Internal Bar Strength (IBS)', category: 'Mean Reversion', description: 'Buys closes in bottom 15% of bar range.', signalFn: (c, i) => { if (i < 10) return 'flat'; const rng = c[i].high - c[i].low; if (rng <= 0) return 'flat'; const ibs = (c[i].close - c[i].low) / rng; return ibs < 0.14 ? 'long' : ibs > 0.86 ? 'short' : 'flat'; } },
  { id: '3-day-exhaustion', name: '3-Bar Exhaustion Fade', category: 'Mean Reversion', description: 'Fades 3 consecutive stretched same-side bars.', signalFn: (c, i) => (i < 5 ? 'flat' : c[i].close < c[i].open && c[i - 1].close < c[i - 1].open && c[i - 2].close < c[i - 2].open && c[i].close < avgClose(c, i, 10) ? 'long' : c[i].close > c[i].open && c[i - 1].close > c[i - 1].open && c[i - 2].close > c[i - 2].open && c[i].close > avgClose(c, i, 10) ? 'short' : 'flat') },
  { id: 'pinbar-reversion', name: 'Wick Rejection Pin-Bar', category: 'Mean Reversion', description: 'Fades long rejection wicks at extremes.', signalFn: (c, i) => { if (i < 10) return 'flat'; const body = Math.abs(c[i].close - c[i].open); const up = c[i].high - Math.max(c[i].open, c[i].close); const dn = Math.min(c[i].open, c[i].close) - c[i].low; return dn > body * 2.2 && dn > up * 1.5 ? 'long' : up > body * 2.2 && up > dn * 1.5 ? 'short' : 'flat'; } },

  // Volatility & Breakout (8)
  { id: 'turtle-20', name: 'Turtle Donchian 20', category: 'Volatility & Breakout', description: 'Classic 20-bar channel breakout.', signalFn: (c, i) => (i < 22 ? 'flat' : c[i].close > hiRange(c, i, 20) ? 'long' : c[i].close < loRange(c, i, 20) ? 'short' : 'flat') },
  { id: 'turtle-55', name: 'Turtle Donchian 55', category: 'Volatility & Breakout', description: 'Slow macro breakout filter.', signalFn: (c, i) => (i < 56 ? 'flat' : c[i].close > hiRange(c, i, 55) ? 'long' : c[i].close < loRange(c, i, 55) ? 'short' : 'flat') },
  { id: 'orb-breakout', name: 'Opening Range Breakout (ORB)', category: 'Volatility & Breakout', description: 'Trades expansion past opening range.', signalFn: (c, i) => { if (i < 12) return 'flat'; const h = hiRange(c, i, 8); const l = loRange(c, i, 8); return c[i].close > h && c[i].volume > barAvgVol(c, i, 15) ? 'long' : c[i].close < l && c[i].volume > barAvgVol(c, i, 15) ? 'short' : 'flat'; } },
  { id: 'ttm-squeeze', name: 'TTM Squeeze Expansion', category: 'Volatility & Breakout', description: 'Fires when tight BB expands out of KC.', signalFn: (c, i) => { if (i < 22) return 'flat'; const sd = barStd(c, i, 20); const atr = c[i].atr || 1; return sd * 2 < atr * 1.5 && c[i].close > avgClose(c, i, 20) && c[i].close > c[i - 1].close ? 'long' : sd * 2 < atr * 1.5 && c[i].close < avgClose(c, i, 20) && c[i].close < c[i - 1].close ? 'short' : 'flat'; } },
  { id: 'nr7-breakout', name: 'NR7 Coil Breakout', category: 'Volatility & Breakout', description: 'Enters expansion after narrowest 7-bar range.', signalFn: (c, i) => { if (i < 10) return 'flat'; const prevRng = c[i - 1].high - c[i - 1].low; let minR = Infinity; for (let j = i - 7; j < i - 1; j++) minR = Math.min(minR, c[j].high - c[j].low); if (prevRng > minR) return 'flat'; return c[i].close > c[i - 1].high ? 'long' : c[i].close < c[i - 1].low ? 'short' : 'flat'; } },
  { id: 'inside-bar-bo', name: 'Inside Bar Breakout', category: 'Volatility & Breakout', description: 'Mother-bar high/low expansion play.', signalFn: (c, i) => (i < 5 ? 'flat' : c[i - 1].high <= c[i - 2].high && c[i - 1].low >= c[i - 2].low ? (c[i].close > c[i - 1].high ? 'long' : c[i].close < c[i - 1].low ? 'short' : 'flat') : 'flat') },
  { id: 'atr-thrust', name: 'ATR Volatility Thrust', category: 'Volatility & Breakout', description: 'Trades 1.8× ATR directional expansion bars.', signalFn: (c, i) => { if (i < 15) return 'flat'; const atr = c[i].atr || 1; const body = c[i].close - c[i].open; return body > atr * 1.4 ? 'long' : body < -atr * 1.4 ? 'short' : 'flat'; } },
  { id: 'london-ny-pop', name: 'Session High/Low Breakout', category: 'Volatility & Breakout', description: 'Momentum break of rolling 16-bar extreme.', signalFn: (c, i) => (i < 18 ? 'flat' : c[i].close > hiRange(c, i, 16) && c[i].close > c[i].open ? 'long' : c[i].close < loRange(c, i, 16) && c[i].close < c[i].open ? 'short' : 'flat') },

  // Momentum (6)
  { id: 'macd-cross', name: 'MACD Momentum Impulse', category: 'Momentum', description: 'Fast/slow spread acceleration cross.', signalFn: (c, i) => { if (i < 30) return 'flat'; const m = avgClose(c, i, 12) - avgClose(c, i, 26); const pm = avgClose(c, i - 1, 12) - avgClose(c, i - 1, 26); return m > 0 && pm <= 0 ? 'long' : m < 0 && pm >= 0 ? 'short' : 'flat'; } },
  { id: 'roc-burst', name: 'ROC(10) Momentum Burst', category: 'Momentum', description: 'Chases high-velocity 10-bar bursts.', signalFn: (c, i) => { if (i < 12) return 'flat'; const r = (c[i].close - c[i - 10].close) / Math.max(1e-6, c[i - 10].close); return r > 0.008 ? 'long' : r < -0.008 ? 'short' : 'flat'; } },
  { id: 'stoch-turn', name: 'Stochastic K/D Turn', category: 'Momentum', description: 'Turns out of extreme 20/80 range.', signalFn: (c, i) => { if (i < 16) return 'flat'; const hh = hiRange(c, i, 14); const ll = loRange(c, i, 14); const k = hh > ll ? ((c[i].close - ll) / (hh - ll)) * 100 : 50; return k < 22 && c[i].close > c[i].open ? 'long' : k > 78 && c[i].close < c[i].open ? 'short' : 'flat'; } },
  { id: 'vol-spike-mom', name: 'Volume Spike Momentum', category: 'Momentum', description: 'Joins 1.6× volume directional breakouts.', signalFn: (c, i) => (i < 22 ? 'flat' : c[i].volume > barAvgVol(c, i, 20) * 1.6 ? (c[i].close > c[i].open ? 'long' : 'short') : 'flat') },
  { id: 'cci-break', name: 'CCI ±100 Thrust', category: 'Momentum', description: 'Rides statistical breakout above +100.', signalFn: (c, i) => { if (i < 22) return 'flat'; const m = avgClose(c, i, 20); const sd = Math.max(1e-6, barStd(c, i, 20)); const z = (c[i].close - m) / sd; return z > 1.1 && c[i - 1].close <= m ? 'long' : z < -1.1 && c[i - 1].close >= m ? 'short' : 'flat'; } },
  { id: 'bop-pressure', name: 'Balance of Power Surge', category: 'Momentum', description: 'Close-open conviction dominating full bar.', signalFn: (c, i) => { if (i < 5) return 'flat'; const rng = c[i].high - c[i].low; if (rng <= 0) return 'flat'; const bop = (c[i].close - c[i].open) / rng; return bop > 0.78 ? 'long' : bop < -0.78 ? 'short' : 'flat'; } },

  // SMC, Orderflow & Structure (7)
  { id: 'smc-fvg-retest', name: 'Fair Value Gap (FVG) Retest', category: 'SMC & Structure', description: 'Trades imbalances left by displacement bars.', signalFn: (c, i) => (i < 4 ? 'flat' : c[i].low > c[i - 2].high && c[i].close > c[i].open ? 'long' : c[i].high < c[i - 2].low && c[i].close < c[i].open ? 'short' : 'flat') },
  { id: 'smc-liq-sweep', name: 'Liquidity Sweep & Reclaim', category: 'SMC & Structure', description: 'Fades stop hunts below/above 12-bar levels.', signalFn: (c, i) => (i < 15 ? 'flat' : c[i].low < loRange(c, i, 12) && c[i].close > loRange(c, i, 12) ? 'long' : c[i].high > hiRange(c, i, 12) && c[i].close < hiRange(c, i, 12) ? 'short' : 'flat') },
  { id: 'smc-ob-flip', name: 'Order Block Impulse Flip', category: 'SMC & Structure', description: 'Reverses into engulfing displacement blocks.', signalFn: (c, i) => (i < 4 ? 'flat' : c[i - 1].close < c[i - 1].open && c[i].close > c[i - 1].high ? 'long' : c[i - 1].close > c[i - 1].open && c[i].close < c[i - 1].low ? 'short' : 'flat') },
  { id: 'cvd-delta-follow', name: 'Proxy CVD Delta Follow', category: 'SMC & Structure', description: 'Follows strong signed volume delta bars.', signalFn: (c, i) => { if (i < 10) return 'flat'; const rng = Math.max(1e-6, c[i].high - c[i].low); const delta = (2 * c[i].close - c[i].high - c[i].low) / rng; return delta > 0.7 && c[i].volume > barAvgVol(c, i, 15) * 1.1 ? 'long' : delta < -0.7 && c[i].volume > barAvgVol(c, i, 15) * 1.1 ? 'short' : 'flat'; } },
  { id: 'absorption-fade', name: 'Volume Absorption Fade', category: 'SMC & Structure', description: 'Fades heavy volume bars that fail to move.', signalFn: (c, i) => { if (i < 18) return 'flat'; const rng = c[i].high - c[i].low; const atr = c[i].atr || rng; if (c[i].volume < barAvgVol(c, i, 18) * 1.6 || rng > atr * 0.75) return 'flat'; return c[i].close < avgClose(c, i, 12) ? 'long' : 'short'; } },
  { id: 'bos-continuation', name: 'Break of Structure (BOS)', category: 'SMC & Structure', description: 'Joins decisive swing-high/low breaks.', signalFn: (c, i) => (i < 14 ? 'flat' : c[i].close > hiRange(c, i, 10) && c[i].close > c[i - 1].high ? 'long' : c[i].close < loRange(c, i, 10) && c[i].close < c[i - 1].low ? 'short' : 'flat') },
  { id: 'gann-50-retest', name: 'Gann 50% Equilibrium Retest', category: 'SMC & Structure', description: 'Trades bounces around 30-bar midpoint.', signalFn: (c, i) => { if (i < 32) return 'flat'; const mid = (hiRange(c, i, 30) + loRange(c, i, 30)) / 2; return c[i].low <= mid && c[i].close > mid && c[i].close > c[i].open ? 'long' : c[i].high >= mid && c[i].close < mid && c[i].close < c[i].open ? 'short' : 'flat'; } },

  // Regime, Econophysics & AI Meta (4)
  { id: 'regime-adaptive', name: 'Regime-Adaptive (Trend/MR Switch)', category: 'Regime & Meta', description: 'Switches trend vs reversion by efficiency ratio.', signalFn: (c, i) => { if (i < 22) return 'flat'; const disp = Math.abs(c[i].close - c[i - 15].close); let path = 0; for (let j = i - 14; j <= i; j++) path += Math.abs(c[j].close - c[j - 1].close); const er = path > 0 ? disp / path : 0; if (er > 0.38) return c[i].close > avgClose(c, i, 12) ? 'long' : 'short'; const r = barRsi(c, i, 10); return r < 34 ? 'long' : r > 66 ? 'short' : 'flat'; } },
  { id: 'multi-vote-meta', name: '3-Factor Quant Confluence Meta', category: 'Regime & Meta', description: 'Requires MA + VWAP + RSI alignment.', signalFn: (c, i) => { if (i < 22) return 'flat'; const vw = barVwap(c, i); const s = (c[i].close > avgClose(c, i, 20) ? 1 : -1) + (c[i].close > vw ? 1 : -1) + (barRsi(c, i, 14) > 54 ? 1 : barRsi(c, i, 14) < 46 ? -1 : 0); return s >= 3 ? 'long' : s <= -3 ? 'short' : 'flat'; } },
  { id: 'entropy-breakout', name: 'Low-Noise Breakout Filter', category: 'Regime & Meta', description: 'Trades breakouts only during clean persistence.', signalFn: (c, i) => { if (i < 22) return 'flat'; let ups = 0; for (let j = i - 9; j <= i; j++) if (c[j].close > c[j - 1].close) ups++; return ups >= 7 && c[i].close > avgClose(c, i, 20) ? 'long' : ups <= 3 && c[i].close < avgClose(c, i, 20) ? 'short' : 'flat'; } },
  { id: 'dual-momentum', name: 'Dual Momentum (Abs + Rel)', category: 'Regime & Meta', description: 'Combines 10-bar and 30-bar return signs.', signalFn: (c, i) => (i < 32 ? 'flat' : c[i].close > c[i - 10].close && c[i].close > c[i - 30].close ? 'long' : c[i].close < c[i - 10].close && c[i].close < c[i - 30].close ? 'short' : 'flat') },
];

/**
 * Evaluates a single strategy with strict next-bar open execution and $100+ fractional sizing.
 */
export function runStrategyBacktest(
  strategy: StrategyDefinition,
  candles: Candle[],
  spec: InstrumentSpec,
  startingCapital: number,
  riskPerTradePct: number,
  maxDailyLossPct: number,
  maxTrailingDDPct: number
): StrategyBacktestRow & { tradePnls: number[] } {
  const cap = Math.max(100, startingCapital);
  let equity = cap;
  let peak = cap;
  let maxDd = 0;
  let open: { side: 'long' | 'short'; entry: number; stop: number; tp: number; qty: number; risk: number } | null = null;
  let pending: 'long' | 'short' | null = null;
  const pnls: number[] = [];
  const rs: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];
    if (!open && pending) {
      const atr = Math.max(spec.tickSize * 4, bar.atr || (bar.high - bar.low));
      const stopDist = atr * 1.4;
      const tpDist = atr * 2.2;
      const riskBudget = Math.max(0.25, equity * (riskPerTradePct / 100));
      const perUnitRisk = Math.max(spec.tickSize * spec.multiplier, stopDist * spec.multiplier);
      const rawQty = riskBudget / perUnitRisk;
      const qty =
        spec.assetClass === 'crypto'
          ? Math.max(0.0001, Number(rawQty.toFixed(4)))
          : spec.assetClass === 'stocks' && rawQty < 1
            ? Math.max(0.01, Number(rawQty.toFixed(2)))
            : Math.max(1, Math.min(20, Math.floor(rawQty)));
      open = {
        side: pending,
        entry: bar.open,
        stop: pending === 'long' ? bar.open - stopDist : bar.open + stopDist,
        tp: pending === 'long' ? bar.open + tpDist : bar.open - tpDist,
        qty,
        risk: Math.max(0.25, qty * perUnitRisk),
      };
      pending = null;
    }

    if (open) {
      let exitPx: number | null = null;
      if (open.side === 'long') {
        if (bar.low <= open.stop) exitPx = open.stop;
        else if (bar.high >= open.tp) exitPx = open.tp;
      } else {
        if (bar.high >= open.stop) exitPx = open.stop;
        else if (bar.low <= open.tp) exitPx = open.tp;
      }
      if (exitPx !== null) {
        const gross =
          (open.side === 'long' ? exitPx - open.entry : open.entry - exitPx) *
          open.qty *
          spec.multiplier;
        const net = gross - open.qty * spec.commissionPerUnit * 2;
        equity += net;
        peak = Math.max(peak, equity);
        const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
        if (dd > maxDd) maxDd = dd;
        pnls.push(net);
        rs.push(net / open.risk);
        open = null;
      }
    }

    if (!open) {
      const sig = strategy.signalFn(candles, i);
      if (sig === 'long' || sig === 'short') pending = sig;
    }
  }

  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p <= 0);
  const grossW = wins.reduce((a, b) => a + b, 0);
  const grossL = Math.abs(losses.reduce((a, b) => a + b, 0));
  const netPnl = equity - cap;
  const meanR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0;
  const sdR = rs.length > 1 ? Math.sqrt(rs.reduce((s, r) => s + (r - meanR) ** 2, 0) / rs.length) : 1;
  const sharpe = sdR > 0 ? (meanR / sdR) * Math.sqrt(Math.max(1, pnls.length)) : 0;

  return {
    id: strategy.id,
    name: strategy.name,
    category: strategy.category,
    description: strategy.description,
    trades: pnls.length,
    winRate: pnls.length ? Number(((wins.length / pnls.length) * 100).toFixed(1)) : 0,
    profitFactor: grossL > 0 ? Number((grossW / grossL).toFixed(2)) : grossW > 0 ? 9.99 : 0,
    netPnl: Number(netPnl.toFixed(2)),
    returnPct: Number(((netPnl / cap) * 100).toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    sharpeRatio: Number(sharpe.toFixed(2)),
    avgR: Number(meanR.toFixed(2)),
    passedProp: maxDd <= maxTrailingDDPct && maxDd <= maxDailyLossPct * 2.5 && netPnl >= 0,
    tradePnls: pnls,
  };
}

export function runStrategyLeaderboard(
  candles: Candle[],
  spec: InstrumentSpec,
  startingCapital: number,
  riskPerTradePct: number,
  maxDailyLossPct: number,
  maxTrailingDDPct: number
): StrategyBacktestRow[] {
  return STRATEGY_LIBRARY.map((strat) => {
    const { tradePnls: _, ...row } = runStrategyBacktest(
      strat,
      candles,
      spec,
      startingCapital,
      riskPerTradePct,
      maxDailyLossPct,
      maxTrailingDDPct
    );
    return row;
  }).sort((a, b) => b.netPnl - a.netPnl || b.sharpeRatio - a.sharpeRatio);
}

/** 1,000-Run Bootstrap Monte Carlo Stress Test */
export function runMonteCarloStress(
  tradePnls: number[],
  startingCapital: number,
  targetPct: number,
  maxDDPct: number,
  runs = 1000
): MonteCarloSummary {
  const cap = Math.max(100, startingCapital);
  if (tradePnls.length === 0) {
    return {
      runs,
      medianFinalEquity: cap,
      p5FinalEquity: cap,
      p95FinalEquity: cap,
      medianMaxDdPct: 0,
      p95MaxDdPct: 0,
      ruinProbabilityPct: 0,
      passProbabilityPct: 0,
    };
  }
  const finals: number[] = [];
  const dds: number[] = [];
  let ruins = 0;
  let passes = 0;
  const targetEq = cap * (1 + targetPct / 100);
  const steps = Math.max(20, Math.min(120, tradePnls.length));

  for (let r = 0; r < runs; r++) {
    let eq = cap;
    let peak = cap;
    let maxDd = 0;
    let busted = false;
    let hitTarget = false;
    for (let s = 0; s < steps; s++) {
      const idx = Math.floor(Math.random() * tradePnls.length);
      eq += tradePnls[idx];
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 100;
      if (dd > maxDd) maxDd = dd;
      if (dd >= maxDDPct || eq <= cap * 0.2) busted = true;
      if (!busted && eq >= targetEq) hitTarget = true;
    }
    if (busted) ruins++;
    if (hitTarget && !busted) passes++;
    finals.push(eq);
    dds.push(maxDd);
  }

  finals.sort((a, b) => a - b);
  dds.sort((a, b) => a - b);
  const pick = (arr: number[], q: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * q))];

  return {
    runs,
    medianFinalEquity: Number(pick(finals, 0.5).toFixed(2)),
    p5FinalEquity: Number(pick(finals, 0.05).toFixed(2)),
    p95FinalEquity: Number(pick(finals, 0.95).toFixed(2)),
    medianMaxDdPct: Number(pick(dds, 0.5).toFixed(2)),
    p95MaxDdPct: Number(pick(dds, 0.95).toFixed(2)),
    ruinProbabilityPct: Number(((ruins / runs) * 100).toFixed(1)),
    passProbabilityPct: Number(((passes / runs) * 100).toFixed(1)),
  };
}
