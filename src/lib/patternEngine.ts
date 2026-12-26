import type { Candle, DetectedPattern } from '../types/trading';

interface Pivot {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

function findPivots(candles: Candle[], leftRight = 3): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = leftRight; i < candles.length - leftRight; i++) {
    let isHigh = true;
    let isLow = true;
    for (let k = i - leftRight; k <= i + leftRight; k++) {
      if (k === i) continue;
      if (candles[k].high >= candles[i].high) isHigh = false;
      if (candles[k].low <= candles[i].low) isLow = false;
    }
    if (isHigh) pivots.push({ index: i, price: candles[i].high, kind: 'high' });
    else if (isLow) pivots.push({ index: i, price: candles[i].low, kind: 'low' });
  }
  // Merge consecutive pivots of the same kind keeping the extreme
  const clean: Pivot[] = [];
  for (const p of pivots) {
    const prev = clean[clean.length - 1];
    if (prev && prev.kind === p.kind) {
      if ((p.kind === 'high' && p.price >= prev.price) || (p.kind === 'low' && p.price <= prev.price)) {
        clean[clean.length - 1] = p;
      }
    } else {
      clean.push(p);
    }
  }
  return clean;
}

function pctDiff(a: number, b: number): number {
  const denom = Math.max(1e-9, (Math.abs(a) + Math.abs(b)) / 2);
  return Math.abs(a - b) / denom;
}

function detectDoubleTriple(pivots: Pivot[], lastIdx: number, avgAtr: number): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  const highs = pivots.filter((p) => p.kind === 'high').slice(-4);
  const lows = pivots.filter((p) => p.kind === 'low').slice(-4);

  // Triple Top
  if (highs.length >= 3) {
    const [h1, h2, h3] = highs.slice(-3);
    if (pctDiff(h1.price, h2.price) < 0.008 && pctDiff(h2.price, h3.price) < 0.008 && lastIdx - h3.index < 55) {
      const neckline = pivots
        .filter((p) => p.kind === 'low' && p.index > h1.index && p.index < h3.index)
        .reduce((m, p) => Math.min(m, p.price), Infinity);
      if (Number.isFinite(neckline)) {
        const peak = Math.max(h1.price, h2.price, h3.price);
        out.push({
          id: `triple-top-${h3.index}`,
          category: 'chart',
          name: 'Triple Top',
          bias: 'bearish',
          confidence: 78,
          startIndex: h1.index,
          endIndex: lastIdx,
          triggerPrice: neckline,
          invalidationPrice: peak + avgAtr * 0.4,
          targetPrice: neckline - (peak - neckline),
          points: [
            { index: h1.index, price: h1.price, label: 'T1' },
            { index: h2.index, price: h2.price, label: 'T2' },
            { index: h3.index, price: h3.price, label: 'T3' },
          ],
          detail: 'Three equal highs testing resistance ceiling.',
        });
      }
    }
  }

  // Triple Bottom
  if (lows.length >= 3) {
    const [l1, l2, l3] = lows.slice(-3);
    if (pctDiff(l1.price, l2.price) < 0.008 && pctDiff(l2.price, l3.price) < 0.008 && lastIdx - l3.index < 55) {
      const neckline = pivots
        .filter((p) => p.kind === 'high' && p.index > l1.index && p.index < l3.index)
        .reduce((m, p) => Math.max(m, p.price), -Infinity);
      if (Number.isFinite(neckline)) {
        const trough = Math.min(l1.price, l2.price, l3.price);
        out.push({
          id: `triple-bottom-${l3.index}`,
          category: 'chart',
          name: 'Triple Bottom',
          bias: 'bullish',
          confidence: 78,
          startIndex: l1.index,
          endIndex: lastIdx,
          triggerPrice: neckline,
          invalidationPrice: trough - avgAtr * 0.4,
          targetPrice: neckline + (neckline - trough),
          points: [
            { index: l1.index, price: l1.price, label: 'B1' },
            { index: l2.index, price: l2.price, label: 'B2' },
            { index: l3.index, price: l3.price, label: 'B3' },
          ],
          detail: 'Three equal lows defending demand floor.',
        });
      }
    }
  }

  // Double Top
  if (highs.length >= 2 && !out.some((p) => p.name === 'Triple Top')) {
    const [h1, h2] = highs.slice(-2);
    if (h2.index - h1.index >= 6 && pctDiff(h1.price, h2.price) < 0.006 && lastIdx - h2.index < 45) {
      const midLow = pivots.find((p) => p.kind === 'low' && p.index > h1.index && p.index < h2.index);
      if (midLow) {
        const peak = Math.max(h1.price, h2.price);
        out.push({
          id: `double-top-${h2.index}`,
          category: 'chart',
          name: 'Double Top',
          bias: 'bearish',
          confidence: 72,
          startIndex: h1.index,
          endIndex: lastIdx,
          triggerPrice: midLow.price,
          invalidationPrice: peak + avgAtr * 0.35,
          targetPrice: midLow.price - (peak - midLow.price),
          points: [
            { index: h1.index, price: h1.price, label: 'T1' },
            { index: midLow.index, price: midLow.price, label: 'N' },
            { index: h2.index, price: h2.price, label: 'T2' },
          ],
          detail: 'Reversal M-structure watching neckline break.',
        });
      }
    }
  }

  // Double Bottom
  if (lows.length >= 2 && !out.some((p) => p.name === 'Triple Bottom')) {
    const [l1, l2] = lows.slice(-2);
    if (l2.index - l1.index >= 6 && pctDiff(l1.price, l2.price) < 0.006 && lastIdx - l2.index < 45) {
      const midHigh = pivots.find((p) => p.kind === 'high' && p.index > l1.index && p.index < l2.index);
      if (midHigh) {
        const trough = Math.min(l1.price, l2.price);
        out.push({
          id: `double-bottom-${l2.index}`,
          category: 'chart',
          name: 'Double Bottom',
          bias: 'bullish',
          confidence: 72,
          startIndex: l1.index,
          endIndex: lastIdx,
          triggerPrice: midHigh.price,
          invalidationPrice: trough - avgAtr * 0.35,
          targetPrice: midHigh.price + (midHigh.price - trough),
          points: [
            { index: l1.index, price: l1.price, label: 'B1' },
            { index: midHigh.index, price: midHigh.price, label: 'N' },
            { index: l2.index, price: l2.price, label: 'B2' },
          ],
          detail: 'Reversal W-structure targeting measured height above neckline.',
        });
      }
    }
  }

  return out;
}

function detectHeadAndShoulders(pivots: Pivot[], lastIdx: number, avgAtr: number): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  if (pivots.length < 5) return out;
  for (let i = Math.max(0, pivots.length - 8); i <= pivots.length - 5; i++) {
    const [a, b, c, d, e] = pivots.slice(i, i + 5);
    if (lastIdx - e.index > 60) continue;
    // Standard H&S: H - L - HH - L - H
    if (
      a.kind === 'high' &&
      b.kind === 'low' &&
      c.kind === 'high' &&
      d.kind === 'low' &&
      e.kind === 'high' &&
      c.price > a.price &&
      c.price > e.price &&
      pctDiff(a.price, e.price) < 0.015
    ) {
      const neckline = (b.price + d.price) / 2;
      const height = c.price - neckline;
      out.push({
        id: `hs-${c.index}`,
        category: 'chart',
        name: 'Head & Shoulders',
        bias: 'bearish',
        confidence: 80,
        startIndex: a.index,
        endIndex: e.index,
        triggerPrice: neckline,
        invalidationPrice: e.price + avgAtr * 0.35,
        targetPrice: neckline - height,
        points: [
          { index: a.index, price: a.price, label: 'LS' },
          { index: b.index, price: b.price, label: 'NL' },
          { index: c.index, price: c.price, label: 'H' },
          { index: d.index, price: d.price, label: 'NL' },
          { index: e.index, price: e.price, label: 'RS' },
        ],
        detail: 'Classic distribution top with symmetrical shoulders.',
      });
    }
    // Inverse H&S: L - H - LL - H - L
    if (
      a.kind === 'low' &&
      b.kind === 'high' &&
      c.kind === 'low' &&
      d.kind === 'high' &&
      e.kind === 'low' &&
      c.price < a.price &&
      c.price < e.price &&
      pctDiff(a.price, e.price) < 0.015
    ) {
      const neckline = (b.price + d.price) / 2;
      const height = neckline - c.price;
      out.push({
        id: `ihs-${c.index}`,
        category: 'chart',
        name: 'Inverse Head & Shoulders',
        bias: 'bullish',
        confidence: 80,
        startIndex: a.index,
        endIndex: e.index,
        triggerPrice: neckline,
        invalidationPrice: e.price - avgAtr * 0.35,
        targetPrice: neckline + height,
        points: [
          { index: a.index, price: a.price, label: 'LS' },
          { index: b.index, price: b.price, label: 'NL' },
          { index: c.index, price: c.price, label: 'H' },
          { index: d.index, price: d.price, label: 'NL' },
          { index: e.index, price: e.price, label: 'RS' },
        ],
        detail: 'Accumulation bottom targeting measured breakout above neckline.',
      });
    }
  }
  return out.slice(-2);
}

function detectTrianglesWedgesFlags(candles: Candle[], pivots: Pivot[], avgAtr: number): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  const lastIdx = candles.length - 1;
  const recentHighs = pivots.filter((p) => p.kind === 'high' && lastIdx - p.index <= 85).slice(-3);
  const recentLows = pivots.filter((p) => p.kind === 'low' && lastIdx - p.index <= 85).slice(-3);

  if (recentHighs.length >= 2 && recentLows.length >= 2) {
    const h1 = recentHighs[recentHighs.length - 2];
    const h2 = recentHighs[recentHighs.length - 1];
    const l1 = recentLows[recentLows.length - 2];
    const l2 = recentLows[recentLows.length - 1];
    const hSlope = (h2.price - h1.price) / Math.max(1, h2.index - h1.index);
    const lSlope = (l2.price - l1.price) / Math.max(1, l2.index - l1.index);
    const flatEps = Math.max(1e-9, avgAtr * 0.04);
    const spanHeight = Math.max(avgAtr, Math.max(h1.price, h2.price) - Math.min(l1.price, l2.price));
    const startIdx = Math.min(h1.index, l1.index);

    if (Math.abs(hSlope) <= flatEps && lSlope > flatEps) {
      out.push({
        id: `tri-asc-${lastIdx}`,
        category: 'chart',
        name: 'Ascending Triangle',
        bias: 'bullish',
        confidence: 74,
        startIndex: startIdx,
        endIndex: lastIdx,
        triggerPrice: Math.max(h1.price, h2.price),
        invalidationPrice: l2.price - avgAtr * 0.3,
        targetPrice: Math.max(h1.price, h2.price) + spanHeight * 0.8,
        points: [
          { index: h1.index, price: h1.price },
          { index: h2.index, price: h2.price },
          { index: l1.index, price: l1.price },
          { index: l2.index, price: l2.price },
        ],
        detail: 'Higher lows pressing against a flat overhead ceiling.',
      });
    } else if (hSlope < -flatEps && Math.abs(lSlope) <= flatEps) {
      out.push({
        id: `tri-desc-${lastIdx}`,
        category: 'chart',
        name: 'Descending Triangle',
        bias: 'bearish',
        confidence: 74,
        startIndex: startIdx,
        endIndex: lastIdx,
        triggerPrice: Math.min(l1.price, l2.price),
        invalidationPrice: h2.price + avgAtr * 0.3,
        targetPrice: Math.min(l1.price, l2.price) - spanHeight * 0.8,
        points: [
          { index: h1.index, price: h1.price },
          { index: h2.index, price: h2.price },
          { index: l1.index, price: l1.price },
          { index: l2.index, price: l2.price },
        ],
        detail: 'Lower highs compressing into flat support shelf.',
      });
    } else if (hSlope < -flatEps && lSlope > flatEps) {
      out.push({
        id: `tri-sym-${lastIdx}`,
        category: 'chart',
        name: 'Symmetrical Triangle',
        bias: 'neutral',
        confidence: 68,
        startIndex: startIdx,
        endIndex: lastIdx,
        triggerPrice: h2.price,
        invalidationPrice: l2.price,
        targetPrice: h2.price + spanHeight * 0.65,
        points: [
          { index: h1.index, price: h1.price },
          { index: h2.index, price: h2.price },
          { index: l1.index, price: l1.price },
          { index: l2.index, price: l2.price },
        ],
        detail: 'Coiling volatility awaiting directional range expansion.',
      });
    } else if (hSlope > flatEps && lSlope > flatEps && lSlope > hSlope * 1.15) {
      out.push({
        id: `wedge-rise-${lastIdx}`,
        category: 'chart',
        name: 'Rising Wedge',
        bias: 'bearish',
        confidence: 71,
        startIndex: startIdx,
        endIndex: lastIdx,
        triggerPrice: l2.price,
        invalidationPrice: h2.price + avgAtr * 0.3,
        targetPrice: l1.price,
        points: [
          { index: h1.index, price: h1.price },
          { index: h2.index, price: h2.price },
          { index: l1.index, price: l1.price },
          { index: l2.index, price: l2.price },
        ],
        detail: 'Converging upward drift signaling waning buyer momentum.',
      });
    } else if (hSlope < -flatEps && lSlope < -flatEps && Math.abs(hSlope) > Math.abs(lSlope) * 1.15) {
      out.push({
        id: `wedge-fall-${lastIdx}`,
        category: 'chart',
        name: 'Falling Wedge',
        bias: 'bullish',
        confidence: 71,
        startIndex: startIdx,
        endIndex: lastIdx,
        triggerPrice: h2.price,
        invalidationPrice: l2.price - avgAtr * 0.3,
        targetPrice: h1.price,
        points: [
          { index: h1.index, price: h1.price },
          { index: h2.index, price: h2.price },
          { index: l1.index, price: l1.price },
          { index: l2.index, price: l2.price },
        ],
        detail: 'Narrowing downward drift favoring upside reversal break.',
      });
    }
  }

  // Flag / Pennant impulse check (last 24 bars)
  if (candles.length >= 28) {
    const poleStart = candles[candles.length - 26];
    const poleEnd = candles[candles.length - 12];
    const consSlice = candles.slice(-12);
    const poleMove = poleEnd.close - poleStart.close;
    const consHigh = Math.max(...consSlice.map((c) => c.high));
    const consLow = Math.min(...consSlice.map((c) => c.low));
    const consRange = consHigh - consLow;
    if (Math.abs(poleMove) > avgAtr * 3.8 && consRange < Math.abs(poleMove) * 0.52) {
      const bull = poleMove > 0;
      out.push({
        id: `flag-${lastIdx}`,
        category: 'chart',
        name: bull ? 'Bull Flag / Pennant' : 'Bear Flag / Pennant',
        bias: bull ? 'bullish' : 'bearish',
        confidence: 73,
        startIndex: candles.length - 26,
        endIndex: lastIdx,
        triggerPrice: bull ? consHigh : consLow,
        invalidationPrice: bull ? consLow : consHigh,
        targetPrice: bull ? consHigh + Math.abs(poleMove) * 0.75 : consLow - Math.abs(poleMove) * 0.75,
        zoneLow: consLow,
        zoneHigh: consHigh,
        detail: 'Tight consolidation following a sharp directional impulse pole.',
      });
    }
  }

  // Rounding Bottom / Cup & Handle approximation on last 60 bars
  if (candles.length >= 60) {
    const win = candles.slice(-60);
    const leftRim = Math.max(...win.slice(0, 12).map((c) => c.high));
    const bowlLow = Math.min(...win.slice(18, 44).map((c) => c.low));
    const rightRim = Math.max(...win.slice(46, 56).map((c) => c.high));
    const handleLow = Math.min(...win.slice(54).map((c) => c.low));
    const depth = leftRim - bowlLow;
    if (depth > avgAtr * 3 && pctDiff(leftRim, rightRim) < 0.014 && handleLow > bowlLow + depth * 0.45) {
      out.push({
        id: `cup-${lastIdx}`,
        category: 'chart',
        name: 'Cup & Handle',
        bias: 'bullish',
        confidence: 76,
        startIndex: candles.length - 60,
        endIndex: lastIdx,
        triggerPrice: Math.max(leftRim, rightRim),
        invalidationPrice: handleLow - avgAtr * 0.25,
        targetPrice: Math.max(leftRim, rightRim) + depth * 0.85,
        detail: 'Rounded accumulation base with shallow right-side handle pullback.',
      });
    }
  }

  return out;
}

function detectHarmonics(pivots: Pivot[], avgAtr: number): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  if (pivots.length < 5) return out;
  const start = Math.max(0, pivots.length - 10);
  for (let i = start; i <= pivots.length - 5; i++) {
    const [x, a, b, c, d] = pivots.slice(i, i + 5);
    const xa = Math.abs(a.price - x.price);
    const ab = Math.abs(b.price - a.price);
    const bc = Math.abs(c.price - b.price);
    const ad = Math.abs(d.price - a.price);
    if (xa < avgAtr * 1.2 || ab < 1e-9 || bc < 1e-9) continue;

    const abRatio = ab / xa;
    const bcRatio = bc / ab;
    const xdRatio = ad / xa;
    const bullish = x.kind === 'low' && a.kind === 'high' && b.kind === 'low' && c.kind === 'high' && d.kind === 'low';
    const bearish = x.kind === 'high' && a.kind === 'low' && b.kind === 'high' && c.kind === 'low' && d.kind === 'high';
    if (!bullish && !bearish) continue;

    let name: string | null = null;
    if (abRatio >= 0.56 && abRatio <= 0.68 && xdRatio >= 0.72 && xdRatio <= 0.85 && bcRatio >= 0.35 && bcRatio <= 0.92) {
      name = 'Gartley';
    } else if (abRatio >= 0.35 && abRatio <= 0.54 && xdRatio >= 0.83 && xdRatio <= 0.94) {
      name = 'Bat';
    } else if (abRatio >= 0.72 && abRatio <= 0.85 && xdRatio >= 1.18 && xdRatio <= 1.38) {
      name = 'Butterfly';
    } else if (abRatio >= 0.35 && abRatio <= 0.66 && xdRatio >= 1.52 && xdRatio <= 1.72) {
      name = 'Crab';
    }

    if (name) {
      out.push({
        id: `harm-${name}-${d.index}`,
        category: 'harmonic',
        name: `${bullish ? 'Bullish' : 'Bearish'} ${name}`,
        bias: bullish ? 'bullish' : 'bearish',
        confidence: 70,
        startIndex: x.index,
        endIndex: d.index,
        triggerPrice: d.price,
        invalidationPrice: bullish ? d.price - avgAtr * 0.8 : d.price + avgAtr * 0.8,
        targetPrice: bullish ? d.price + Math.abs(c.price - d.price) * 0.618 : d.price - Math.abs(c.price - d.price) * 0.618,
        points: [
          { index: x.index, price: x.price, label: 'X' },
          { index: a.index, price: a.price, label: 'A' },
          { index: b.index, price: b.price, label: 'B' },
          { index: c.index, price: c.price, label: 'C' },
          { index: d.index, price: d.price, label: 'D' },
        ],
        detail: `XABCD Fib ratios AB/XA=${abRatio.toFixed(2)}, XD/XA=${xdRatio.toFixed(2)}.`,
      });
    }
  }
  return out.slice(-2);
}

function detectCandlesticks(candles: Candle[]): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  const n = candles.length;
  if (n < 8) return out;
  const c = candles[n - 1];
  const p = candles[n - 2];
  const pp = candles[n - 3];
  const body = (b: Candle) => Math.abs(b.close - b.open);
  const range = (b: Candle) => Math.max(1e-9, b.high - b.low);
  const upperWick = (b: Candle) => b.high - Math.max(b.open, b.close);
  const lowerWick = (b: Candle) => Math.min(b.open, b.close) - b.low;

  // Engulfing
  if (p.close < p.open && c.close > c.open && c.close >= p.open && c.open <= p.close && body(c) > body(p) * 1.05) {
    out.push({
      id: `cs-bull-eng-${n - 1}`,
      category: 'candlestick',
      name: 'Bullish Engulfing',
      bias: 'bullish',
      confidence: 69,
      startIndex: n - 2,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: Math.min(c.low, p.low),
      targetPrice: c.high + range(c) * 1.5,
      detail: 'Expansion green body fully engulfs prior bearish candle.',
    });
  } else if (p.close > p.open && c.close < c.open && c.open >= p.close && c.close <= p.open && body(c) > body(p) * 1.05) {
    out.push({
      id: `cs-bear-eng-${n - 1}`,
      category: 'candlestick',
      name: 'Bearish Engulfing',
      bias: 'bearish',
      confidence: 69,
      startIndex: n - 2,
      endIndex: n - 1,
      triggerPrice: c.low,
      invalidationPrice: Math.max(c.high, p.high),
      targetPrice: c.low - range(c) * 1.5,
      detail: 'Expansion red body fully engulfs prior bullish candle.',
    });
  }

  // Pin Bar / Hammer / Shooting Star
  if (lowerWick(c) > body(c) * 2 && upperWick(c) < body(c) * 0.8 && range(c) > c.atr * 0.6) {
    out.push({
      id: `cs-hammer-${n - 1}`,
      category: 'candlestick',
      name: 'Pin Bar / Hammer',
      bias: 'bullish',
      confidence: 65,
      startIndex: n - 1,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: c.low,
      detail: 'Long lower rejection wick absorbing sell pressure.',
    });
  } else if (upperWick(c) > body(c) * 2 && lowerWick(c) < body(c) * 0.8 && range(c) > c.atr * 0.6) {
    out.push({
      id: `cs-star-${n - 1}`,
      category: 'candlestick',
      name: 'Shooting Star',
      bias: 'bearish',
      confidence: 65,
      startIndex: n - 1,
      endIndex: n - 1,
      triggerPrice: c.low,
      invalidationPrice: c.high,
      detail: 'Long upper rejection wick signaling supply exhaustion.',
    });
  }

  // Doji
  if (body(c) / range(c) < 0.12 && range(c) > c.atr * 0.4) {
    out.push({
      id: `cs-doji-${n - 1}`,
      category: 'candlestick',
      name: 'Doji Indecision',
      bias: 'neutral',
      confidence: 58,
      startIndex: n - 1,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: c.low,
      detail: 'Open and close nearly equal — watch breakout direction.',
    });
  }

  // Morning Star / Evening Star
  if (
    pp.close < pp.open &&
    body(p) < range(pp) * 0.4 &&
    c.close > c.open &&
    c.close > (pp.open + pp.close) / 2
  ) {
    out.push({
      id: `cs-morning-${n - 1}`,
      category: 'candlestick',
      name: 'Morning Star',
      bias: 'bullish',
      confidence: 74,
      startIndex: n - 3,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: Math.min(pp.low, p.low, c.low),
      detail: '3-bar bullish reversal cluster clearing midpoint of drop.',
    });
  } else if (
    pp.close > pp.open &&
    body(p) < range(pp) * 0.4 &&
    c.close < c.open &&
    c.close < (pp.open + pp.close) / 2
  ) {
    out.push({
      id: `cs-evening-${n - 1}`,
      category: 'candlestick',
      name: 'Evening Star',
      bias: 'bearish',
      confidence: 74,
      startIndex: n - 3,
      endIndex: n - 1,
      triggerPrice: c.low,
      invalidationPrice: Math.max(pp.high, p.high, c.high),
      detail: '3-bar bearish reversal cluster rejecting prior rally.',
    });
  }

  // Three White Soldiers
  if (
    pp.close > pp.open &&
    p.close > p.open &&
    c.close > c.open &&
    p.close > pp.close &&
    c.close > p.close &&
    body(c) > range(c) * 0.55
  ) {
    out.push({
      id: `cs-3ws-${n - 1}`,
      category: 'candlestick',
      name: 'Three White Soldiers',
      bias: 'bullish',
      confidence: 72,
      startIndex: n - 3,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: p.low,
      detail: 'Three consecutive strong bullish expansion closes.',
    });
  }

  // Inside Bar & NR7
  if (c.high <= p.high && c.low >= p.low) {
    out.push({
      id: `cs-ib-${n - 1}`,
      category: 'candlestick',
      name: 'Inside Bar',
      bias: 'neutral',
      confidence: 62,
      startIndex: n - 2,
      endIndex: n - 1,
      triggerPrice: p.high,
      invalidationPrice: p.low,
      detail: 'Volatility contraction inside mother bar range.',
    });
  }
  const last7 = candles.slice(-7);
  const curRange = range(c);
  if (last7.every((b) => curRange <= range(b) + 1e-9)) {
    out.push({
      id: `cs-nr7-${n - 1}`,
      category: 'candlestick',
      name: 'NR7 Contraction',
      bias: 'neutral',
      confidence: 66,
      startIndex: n - 7,
      endIndex: n - 1,
      triggerPrice: c.high,
      invalidationPrice: c.low,
      detail: 'Narrowest range of the last 7 bars — coiled for breakout.',
    });
  }

  return out;
}

function detectSmcZones(candles: Candle[]): DetectedPattern[] {
  const out: DetectedPattern[] = [];
  const start = Math.max(2, candles.length - 55);
  const lastIdx = candles.length - 1;

  // Fair Value Gaps (FVG)
  for (let i = lastIdx; i >= start; i--) {
    const a = candles[i - 2];
    const b = candles[i - 1];
    const c = candles[i];
    const minGap = Math.max(1e-9, b.atr * 0.28);
    if (c.low - a.high > minGap) {
      out.push({
        id: `fvg-bull-${i}`,
        category: 'smc',
        name: 'Bullish FVG',
        bias: 'bullish',
        confidence: 70,
        startIndex: i - 2,
        endIndex: lastIdx,
        zoneLow: a.high,
        zoneHigh: c.low,
        triggerPrice: c.low,
        invalidationPrice: a.high,
        detail: 'Unfilled upside displacement imbalance zone.',
      });
    } else if (a.low - c.high > minGap) {
      out.push({
        id: `fvg-bear-${i}`,
        category: 'smc',
        name: 'Bearish FVG',
        bias: 'bearish',
        confidence: 70,
        startIndex: i - 2,
        endIndex: lastIdx,
        zoneLow: c.high,
        zoneHigh: a.low,
        triggerPrice: c.high,
        invalidationPrice: a.low,
        detail: 'Unfilled downside displacement imbalance zone.',
      });
    }
    if (out.length >= 4) break;
  }

  // Order Blocks (last opposite candle before an impulsive break > 1.8x ATR)
  const obStart = Math.max(1, candles.length - 45);
  let obCount = 0;
  for (let i = candles.length - 2; i >= obStart && obCount < 2; i--) {
    const cur = candles[i];
    const next = candles[i + 1];
    const impulse = next.close - next.open;
    if (cur.close < cur.open && impulse > Math.max(1e-9, next.atr * 1.35)) {
      out.push({
        id: `ob-bull-${i}`,
        category: 'smc',
        name: 'Bullish Order Block',
        bias: 'bullish',
        confidence: 75,
        startIndex: i,
        endIndex: lastIdx,
        zoneLow: cur.low,
        zoneHigh: cur.high,
        triggerPrice: cur.high,
        invalidationPrice: cur.low,
        detail: 'Institutional demand origin preceding upside impulse.',
      });
      obCount++;
    } else if (cur.close > cur.open && impulse < -Math.max(1e-9, next.atr * 1.35)) {
      out.push({
        id: `ob-bear-${i}`,
        category: 'smc',
        name: 'Bearish Order Block',
        bias: 'bearish',
        confidence: 75,
        startIndex: i,
        endIndex: lastIdx,
        zoneLow: cur.low,
        zoneHigh: cur.high,
        triggerPrice: cur.low,
        invalidationPrice: cur.high,
        detail: 'Institutional supply origin preceding downside impulse.',
      });
      obCount++;
    }
  }

  return out;
}

/**
 * Runs all chart, harmonic, candlestick, and SMC pattern detectors on the active candle series.
 */
export function detectAllPatterns(candles: Candle[]): DetectedPattern[] {
  if (candles.length < 20) return [];
  const lastIdx = candles.length - 1;
  const atrSlice = candles.slice(-30);
  const avgAtr = atrSlice.reduce((s, c) => s + Math.max(1e-9, c.atr), 0) / Math.max(1, atrSlice.length);
  const pivots = findPivots(candles, 3);

  const combined: DetectedPattern[] = [
    ...detectDoubleTriple(pivots, lastIdx, avgAtr),
    ...detectHeadAndShoulders(pivots, lastIdx, avgAtr),
    ...detectTrianglesWedgesFlags(candles, pivots, avgAtr),
    ...detectHarmonics(pivots, avgAtr),
    ...detectCandlesticks(candles),
    ...detectSmcZones(candles),
  ];

  // Deduplicate by id and keep highest-confidence top 14
  const seen = new Set<string>();
  return combined
    .filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    })
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 14);
}
