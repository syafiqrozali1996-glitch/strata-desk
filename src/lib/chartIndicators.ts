import type { Candle } from '../types/trading';

export interface BollingerPoint {
  mid: number | null;
  upper: number | null;
  lower: number | null;
}

export interface SessionLevels {
  sessionHigh: number;
  sessionLow: number;
  openPrice: number;
}

export interface SRZone {
  price: number;
  kind: 'support' | 'resistance';
  touches: number;
  bandHigh: number;
  bandLow: number;
}

/**
 * Computes running VWAP across the provided candle window.
 */
export function computeVwapSeries(candles: Candle[]): number[] {
  let cumPV = 0;
  let cumVol = 0;
  return candles.map((c) => {
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1e-6, c.volume);
    cumPV += typical * vol;
    cumVol += vol;
    return cumVol > 0 ? cumPV / cumVol : c.close;
  });
}

/**
 * Computes Bollinger Bands (default 20 period, 2 standard deviations).
 */
export function computeBollingerBands(
  candles: Candle[],
  period = 20,
  mult = 2
): BollingerPoint[] {
  return candles.map((_c, idx) => {
    if (idx < period - 1) {
      return { mid: null, upper: null, lower: null };
    }
    let sum = 0;
    for (let i = idx - period + 1; i <= idx; i++) {
      sum += candles[i].close;
    }
    const mid = sum / period;
    let sq = 0;
    for (let i = idx - period + 1; i <= idx; i++) {
      const diff = candles[i].close - mid;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / period);
    return {
      mid,
      upper: mid + mult * std,
      lower: mid - mult * std,
    };
  });
}

/**
 * Computes visible session high, low, and opening price.
 */
export function computeSessionLevels(candles: Candle[]): SessionLevels | null {
  if (candles.length === 0) return null;
  let high = -Infinity;
  let low = Infinity;
  for (const c of candles) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
  }
  return {
    sessionHigh: high,
    sessionLow: low,
    openPrice: candles[0].open,
  };
}

/**
 * Detects clustered swing pivot support and resistance zones across the window.
 */
export function detectSupportResistanceZones(
  candles: Candle[],
  maxZones = 4
): SRZone[] {
  if (candles.length < 18) return [];
  const lastClose = candles[candles.length - 1].close;
  const avgAtr =
    candles.reduce((acc, c) => acc + (c.atr || Math.max(0, c.high - c.low)), 0) /
    candles.length;
  const tolerance = Math.max(lastClose * 0.0028, avgAtr * 0.65);
  const halfBand = Math.max(lastClose * 0.0008, avgAtr * 0.22);

  const pivots: number[] = [];
  const lookback = 3;
  for (let i = lookback; i < candles.length - lookback; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isHigh = false;
      if (candles[j].low <= cur.low) isLow = false;
    }
    if (isHigh) pivots.push(cur.high);
    if (isLow) pivots.push(cur.low);
  }

  if (pivots.length === 0) return [];

  const clusters: { sum: number; count: number; min: number; max: number }[] = [];
  for (const p of pivots.sort((a, b) => a - b)) {
    const existing = clusters.find((cl) => Math.abs(p - cl.sum / cl.count) <= tolerance);
    if (existing) {
      existing.sum += p;
      existing.count += 1;
      existing.min = Math.min(existing.min, p);
      existing.max = Math.max(existing.max, p);
    } else {
      clusters.push({ sum: p, count: 1, min: p, max: p });
    }
  }

  return clusters
    .filter((cl) => cl.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, maxZones)
    .map((cl) => {
      const price = cl.sum / cl.count;
      return {
        price,
        kind: price >= lastClose ? 'resistance' : 'support',
        touches: cl.count,
        bandLow: Math.min(cl.min, price - halfBand),
        bandHigh: Math.max(cl.max, price + halfBand),
      };
    });
}

/**
 * Plays a gentle synthesized chime for triggered alerts using Web Audio API.
 */
export function playAlertChime(kind: 'price' | 'bull' | 'bear'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = kind === 'bull' ? 660 : kind === 'bear' ? 440 : 550;
    osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      kind === 'bull' ? 880 : kind === 'bear' ? 350 : 620,
      ctx.currentTime + 0.16
    );
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Audio playback may be blocked until user interaction
  }
}
