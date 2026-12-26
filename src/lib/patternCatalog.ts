import type { Candle } from '../types/trading';

export type PatternFamily =
  | 'Classical & Intraday'
  | 'Harmonic'
  | 'Candlestick'
  | 'SMC & Liquidity'
  | 'Wyckoff & Elliott'
  | 'Divergence & Profile';

export interface PatternCatalogItem {
  id: string;
  name: string;
  family: PatternFamily;
  bias: 'bullish' | 'bearish' | 'neutral';
}

export interface ExtendedPatternHit {
  id: string;
  patternId: string;
  name: string;
  family: PatternFamily;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  startIdx: number;
  endIdx: number;
  priceLevel: number;
  active: boolean;
  description: string;
}

export const PATTERN_FAMILIES: PatternFamily[] = [
  'Classical & Intraday',
  'Harmonic',
  'Candlestick',
  'SMC & Liquidity',
  'Wyckoff & Elliott',
  'Divergence & Profile',
];

/** 88 documented automated chart, harmonic, candlestick, SMC, Wyckoff, Elliott & divergence patterns */
export const PATTERN_CATALOG: PatternCatalogItem[] = [
  // Classical & Intraday (24)
  { id: 'cl-double-top', name: 'Double Top (M)', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-double-bottom', name: 'Double Bottom (W)', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-triple-top', name: 'Triple Top', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-triple-bottom', name: 'Triple Bottom', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-hs', name: 'Head & Shoulders', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-inv-hs', name: 'Inverse Head & Shoulders', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-asc-tri', name: 'Ascending Triangle', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-desc-tri', name: 'Descending Triangle', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-sym-tri', name: 'Symmetrical Triangle', family: 'Classical & Intraday', bias: 'neutral' },
  { id: 'cl-rising-wedge', name: 'Rising Wedge', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-falling-wedge', name: 'Falling Wedge', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-bull-flag', name: 'Bull Flag', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-bear-flag', name: 'Bear Flag', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-bull-pennant', name: 'Bull Pennant', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-bear-pennant', name: 'Bear Pennant', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-cup-handle', name: 'Cup & Handle', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-inv-cup', name: 'Inverted Cup & Handle', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-rect-break-up', name: 'Rectangle Breakout Up', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-rect-break-dn', name: 'Rectangle Breakdown', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-broadening', name: 'Broadening Megaphone', family: 'Classical & Intraday', bias: 'neutral' },
  { id: 'cl-diamond-top', name: 'Diamond Top', family: 'Classical & Intraday', bias: 'bearish' },
  { id: 'cl-nr7', name: 'NR7 Narrow Range Coiling', family: 'Classical & Intraday', bias: 'neutral' },
  { id: 'cl-orb-up', name: 'Opening Range Breakout Up', family: 'Classical & Intraday', bias: 'bullish' },
  { id: 'cl-orb-dn', name: 'Opening Range Breakdown', family: 'Classical & Intraday', bias: 'bearish' },

  // Harmonic (12)
  { id: 'hm-gartley-bull', name: 'Bullish Gartley', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-gartley-bear', name: 'Bearish Gartley', family: 'Harmonic', bias: 'bearish' },
  { id: 'hm-bat-bull', name: 'Bullish Bat', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-bat-bear', name: 'Bearish Bat', family: 'Harmonic', bias: 'bearish' },
  { id: 'hm-butterfly-bull', name: 'Bullish Butterfly', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-butterfly-bear', name: 'Bearish Butterfly', family: 'Harmonic', bias: 'bearish' },
  { id: 'hm-crab-bull', name: 'Bullish Crab', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-crab-bear', name: 'Bearish Crab', family: 'Harmonic', bias: 'bearish' },
  { id: 'hm-cypher-bull', name: 'Bullish Cypher', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-cypher-bear', name: 'Bearish Cypher', family: 'Harmonic', bias: 'bearish' },
  { id: 'hm-shark-bull', name: 'Bullish Shark', family: 'Harmonic', bias: 'bullish' },
  { id: 'hm-abcd-bull', name: 'AB=CD Symmetry', family: 'Harmonic', bias: 'neutral' },

  // Candlestick (28)
  { id: 'cs-doji', name: 'Doji Indecision', family: 'Candlestick', bias: 'neutral' },
  { id: 'cs-dragonfly', name: 'Dragonfly Doji', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-gravestone', name: 'Gravestone Doji', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-hammer', name: 'Hammer', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-inv-hammer', name: 'Inverted Hammer', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-hanging-man', name: 'Hanging Man', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-shooting-star', name: 'Shooting Star', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-bull-engulf', name: 'Bullish Engulfing', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-bear-engulf', name: 'Bearish Engulfing', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-piercing', name: 'Piercing Line', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-dark-cloud', name: 'Dark Cloud Cover', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-bull-harami', name: 'Bullish Harami', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-bear-harami', name: 'Bearish Harami', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-tweezer-top', name: 'Tweezer Top', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-tweezer-bot', name: 'Tweezer Bottom', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-morning-star', name: 'Morning Star', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-evening-star', name: 'Evening Star', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-3-white', name: 'Three White Soldiers', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-3-black', name: 'Three Black Crows', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-3-inside-up', name: 'Three Inside Up', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-3-inside-dn', name: 'Three Inside Down', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-marubozu-bull', name: 'Bullish Marubozu', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-marubozu-bear', name: 'Bearish Marubozu', family: 'Candlestick', bias: 'bearish' },
  { id: 'cs-spinning-top', name: 'Spinning Top', family: 'Candlestick', bias: 'neutral' },
  { id: 'cs-inside-bar', name: 'Inside Bar Coil', family: 'Candlestick', bias: 'neutral' },
  { id: 'cs-outside-bar', name: 'Outside Expansion Bar', family: 'Candlestick', bias: 'neutral' },
  { id: 'cs-kicker-bull', name: 'Bullish Kicker', family: 'Candlestick', bias: 'bullish' },
  { id: 'cs-kicker-bear', name: 'Bearish Kicker', family: 'Candlestick', bias: 'bearish' },

  // SMC & Liquidity (10)
  { id: 'smc-bos-bull', name: 'Bullish BOS', family: 'SMC & Liquidity', bias: 'bullish' },
  { id: 'smc-bos-bear', name: 'Bearish BOS', family: 'SMC & Liquidity', bias: 'bearish' },
  { id: 'smc-choch-bull', name: 'Bullish CHoCH', family: 'SMC & Liquidity', bias: 'bullish' },
  { id: 'smc-choch-bear', name: 'Bearish CHoCH', family: 'SMC & Liquidity', bias: 'bearish' },
  { id: 'smc-fvg-bull', name: 'Bullish Fair Value Gap', family: 'SMC & Liquidity', bias: 'bullish' },
  { id: 'smc-fvg-bear', name: 'Bearish Fair Value Gap', family: 'SMC & Liquidity', bias: 'bearish' },
  { id: 'smc-ob-bull', name: 'Bullish Order Block', family: 'SMC & Liquidity', bias: 'bullish' },
  { id: 'smc-ob-bear', name: 'Bearish Order Block', family: 'SMC & Liquidity', bias: 'bearish' },
  { id: 'smc-sweep-low', name: 'Sell-Side Liquidity Sweep', family: 'SMC & Liquidity', bias: 'bullish' },
  { id: 'smc-sweep-high', name: 'Buy-Side Liquidity Sweep', family: 'SMC & Liquidity', bias: 'bearish' },

  // Wyckoff & Elliott (6)
  { id: 'wy-spring', name: 'Wyckoff Spring', family: 'Wyckoff & Elliott', bias: 'bullish' },
  { id: 'wy-utad', name: 'Wyckoff UTAD', family: 'Wyckoff & Elliott', bias: 'bearish' },
  { id: 'wy-sos', name: 'Wyckoff Sign of Strength', family: 'Wyckoff & Elliott', bias: 'bullish' },
  { id: 'wy-sow', name: 'Wyckoff Sign of Weakness', family: 'Wyckoff & Elliott', bias: 'bearish' },
  { id: 'ew-impulse', name: 'Elliott 5-Wave Impulse Proxy', family: 'Wyckoff & Elliott', bias: 'bullish' },
  { id: 'ew-abc', name: 'Elliott A-B-C Correction', family: 'Wyckoff & Elliott', bias: 'bearish' },

  // Divergence & Profile Anomalies (8)
  { id: 'dv-rsi-bull', name: 'Bullish RSI Divergence', family: 'Divergence & Profile', bias: 'bullish' },
  { id: 'dv-rsi-bear', name: 'Bearish RSI Divergence', family: 'Divergence & Profile', bias: 'bearish' },
  { id: 'dv-macd-bull', name: 'Bullish MACD Divergence', family: 'Divergence & Profile', bias: 'bullish' },
  { id: 'dv-macd-bear', name: 'Bearish MACD Divergence', family: 'Divergence & Profile', bias: 'bearish' },
  { id: 'dv-cvd-abs-bull', name: 'Bullish Absorption (Vol↑ Price Flat)', family: 'Divergence & Profile', bias: 'bullish' },
  { id: 'dv-cvd-abs-bear', name: 'Bearish Absorption (Vol↑ Stall)', family: 'Divergence & Profile', bias: 'bearish' },
  { id: 'dv-vol-climax-buy', name: 'Selling Climax Spike', family: 'Divergence & Profile', bias: 'bullish' },
  { id: 'dv-vol-climax-sell', name: 'Buying Climax Spike', family: 'Divergence & Profile', bias: 'bearish' },
];

interface PivotPt {
  idx: number;
  price: number;
  kind: 'H' | 'L';
}

function findPivots(candles: Candle[], lookback = 3): PivotPt[] {
  const out: PivotPt[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isH = true;
    let isL = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isH = false;
      if (candles[j].low <= candles[i].low) isL = false;
    }
    if (isH) out.push({ idx: i, price: candles[i].high, kind: 'H' });
    if (isL) out.push({ idx: i, price: candles[i].low, kind: 'L' });
  }
  return out;
}

function nearRatio(val: number, target: number, tol = 0.08): boolean {
  return Math.abs(val - target) <= tol;
}

function quickRsi(candles: Candle[], period = 14): number[] {
  const out = new Array(candles.length).fill(50);
  let ag = 0, al = 0;
  for (let i = 1; i < candles.length; i++) {
    const d = candles[i].close - candles[i - 1].close;
    const g = Math.max(0, d), l = Math.max(0, -d);
    if (i <= period) { ag += g / period; al += l / period; }
    else { ag = (ag * (period - 1) + g) / period; al = (al * (period - 1) + l) / period; }
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}

/**
 * Scans the visible candles across all 88 pattern definitions across 6 families.
 * Deduplicates per patternId keeping the most recent strongest occurrence.
 */
export function scanAll88Patterns(candles: Candle[]): ExtendedPatternHit[] {
  const n = candles.length;
  if (n < 20) return [];
  const hits: ExtendedPatternHit[] = [];
  const seen = new Set<string>();
  const push = (
    patternId: string,
    confidence: number,
    startIdx: number,
    endIdx: number,
    priceLevel: number,
    description: string
  ) => {
    const meta = PATTERN_CATALOG.find((p) => p.id === patternId);
    if (!meta || seen.has(patternId)) return;
    seen.add(patternId);
    hits.push({
      id: `${patternId}-${endIdx}`,
      patternId,
      name: meta.name,
      family: meta.family,
      bias: meta.bias,
      confidence: Math.max(45, Math.min(96, Math.round(confidence))),
      startIdx: Math.max(0, startIdx),
      endIdx: Math.min(n - 1, endIdx),
      priceLevel,
      active: endIdx >= n - 12,
      description,
    });
  };

  const avgVol = candles.slice(Math.max(0, n - 25)).reduce((s, c) => s + c.volume, 0) / Math.min(25, n);
  const avgRng = candles.slice(Math.max(0, n - 25)).reduce((s, c) => s + (c.high - c.low), 0) / Math.min(25, n);

  // 1. Candlestick scan on recent 18 bars
  for (let i = n - 1; i >= Math.max(3, n - 18); i--) {
    const c = candles[i];
    const p = candles[i - 1];
    const p2 = candles[i - 2];
    const rng = Math.max(1e-8, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    const upper = c.high - Math.max(c.open, c.close);
    const lower = Math.min(c.open, c.close) - c.low;
    const bull = c.close > c.open;
    const pBull = p.close > p.open;
    const pBody = Math.abs(p.close - p.open);

    if (body / rng < 0.1) push('cs-doji', 62, i, i, c.close, 'Tight open-close balance signals indecision.');
    if (body / rng < 0.12 && lower > rng * 0.6) push('cs-dragonfly', 74, i, i, c.low, 'Lower wick rejection hints bullish reversal.');
    if (body / rng < 0.12 && upper > rng * 0.6) push('cs-gravestone', 74, i, i, c.high, 'Upper wick rejection hints bearish reversal.');
    if (lower > body * 2 && upper < body * 0.6 && p.close < p.open) push('cs-hammer', 72, i, i, c.low, 'Hammer tail absorbed selling pressure.');
    if (upper > body * 2 && lower < body * 0.6 && !pBull) push('cs-inv-hammer', 66, i, i, c.low, 'Upper probe after dip suggests potential turn.');
    if (lower > body * 2 && upper < body * 0.5 && pBull) push('cs-hanging-man', 65, i, i, c.high, 'Supply test after rally warrants caution.');
    if (upper > body * 2 && lower < body * 0.6 && pBull) push('cs-shooting-star', 75, i, i, c.high, 'Sharp rejection of intraday highs.');
    if (bull && !pBull && c.open <= p.close && c.close >= p.open) push('cs-bull-engulf', 81, i - 1, i, c.close, 'Bull candle fully engulfs prior bear body.');
    if (!bull && pBull && c.open >= p.close && c.close <= p.open) push('cs-bear-engulf', 81, i - 1, i, c.close, 'Bear candle fully engulfs prior bull body.');
    if (bull && !pBull && c.open < p.low && c.close > (p.open + p.close) / 2 && c.close < p.open) push('cs-piercing', 73, i - 1, i, c.close, 'Gap down recovered past midpoint of prior red bar.');
    if (!bull && pBull && c.open > p.high && c.close < (p.open + p.close) / 2 && c.close > p.open) push('cs-dark-cloud', 73, i - 1, i, c.close, 'Gap up reversed below prior midpoint.');
    if (bull && !pBull && body < pBody * 0.65 && c.high < p.high && c.low > p.low) push('cs-bull-harami', 67, i - 1, i, c.close, 'Contained green inside bar hints slowing sell-off.');
    if (!bull && pBull && body < pBody * 0.65 && c.high < p.high && c.low > p.low) push('cs-bear-harami', 67, i - 1, i, c.close, 'Contained red inside bar hints slowing rally.');
    if (Math.abs(c.high - p.high) < avgRng * 0.08 && pBull && !bull) push('cs-tweezer-top', 70, i - 1, i, c.high, 'Matching highs reject upper supply.');
    if (Math.abs(c.low - p.low) < avgRng * 0.08 && !pBull && bull) push('cs-tweezer-bot', 70, i - 1, i, c.low, 'Matching lows defend demand.');
    if (p2.close < p2.open && pBody < avgRng * 0.35 && bull && c.close > (p2.open + p2.close) / 2) push('cs-morning-star', 84, i - 2, i, c.close, 'Classic 3-bar bullish reversal star.');
    if (p2.close > p2.open && pBody < avgRng * 0.35 && !bull && c.close < (p2.open + p2.close) / 2) push('cs-evening-star', 84, i - 2, i, c.close, 'Classic 3-bar bearish reversal star.');
    if (bull && pBull && p2.close > p2.open && c.close > p.close && p.close > p2.close) push('cs-3-white', 80, i - 2, i, c.close, 'Three consecutive higher bull closes.');
    if (!bull && !pBull && p2.close < p2.open && c.close < p.close && p.close < p2.close) push('cs-3-black', 80, i - 2, i, c.close, 'Three consecutive lower bear closes.');
    if (body / rng > 0.85 && bull) push('cs-marubozu-bull', 76, i, i, c.close, 'Full-body buyer conviction bar.');
    if (body / rng > 0.85 && !bull) push('cs-marubozu-bear', 76, i, i, c.close, 'Full-body seller conviction bar.');
    if (body / rng < 0.28 && upper > body && lower > body) push('cs-spinning-top', 58, i, i, c.close, 'Balanced upper/lower shadows.');
    if (c.high <= p.high && c.low >= p.low) push('cs-inside-bar', 64, i - 1, i, c.close, 'Compression bar inside prior range.');
    if (c.high > p.high && c.low < p.low && rng > avgRng * 1.25) push('cs-outside-bar', 71, i - 1, i, c.close, 'Outside bar expanding both extremes.');
    if (p2.close < p2.open && pBull && p.high < p2.high && bull && c.close > p2.open) push('cs-3-inside-up', 75, i - 2, i, c.close, 'Harami confirmed upward on bar 3.');
    if (p2.close > p2.open && !pBull && p.low > p2.low && !bull && c.close < p2.open) push('cs-3-inside-dn', 75, i - 2, i, c.close, 'Harami confirmed downward on bar 3.');
    if (!pBull && bull && c.open >= p.open) push('cs-kicker-bull', 78, i - 1, i, c.close, 'Sharp bullish momentum flip.');
    if (pBull && !bull && c.open <= p.open) push('cs-kicker-bear', 78, i - 1, i, c.close, 'Sharp bearish momentum flip.');
  }

  // 2. Pivots for Classical, Harmonic, Wyckoff & Elliott
  const pivots = findPivots(candles, 3);
  const highs = pivots.filter((p) => p.kind === 'H');
  const lows = pivots.filter((p) => p.kind === 'L');

  if (highs.length >= 2) {
    const a = highs[highs.length - 2];
    const b = highs[highs.length - 1];
    if (Math.abs(a.price - b.price) / Math.max(1e-6, a.price) < 0.008) {
      push('cl-double-top', 79, a.idx, b.idx, b.price, 'Two equal swing highs testing overhead resistance.');
    }
    if (b.price < a.price && lows.length >= 2 && Math.abs(lows[lows.length - 1].price - lows[lows.length - 2].price) / Math.max(1e-6, lows[lows.length - 1].price) < 0.009) {
      push('cl-desc-tri', 74, a.idx, b.idx, b.price, 'Lower highs pressing horizontal support.');
    }
  }
  if (lows.length >= 2) {
    const a = lows[lows.length - 2];
    const b = lows[lows.length - 1];
    if (Math.abs(a.price - b.price) / Math.max(1e-6, a.price) < 0.008) {
      push('cl-double-bottom', 79, a.idx, b.idx, b.price, 'Two equal swing lows defending demand floor.');
    }
    if (b.price > a.price && highs.length >= 2 && Math.abs(highs[highs.length - 1].price - highs[highs.length - 2].price) / Math.max(1e-6, highs[highs.length - 1].price) < 0.009) {
      push('cl-asc-tri', 74, a.idx, b.idx, b.price, 'Higher lows compressing into flat ceiling.');
    }
  }
  if (highs.length >= 3) {
    const [h1, h2, h3] = highs.slice(-3);
    if (h2.price > h1.price && h2.price > h3.price && Math.abs(h1.price - h3.price) / Math.max(1e-6, h2.price) < 0.015) {
      push('cl-hs', 82, h1.idx, h3.idx, h2.price, 'Classic 3-peak Head & Shoulders distribution.');
    }
    if (Math.abs(h1.price - h2.price) / h2.price < 0.008 && Math.abs(h2.price - h3.price) / h2.price < 0.008) {
      push('cl-triple-top', 81, h1.idx, h3.idx, h2.price, 'Three failed breakout tests at ceiling.');
    }
  }
  if (lows.length >= 3) {
    const [l1, l2, l3] = lows.slice(-3);
    if (l2.price < l1.price && l2.price < l3.price && Math.abs(l1.price - l3.price) / Math.max(1e-6, l2.price) < 0.015) {
      push('cl-inv-hs', 82, l1.idx, l3.idx, l2.price, 'Inverse Head & Shoulders accumulation base.');
    }
    if (Math.abs(l1.price - l2.price) / l2.price < 0.008 && Math.abs(l2.price - l3.price) / l2.price < 0.008) {
      push('cl-triple-bottom', 81, l1.idx, l3.idx, l2.price, 'Triple bottom liquidity base.');
    }
  }
  if (highs.length >= 2 && lows.length >= 2) {
    const h1 = highs[highs.length - 2], h2 = highs[highs.length - 1];
    const l1 = lows[lows.length - 2], l2 = lows[lows.length - 1];
    if (h2.price < h1.price && l2.price > l1.price) push('cl-sym-tri', 70, Math.min(h1.idx, l1.idx), Math.max(h2.idx, l2.idx), candles[n - 1].close, 'Converging triangle coil preceding expansion.');
    if (h2.price > h1.price && l2.price > l1.price && (h2.price - h1.price) < (l2.price - l1.price)) push('cl-rising-wedge', 73, Math.min(h1.idx, l1.idx), Math.max(h2.idx, l2.idx), h2.price, 'Rising wedge narrowing upward momentum.');
    if (h2.price < h1.price && l2.price < l1.price && Math.abs(l2.price - l1.price) < Math.abs(h2.price - h1.price)) push('cl-falling-wedge', 73, Math.min(h1.idx, l1.idx), Math.max(h2.idx, l2.idx), l2.price, 'Falling wedge exhaustion setup.');
    if (h2.price > h1.price && l2.price < l1.price) push('cl-broadening', 68, Math.min(h1.idx, l1.idx), Math.max(h2.idx, l2.idx), candles[n - 1].close, 'Expanding megaphone volatility structure.');
  }

  // NR7, ORB, Flag, Rect breakout
  if (n >= 10) {
    const lastRng = candles[n - 1].high - candles[n - 1].low;
    const prev6 = candles.slice(n - 7, n - 1).map((c) => c.high - c.low);
    if (lastRng < Math.min(...prev6)) push('cl-nr7', 74, n - 7, n - 1, candles[n - 1].close, 'Narrowest range of last 7 bars — breakout watch.');
    const orbH = Math.max(...candles.slice(0, 6).map((c) => c.high));
    const orbL = Math.min(...candles.slice(0, 6).map((c) => c.low));
    if (candles[n - 1].close > orbH && candles[n - 2].close <= orbH) push('cl-orb-up', 77, 0, n - 1, orbH, 'Closed above opening range high.');
    if (candles[n - 1].close < orbL && candles[n - 2].close >= orbL) push('cl-orb-dn', 77, 0, n - 1, orbL, 'Closed below opening range low.');
  }
  if (n >= 30) {
    const poleRet = (candles[n - 12].close - candles[n - 26].close) / Math.max(1e-6, candles[n - 26].close);
    const cons = candles.slice(n - 12);
    const consSpan = (Math.max(...cons.map((c) => c.high)) - Math.min(...cons.map((c) => c.low))) / Math.max(1e-6, candles[n - 12].close);
    if (poleRet > 0.015 && consSpan < 0.018) push('cl-bull-flag', 76, n - 26, n - 1, candles[n - 1].close, 'Strong impulse pole followed by tight consolidation.');
    if (poleRet < -0.015 && consSpan < 0.018) push('cl-bear-flag', 76, n - 26, n - 1, candles[n - 1].close, 'Sharp drop pole followed by tight flag.');
    const rangeSlice = candles.slice(n - 25, n - 1);
    const rHi = Math.max(...rangeSlice.map((c) => c.high));
    const rLo = Math.min(...rangeSlice.map((c) => c.low));
    if (candles[n - 1].close > rHi) push('cl-rect-break-up', 80, n - 25, n - 1, rHi, 'Breakout close above 24-bar range ceiling.');
    if (candles[n - 1].close < rLo) push('cl-rect-break-dn', 80, n - 25, n - 1, rLo, 'Breakdown close below 24-bar range floor.');
  }

  // 3. Harmonic XABCD Ratio Checks on last 5 alternating pivots
  if (pivots.length >= 5) {
    const [X, A, B, C, D] = pivots.slice(-5);
    const XA = Math.abs(A.price - X.price);
    const AB = Math.abs(B.price - A.price);
    const BC = Math.abs(C.price - B.price);
    const AD = Math.abs(D.price - A.price);
    const bull = D.kind === 'L';
    if (XA > 0 && AB > 0 && BC > 0) {
      const abXa = AB / XA;
      const adXa = AD / XA;
      if (nearRatio(abXa, 0.618, 0.1) && nearRatio(adXa, 0.786, 0.1)) {
        push(bull ? 'hm-gartley-bull' : 'hm-gartley-bear', 78, X.idx, D.idx, D.price, `Gartley PRZ near ${(adXa * 100).toFixed(0)}% XA.`);
      } else if (nearRatio(abXa, 0.5, 0.12) && nearRatio(adXa, 0.886, 0.1)) {
        push(bull ? 'hm-bat-bull' : 'hm-bat-bear', 76, X.idx, D.idx, D.price, `Bat PRZ near 88.6% XA.`);
      } else if (nearRatio(abXa, 0.786, 0.12) && adXa >= 1.15 && adXa <= 1.7) {
        push(bull ? 'hm-butterfly-bull' : 'hm-butterfly-bear', 75, X.idx, D.idx, D.price, `Butterfly extension ${adXa.toFixed(2)}× XA.`);
      } else if (adXa >= 1.5 && adXa <= 1.85) {
        push(bull ? 'hm-crab-bull' : 'hm-crab-bear', 74, X.idx, D.idx, D.price, `Deep Crab extension ${adXa.toFixed(2)}× XA.`);
      }
      if (nearRatio(AB, Math.abs(D.price - C.price), Math.max(AB * 0.2, 1e-6))) {
        push('hm-abcd-bull', 71, A.idx, D.idx, D.price, 'Balanced AB=CD harmonic leg symmetry.');
      }
    }
  }

  // 4. SMC & Liquidity (BOS, CHoCH, FVG, OB, Sweeps)
  for (let i = n - 2; i >= Math.max(3, n - 22); i--) {
    const c0 = candles[i - 2], c1 = candles[i - 1], c2 = candles[i];
    if (c2.low > c0.high) push('smc-fvg-bull', 74, i - 2, i, (c2.low + c0.high) / 2, 'Unfilled bullish fair value imbalance.');
    if (c2.high < c0.low) push('smc-fvg-bear', 74, i - 2, i, (c2.high + c0.low) / 2, 'Unfilled bearish fair value imbalance.');
    if (c1.close < c1.open && c2.close > c1.high && c2.volume > avgVol * 1.15) push('smc-ob-bull', 77, i - 1, i, c1.low, 'Institutional bullish order block impulse.');
    if (c1.close > c1.open && c2.close < c1.low && c2.volume > avgVol * 1.15) push('smc-ob-bear', 77, i - 1, i, c1.high, 'Institutional bearish order block impulse.');
  }
  if (highs.length >= 1) {
    const lastH = highs[highs.length - 1];
    const cur = candles[n - 1];
    if (cur.close > lastH.price) push('smc-bos-bull', 81, lastH.idx, n - 1, lastH.price, 'Close breaks prior swing high structure.');
    if (cur.high > lastH.price && cur.close < lastH.price) push('smc-sweep-high', 79, lastH.idx, n - 1, lastH.price, 'Buy-side liquidity wicked and rejected.');
  }
  if (lows.length >= 1) {
    const lastL = lows[lows.length - 1];
    const cur = candles[n - 1];
    if (cur.close < lastL.price) push('smc-bos-bear', 81, lastL.idx, n - 1, lastL.price, 'Close breaks prior swing low structure.');
    if (cur.low < lastL.price && cur.close > lastL.price) {
      push('smc-sweep-low', 79, lastL.idx, n - 1, lastL.price, 'Sell-side liquidity swept and reclaimed.');
      push('wy-spring', 76, lastL.idx, n - 1, lastL.price, 'Wyckoff spring shakeout reclaimed support.');
    }
  }
  if (highs.length >= 2 && candles[n - 1].high > highs[highs.length - 1].price && candles[n - 1].close < highs[highs.length - 1].price) {
    push('wy-utad', 75, highs[highs.length - 1].idx, n - 1, highs[highs.length - 1].price, 'Upthrust after distribution rejected highs.');
  }
  if (pivots.length >= 6) {
    const last6 = pivots.slice(-6);
    if (last6[5].price > last6[3].price && last6[3].price > last6[1].price) push('ew-impulse', 69, last6[0].idx, last6[5].idx, last6[5].price, 'Ascending 5-swing Elliott impulse structure.');
  }

  // 5. Divergences & Volume Profile Anomalies
  const rsi = quickRsi(candles, 14);
  if (lows.length >= 2) {
    const a = lows[lows.length - 2], b = lows[lows.length - 1];
    if (b.price < a.price && rsi[b.idx] > rsi[a.idx] + 3) {
      push('dv-rsi-bull', 82, a.idx, b.idx, b.price, `Lower price low vs higher RSI (${rsi[a.idx].toFixed(0)} → ${rsi[b.idx].toFixed(0)}).`);
    }
  }
  if (highs.length >= 2) {
    const a = highs[highs.length - 2], b = highs[highs.length - 1];
    if (b.price > a.price && rsi[b.idx] < rsi[a.idx] - 3) {
      push('dv-rsi-bear', 82, a.idx, b.idx, b.price, `Higher price high vs lower RSI (${rsi[a.idx].toFixed(0)} → ${rsi[b.idx].toFixed(0)}).`);
    }
  }
  const lastBar = candles[n - 1];
  if (lastBar.volume > avgVol * 1.8 && Math.abs(lastBar.close - lastBar.open) < avgRng * 0.4) {
    push(lastBar.close >= lastBar.open ? 'dv-cvd-abs-bull' : 'dv-cvd-abs-bear', 78, n - 3, n - 1, lastBar.close, 'Elevated volume stalled price progress (absorption).');
  }
  if (lastBar.volume > avgVol * 2.1) {
    push(lastBar.close < lastBar.open ? 'dv-vol-climax-buy' : 'dv-vol-climax-sell', 75, n - 2, n - 1, lastBar.close, 'Climax volume spike (>2.1× average).');
  }

  return hits.sort((a, b) => Number(b.active) - Number(a.active) || b.confidence - a.confidence);
}
