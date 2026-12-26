import type { Candle, GannAnalysis, GannAngleLine, GannSq9Level, GannSwingPoint } from '../types/trading';

const FAN_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: '8x1', ratio: 8 },
  { label: '4x1', ratio: 4 },
  { label: '3x1', ratio: 3 },
  { label: '2x1', ratio: 2 },
  { label: '1x1', ratio: 1 },
  { label: '1x2', ratio: 0.5 },
  { label: '1x3', ratio: 1 / 3 },
  { label: '1x4', ratio: 0.25 },
  { label: '1x8', ratio: 0.125 },
];

const SQ9_DEGREES = [45, 90, 135, 180, 225, 270, 315, 360];
const TIME_CYCLES = [45, 90, 144, 180];

export interface GannOptions {
  anchorIndex?: number | null;
  anchorKind?: 'auto' | 'high' | 'low';
  swingBars?: 2 | 3;
}

/**
 * Computes W.D. Gann Swing Chart turning points using a 2-bar or 3-bar swing filter.
 */
export function computeGannSwingChart(candles: Candle[], swingBars: 2 | 3 = 2): GannSwingPoint[] {
  if (candles.length < swingBars + 2) return [];
  const points: GannSwingPoint[] = [];
  let trend: 1 | -1 = candles[1].close >= candles[0].close ? 1 : -1;
  let extremeIdx = 0;
  let extremePrice = trend === 1 ? candles[0].high : candles[0].low;
  let consecUp = 0;
  let consecDown = 0;

  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const isUp = cur.high > prev.high && cur.low >= prev.low;
    const isDown = cur.low < prev.low && cur.high <= prev.high;

    if (isUp) {
      consecUp++;
      consecDown = 0;
    } else if (isDown) {
      consecDown++;
      consecUp = 0;
    }

    if (trend === 1) {
      if (cur.high >= extremePrice) {
        extremePrice = cur.high;
        extremeIdx = i;
      }
      if (consecDown >= swingBars) {
        points.push({ index: extremeIdx, price: extremePrice, kind: 'high' });
        trend = -1;
        extremeIdx = i;
        extremePrice = cur.low;
        consecDown = 0;
      }
    } else {
      if (cur.low <= extremePrice) {
        extremePrice = cur.low;
        extremeIdx = i;
      }
      if (consecUp >= swingBars) {
        points.push({ index: extremeIdx, price: extremePrice, kind: 'low' });
        trend = 1;
        extremeIdx = i;
        extremePrice = cur.high;
        consecUp = 0;
      }
    }
  }

  // Push current live leg endpoint if distinct
  const lastPt = points[points.length - 1];
  if (!lastPt || lastPt.index !== extremeIdx) {
    points.push({ index: extremeIdx, price: extremePrice, kind: trend === 1 ? 'high' : 'low' });
  }
  return points;
}

/**
 * Computes W.D. Gann Square of Nine key price levels using sqrt(anchor) ± degree/180.
 */
export function computeSquareOfNine(anchorPrice: number, currentPrice: number): GannSq9Level[] {
  if (!Number.isFinite(anchorPrice) || anchorPrice <= 0) return [];
  const root = Math.sqrt(anchorPrice);
  const levels: GannSq9Level[] = [];

  for (const degree of SQ9_DEGREES) {
    const step = degree / 180;
    const upPrice = Math.pow(root + step, 2);
    const dnRoot = root - step;
    if (Number.isFinite(upPrice) && upPrice > 0) {
      levels.push({
        degree,
        price: upPrice,
        kind: upPrice >= currentPrice ? 'resistance' : 'support',
      });
    }
    if (dnRoot > 0) {
      const dnPrice = Math.pow(dnRoot, 2);
      if (Number.isFinite(dnPrice) && dnPrice > 0) {
        levels.push({
          degree: -degree,
          price: dnPrice,
          kind: dnPrice >= currentPrice ? 'resistance' : 'support',
        });
      }
    }
  }

  // Keep levels within a sensible viewing window around current price
  const ref = currentPrice > 0 ? currentPrice : anchorPrice;
  const filtered = levels.filter((lvl) => lvl.price >= ref * 0.7 && lvl.price <= ref * 1.3);
  const source = filtered.length >= 6 ? filtered : levels;
  return source.sort((a, b) => a.price - b.price);
}

/**
 * Full W.D. Gann geometry analysis: ATR-scaled 1x1 Fan, Square of Nine, Gann Box, Time Cycles, and Swing Chart.
 */
export function computeGannAnalysis(candles: Candle[], options: GannOptions = {}): GannAnalysis | null {
  if (candles.length < 12) return null;
  const swingBars = options.swingBars ?? 2;
  const swingPoints = computeGannSwingChart(candles, swingBars);
  const lastIdx = candles.length - 1;
  const lastClose = candles[lastIdx].close;

  // Determine anchor index and kind
  let anchorIndex: number;
  let anchorKind: 'high' | 'low';

  if (
    typeof options.anchorIndex === 'number' &&
    options.anchorIndex >= 0 &&
    options.anchorIndex < candles.length - 2
  ) {
    anchorIndex = Math.round(options.anchorIndex);
    if (options.anchorKind === 'high' || options.anchorKind === 'low') {
      anchorKind = options.anchorKind;
    } else {
      const c = candles[anchorIndex];
      const mid = (c.high + c.low) / 2;
      anchorKind = c.close < mid ? 'low' : 'high';
    }
  } else {
    // Auto-anchor to the most significant swing high or low in the visible recent window
    const lookbackStart = Math.max(0, candles.length - Math.min(candles.length, 160));
    let hiIdx = lookbackStart;
    let loIdx = lookbackStart;
    for (let i = lookbackStart + 1; i <= lastIdx - 2; i++) {
      if (candles[i].high > candles[hiIdx].high) hiIdx = i;
      if (candles[i].low < candles[loIdx].low) loIdx = i;
    }
    if (options.anchorKind === 'high') {
      anchorIndex = hiIdx;
      anchorKind = 'high';
    } else if (options.anchorKind === 'low') {
      anchorIndex = loIdx;
      anchorKind = 'low';
    } else {
      // Pick the earlier major extreme (preferring at least 12 bars of fan projection)
      const hiValid = lastIdx - hiIdx >= 10;
      const loValid = lastIdx - loIdx >= 10;
      if (hiValid && loValid) {
        // Choose whichever is farther from the live price (dominant origin leg)
        const hiDist = Math.abs(candles[hiIdx].high - lastClose);
        const loDist = Math.abs(lastClose - candles[loIdx].low);
        if (loDist >= hiDist) {
          anchorIndex = loIdx;
          anchorKind = 'low';
        } else {
          anchorIndex = hiIdx;
          anchorKind = 'high';
        }
      } else if (loValid) {
        anchorIndex = loIdx;
        anchorKind = 'low';
      } else {
        anchorIndex = hiIdx;
        anchorKind = 'high';
      }
    }
  }

  const anchorCandle = candles[anchorIndex];
  const anchorPrice = anchorKind === 'low' ? anchorCandle.low : anchorCandle.high;

  // ATR-locked volatility scale for the 1x1 angle so scaling stays true across AAPL vs BTC vs EURUSD
  const atrSlice = candles.slice(Math.max(0, candles.length - 40));
  const avgAtr = atrSlice.reduce((s, c) => s + Math.max(1e-9, c.atr), 0) / Math.max(1, atrSlice.length);
  const priceFallback = Math.max(1e-6, anchorPrice * 0.0018);
  const unitSlopePerBar = Number(Math.max(avgAtr * 0.55, priceFallback).toPrecision(5));
  const dir = anchorKind === 'low' ? 1 : -1;

  const endIndex = lastIdx;
  const dt = Math.max(1, endIndex - anchorIndex);

  const fanLines: GannAngleLine[] = FAN_RATIOS.map(({ label, ratio }) => ({
    label,
    ratio,
    startIndex: anchorIndex,
    startPrice: anchorPrice,
    endIndex,
    endPrice: anchorPrice + dir * unitSlopePerBar * ratio * dt,
  }));

  const sq9Levels = computeSquareOfNine(anchorPrice, lastClose);

  // Gann Box / Time-Price Squaring grid from anchor to current bar
  let boxHigh = -Infinity;
  let boxLow = Infinity;
  for (let i = anchorIndex; i <= lastIdx; i++) {
    if (candles[i].high > boxHigh) boxHigh = candles[i].high;
    if (candles[i].low < boxLow) boxLow = candles[i].low;
  }
  if (!Number.isFinite(boxHigh) || !Number.isFinite(boxLow) || boxHigh <= boxLow) {
    boxHigh = anchorPrice + unitSlopePerBar * 10;
    boxLow = Math.max(1e-6, anchorPrice - unitSlopePerBar * 10);
  }

  const timeCycles = TIME_CYCLES.map((offsetBars) => ({
    offsetBars,
    targetIndex: anchorIndex + offsetBars,
    label: `+${offsetBars}`,
  }));

  return {
    anchorIndex,
    anchorPrice,
    anchorKind,
    unitSlopePerBar,
    fanLines,
    sq9Levels,
    box: {
      startIndex: anchorIndex,
      endIndex: lastIdx,
      lowPrice: boxLow,
      highPrice: boxHigh,
    },
    timeCycles,
    swingPoints,
  };
}
