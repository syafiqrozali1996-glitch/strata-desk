import type { Candle } from '../types/trading';

export interface VolumeProfileRow {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
  isPoc: boolean;
  inValueArea: boolean;
}

export interface VolumeProfileResult {
  rows: VolumeProfileRow[];
  maxRowVol: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
}

/**
 * Computes nice human-readable linear axis ticks (like TradingView / OpenMarket).
 */
export function computeNicePriceTicks(
  minPrice: number,
  maxPrice: number,
  targetCount = 6
): number[] {
  const span = maxPrice - minPrice;
  if (!Number.isFinite(span) || span <= 0) return [minPrice];
  const roughStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 1;
  if (norm >= 7.5) niceNorm = 10;
  else if (norm >= 3.5) niceNorm = 5;
  else if (norm >= 1.75) niceNorm = 2;
  else if (norm >= 1.2) niceNorm = 1.5;
  const step = niceNorm * mag;
  const start = Math.ceil(minPrice / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= maxPrice + step * 0.001 && ticks.length < 24; v += step) {
    ticks.push(v);
  }
  if (ticks.length === 0) {
    ticks.push((minPrice + maxPrice) / 2);
  }
  return ticks;
}

/**
 * Computes visible-range Volume Profile (VPVR) with Buy/Sell split, POC, and 70% Value Area.
 */
export function computeVolumeProfile(
  candles: Candle[],
  minPrice: number,
  maxPrice: number,
  bins = 28
): VolumeProfileResult | null {
  if (candles.length < 2 || !Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
    return null;
  }
  const step = (maxPrice - minPrice) / bins;
  const buy = new Array<number>(bins).fill(0);
  const sell = new Array<number>(bins).fill(0);

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const lo = Math.max(minPrice, c.low);
    const hi = Math.min(maxPrice, c.high);
    if (hi < minPrice || lo > maxPrice || c.volume <= 0) continue;

    const bStart = Math.max(0, Math.min(bins - 1, Math.floor((lo - minPrice) / step)));
    const bEnd = Math.max(0, Math.min(bins - 1, Math.floor((hi - minPrice) / step)));
    const spanBins = bEnd - bStart + 1;
    const perBinVol = c.volume / spanBins;
    const ratio = Number.isFinite(c.buyRatio) ? Math.max(0.05, Math.min(0.95, c.buyRatio)) : c.close >= c.open ? 0.6 : 0.4;

    for (let b = bStart; b <= bEnd; b++) {
      buy[b] += perBinVol * ratio;
      sell[b] += perBinVol * (1 - ratio);
    }
  }

  let maxRowVol = 0;
  let pocIdx = 0;
  let totalAll = 0;
  const totals = new Array<number>(bins);
  for (let b = 0; b < bins; b++) {
    const t = buy[b] + sell[b];
    totals[b] = t;
    totalAll += t;
    if (t > maxRowVol) {
      maxRowVol = t;
      pocIdx = b;
    }
  }
  if (maxRowVol <= 0 || totalAll <= 0) return null;

  // Expand outward from POC to capture 70% value area
  const inVA = new Array<boolean>(bins).fill(false);
  inVA[pocIdx] = true;
  let accVol = totals[pocIdx];
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  const target = totalAll * 0.7;

  while (accVol < target && (loIdx > 0 || hiIdx < bins - 1)) {
    const nextLo = loIdx > 0 ? totals[loIdx - 1] : -1;
    const nextHi = hiIdx < bins - 1 ? totals[hiIdx + 1] : -1;
    if (nextHi >= nextLo) {
      hiIdx++;
      inVA[hiIdx] = true;
      accVol += totals[hiIdx];
    } else {
      loIdx--;
      inVA[loIdx] = true;
      accVol += totals[loIdx];
    }
  }

  const rows: VolumeProfileRow[] = [];
  for (let b = 0; b < bins; b++) {
    const priceLow = minPrice + b * step;
    const priceHigh = priceLow + step;
    rows.push({
      priceLow,
      priceHigh,
      priceMid: (priceLow + priceHigh) / 2,
      buyVol: buy[b],
      sellVol: sell[b],
      totalVol: totals[b],
      isPoc: b === pocIdx,
      inValueArea: inVA[b],
    });
  }

  return {
    rows,
    maxRowVol,
    pocPrice: rows[pocIdx].priceMid,
    vahPrice: rows[hiIdx].priceHigh,
    valPrice: rows[loIdx].priceLow,
  };
}

/**
 * Formats remaining time in the current live bar based on inferred bar duration.
 */
export function formatBarCountdown(lastBarTimeMs: number, barIntervalMs: number, nowMs: number): string {
  if (!Number.isFinite(lastBarTimeMs) || !Number.isFinite(barIntervalMs) || barIntervalMs <= 0) {
    return '';
  }
  const endTs = lastBarTimeMs + barIntervalMs;
  const remSec = Math.max(0, Math.floor((endTs - nowMs) / 1000));
  if (remSec <= 0) return '00:00';
  const hrs = Math.floor(remSec / 3600);
  const mins = Math.floor((remSec % 3600) / 60);
  const secs = remSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol)) return '0';
  const abs = Math.abs(vol);
  if (abs >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return String(Math.round(vol));
}
