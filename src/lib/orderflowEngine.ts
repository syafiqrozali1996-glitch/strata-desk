import type { Candle, CryptoTradePrint, OrderBookDepthSnapshot } from '../types/trading';

export interface FootprintPriceLevel {
  price: number;
  bidVol: number;
  askVol: number;
  delta: number;
  imbalance: 'buy' | 'sell' | null;
}

export interface FootprintBar {
  time: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  totalVolume: number;
  netDelta: number;
  pocPrice: number;
  source: 'live-ticks' | 'proxy';
  levels: FootprintPriceLevel[];
}

export interface DepthHeatmapColumn {
  timeMs: number;
  levels: Array<{ price: number; side: 'bid' | 'ask'; intensity: number; size: number }>;
  source: 'live-l2' | 'simulated-l2';
}

/**
 * Builds price-by-volume footprint bars.
 * Uses real WebSocket trade prints when available for the bar's time window (live-ticks),
 * and honestly falls back to a triangular bar-profile distribution labeled 'proxy'.
 */
export function buildFootprintBars(
  candles: Candle[],
  recentTrades: CryptoTradePrint[],
  priceDecimals: number,
  rowCount = 6,
  maxBars = 8
): FootprintBar[] {
  const slice = candles.slice(-maxBars);
  if (slice.length === 0) return [];

  const stepMs =
    slice.length >= 2
      ? Math.max(60_000, slice[slice.length - 1].time - slice[slice.length - 2].time)
      : 60_000;

  return slice.map((c, idx) => {
    const barStart = c.time;
    const barEnd = idx < slice.length - 1 ? slice[idx + 1].time : c.time + stepMs;
    const range = Math.max(c.high - c.low, Math.pow(10, -priceDecimals) * Math.max(1, rowCount));
    const bucketSize = range / rowCount;

    const matchingTrades = recentTrades.filter((t) => t.timeMs >= barStart && t.timeMs < barEnd);
    const useLive = matchingTrades.length >= 3;

    const buckets = Array.from({ length: rowCount }, (_, i) => {
      const price = Number((c.low + bucketSize * (i + 0.5)).toFixed(priceDecimals));
      return { price, bidVol: 0, askVol: 0 };
    });

    if (useLive) {
      for (const tr of matchingTrades) {
        const rawIdx = Math.floor((tr.price - c.low) / Math.max(1e-9, bucketSize));
        const bi = Math.max(0, Math.min(rowCount - 1, rawIdx));
        if (tr.side === 'buy') buckets[bi].askVol += tr.size;
        else buckets[bi].bidVol += tr.size;
      }
    } else {
      // Triangular bell-shaped volume proxy biased toward close direction
      const bodyMid = (c.open + c.close) / 2;
      const weights = buckets.map((b) => {
        const dist = Math.abs(b.price - bodyMid) / Math.max(1e-9, range);
        return Math.max(0.18, 1 - dist * 1.15);
      });
      const wSum = weights.reduce((s, w) => s + w, 0) || 1;
      for (let i = 0; i < rowCount; i++) {
        const frac = weights[i] / wSum;
        const barVol = c.volume * frac;
        const posBias = (i / Math.max(1, rowCount - 1) - 0.5) * 0.14;
        const localBuy = Math.min(0.88, Math.max(0.12, c.buyRatio + posBias));
        buckets[i].askVol = barVol * localBuy;
        buckets[i].bidVol = barVol * (1 - localBuy);
      }
    }

    let pocPrice = c.close;
    let maxLvlVol = -1;
    let netDelta = 0;
    let totalVolume = 0;

    const levels: FootprintPriceLevel[] = buckets
      .map((b) => {
        const lvlTotal = b.askVol + b.bidVol;
        const delta = b.askVol - b.bidVol;
        if (lvlTotal > maxLvlVol) {
          maxLvlVol = lvlTotal;
          pocPrice = b.price;
        }
        netDelta += delta;
        totalVolume += lvlTotal;

        let imbalance: 'buy' | 'sell' | null = null;
        if (b.askVol > b.bidVol * 2.15 && lvlTotal > 0) imbalance = 'buy';
        else if (b.bidVol > b.askVol * 2.15 && lvlTotal > 0) imbalance = 'sell';

        return {
          price: b.price,
          bidVol: Number(b.bidVol.toFixed(b.bidVol < 10 ? 3 : 0)),
          askVol: Number(b.askVol.toFixed(b.askVol < 10 ? 3 : 0)),
          delta: Number(delta.toFixed(Math.abs(delta) < 10 ? 3 : 0)),
          imbalance,
        };
      })
      .reverse(); // Display highest price at top

    return {
      time: c.time,
      label: c.label,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      totalVolume: Number(totalVolume.toFixed(totalVolume < 10 ? 3 : 0)),
      netDelta: Number(netDelta.toFixed(Math.abs(netDelta) < 10 ? 3 : 0)),
      pocPrice,
      source: useLive ? 'live-ticks' : 'proxy',
      levels,
    };
  });
}

export function snapshotToHeatmapColumn(
  depth: OrderBookDepthSnapshot
): DepthHeatmapColumn {
  const allSizes = [...depth.bids, ...depth.asks].map((l) => l.size);
  const maxSize = Math.max(1e-9, ...allSizes);
  const levels = [
    ...depth.asks.slice(0, 8).map((l) => ({
      price: l.price,
      side: 'ask' as const,
      intensity: Math.min(1, l.size / maxSize),
      size: l.size,
    })),
    ...depth.bids.slice(0, 8).map((l) => ({
      price: l.price,
      side: 'bid' as const,
      intensity: Math.min(1, l.size / maxSize),
      size: l.size,
    })),
  ];
  return {
    timeMs: depth.timestampMs,
    levels,
    source: depth.source === 'live-coinbase-l2' ? 'live-l2' : 'simulated-l2',
  };
}
