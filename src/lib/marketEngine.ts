import type {
  BacktestResult,
  Candle,
  FeedSource,
  InstrumentSpec,
  OrderBookLevel,
  StrategyParams,
  Timeframe,
  TradeRecord,
  WalkForwardGateResult,
  WalkForwardWindowMetrics,
} from '../types/trading';

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundToTick(price: number, tickSize: number, decimals: number): number {
  const rounded = Math.round(price / tickSize) * tickSize;
  return Number(rounded.toFixed(decimals));
}

function formatBarLabel(ts: number, timeframe: Timeframe): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (timeframe === '15m') {
    const day = d.getDate();
    const mon = d.toLocaleString('en-US', { month: 'short' });
    return `${mon} ${day} ${hh}:${mm}`;
  }
  return `${hh}:${mm}`;
}

export function timeframeMs(tf: Timeframe): number {
  if (tf === '1m') return 60_000;
  if (tf === '5m') return 300_000;
  return 900_000;
}

export function recomputeIndicators(candles: Candle[], params: StrategyParams): Candle[] {
  if (candles.length === 0) return [];
  const kFast = 2 / (params.emaFast + 1);
  const kSlow = 2 / (params.emaSlow + 1);
  const rsiLen = Math.max(5, Math.round(params.rsiPeriod));
  const atrLen = 14;

  let emaFast = candles[0].close;
  let emaSlow = candles[0].close;
  let avgGain = 0;
  let avgLoss = 0;
  let atr = candles[0].high - candles[0].low;

  return candles.map((bar, i) => {
    if (i === 0) {
      return {
        ...bar,
        emaFast: Number(emaFast.toFixed(5)),
        emaSlow: Number(emaSlow.toFixed(5)),
        rsi: 50,
        atr: Number(Math.max(atr, bar.close * 0.0005).toFixed(5)),
      };
    }

    const prev = candles[i - 1];
    emaFast = bar.close * kFast + emaFast * (1 - kFast);
    emaSlow = bar.close * kSlow + emaSlow * (1 - kSlow);

    const change = bar.close - prev.close;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;

    if (i <= rsiLen) {
      avgGain = (avgGain * (i - 1) + gain) / i;
      avgLoss = (avgLoss * (i - 1) + loss) / i;
    } else {
      avgGain = (avgGain * (rsiLen - 1) + gain) / rsiLen;
      avgLoss = (avgLoss * (rsiLen - 1) + loss) / rsiLen;
    }
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsi = 100 - 100 / (1 + rs);

    const tr = Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - prev.close),
      Math.abs(bar.low - prev.close)
    );
    atr = i < atrLen ? (atr * (i - 1) + tr) / i : (atr * (atrLen - 1) + tr) / atrLen;

    return {
      ...bar,
      emaFast: Number(emaFast.toFixed(5)),
      emaSlow: Number(emaSlow.toFixed(5)),
      rsi: Number(rsi.toFixed(2)),
      atr: Number(Math.max(atr, bar.close * 0.0003).toFixed(5)),
    };
  });
}

export function generateSeededCandles(
  spec: InstrumentSpec,
  count: number,
  timeframe: Timeframe,
  params: StrategyParams,
  anchorPrice?: number,
  seedSuffix = 'session'
): Candle[] {
  const rand = mulberry32(hashSeed(`${spec.symbol}:${timeframe}:${seedSuffix}`));
  const stepMs = timeframeMs(timeframe);
  const tfVolMult = timeframe === '1m' ? 0.65 : timeframe === '5m' ? 1.0 : 1.55;
  const vol = spec.volatility * tfVolMult;
  const endTs = Date.now();
  const startTs = endTs - count * stepMs;

  const raw: Candle[] = [];
  let price = anchorPrice ?? spec.basePrice;
  let regimeDrift = 0;

  for (let i = 0; i < count; i++) {
    // Periodic regime shifts (trending vs mean-reverting vs volatility burst)
    if (i % 34 === 0) {
      regimeDrift = (rand() - 0.49) * vol * 0.65;
    }
    const shock = (rand() + rand() + rand() - 1.5) * 1.15;
    const volBurst = rand() > 0.9 ? 1.65 : 1.0;
    const ret = regimeDrift + shock * vol * volBurst;
    const open = price;
    const close = Math.max(spec.tickSize * 10, open * (1 + ret));
    const bodyHigh = Math.max(open, close);
    const bodyLow = Math.min(open, close);
    const wickUp = Math.abs(shock * 0.45 + rand() * 0.6) * open * vol;
    const wickDown = Math.abs(shock * 0.45 + rand() * 0.6) * open * vol;

    const high = roundToTick(bodyHigh + wickUp, spec.tickSize, spec.priceDecimals);
    const low = roundToTick(Math.max(spec.tickSize * 5, bodyLow - wickDown), spec.tickSize, spec.priceDecimals);
    const roundedOpen = roundToTick(open, spec.tickSize, spec.priceDecimals);
    const roundedClose = roundToTick(close, spec.tickSize, spec.priceDecimals);

    const directionBias = roundedClose >= roundedOpen ? 0.56 : 0.44;
    const buyRatio = Number(Math.min(0.88, Math.max(0.12, directionBias + (rand() - 0.5) * 0.28)).toFixed(2));
    const volume = Math.round((800 + rand() * 2400) * volBurst * (spec.assetClass === 'crypto' ? 1.4 : 1));
    const ts = startTs + i * stepMs;

    raw.push({
      time: ts,
      label: formatBarLabel(ts, timeframe),
      open: roundedOpen,
      high,
      low,
      close: roundedClose,
      volume,
      buyRatio,
      emaFast: roundedClose,
      emaSlow: roundedClose,
      rsi: 50,
      atr: high - low,
    });

    price = roundedClose;
  }

  // Gently rescale series so latest bar matches live spot anchor if provided
  if (anchorPrice && raw.length > 0) {
    const lastClose = raw[raw.length - 1].close;
    const factor = anchorPrice / lastClose;
    for (const c of raw) {
      c.open = roundToTick(c.open * factor, spec.tickSize, spec.priceDecimals);
      c.high = roundToTick(c.high * factor, spec.tickSize, spec.priceDecimals);
      c.low = roundToTick(c.low * factor, spec.tickSize, spec.priceDecimals);
      c.close = roundToTick(c.close * factor, spec.tickSize, spec.priceDecimals);
    }
  }

  return recomputeIndicators(raw, params);
}

export function stepLiveCandle(
  candles: Candle[],
  spec: InstrumentSpec,
  params: StrategyParams,
  liveAnchor?: number
): Candle[] {
  if (candles.length === 0) return candles;
  const last = candles[candles.length - 1];
  const driftPull = liveAnchor ? ((liveAnchor - last.close) / last.close) * 0.35 : 0;
  const noise = (Math.random() - 0.495) * spec.volatility * 0.65;
  const nextClose = roundToTick(
    Math.max(spec.tickSize * 10, last.close * (1 + driftPull + noise)),
    spec.tickSize,
    spec.priceDecimals
  );

  // Roll a new candle every 6 ticks (~10s demo cadence) to keep tape lively without thrashing
  const shouldRoll = Math.random() > 0.72;
  let updated: Candle[];
  if (shouldRoll) {
    const nextTs = last.time + 60_000;
    const buyRatio = Number(
      Math.min(0.86, Math.max(0.14, (nextClose >= last.close ? 0.58 : 0.42) + (Math.random() - 0.5) * 0.24)).toFixed(2)
    );
    const bar: Candle = {
      time: nextTs,
      label: formatBarLabel(nextTs, '1m'),
      open: last.close,
      high: Math.max(last.close, nextClose),
      low: Math.min(last.close, nextClose),
      close: nextClose,
      volume: Math.round(650 + Math.random() * 1900),
      buyRatio,
      emaFast: nextClose,
      emaSlow: nextClose,
      rsi: 50,
      atr: last.atr,
    };
    updated = [...candles.slice(-89), bar];
  } else {
    const bar: Candle = {
      ...last,
      high: Math.max(last.high, nextClose),
      low: Math.min(last.low, nextClose),
      close: nextClose,
      volume: last.volume + Math.round(80 + Math.random() * 240),
      buyRatio: Number(
        Math.min(0.9, Math.max(0.1, last.buyRatio + (nextClose >= last.close ? 0.04 : -0.04))).toFixed(2)
      ),
    };
    updated = [...candles.slice(0, -1), bar];
  }

  return recomputeIndicators(updated, params);
}

export function evaluateScalpSignal(
  candles: Candle[],
  spec: InstrumentSpec,
  params: StrategyParams,
  spreadBps: number
): {
  direction: 'long' | 'short' | 'neutral';
  volumeImbalance: number;
  reason: string;
} {
  if (candles.length < 22) {
    return { direction: 'neutral', volumeImbalance: 1.0, reason: 'Warming up indicator window.' };
  }
  const curr = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const buyVol = curr.buyRatio;
  const sellVol = Math.max(0.05, 1 - curr.buyRatio);
  const volumeImbalance = Number((Math.max(buyVol, sellVol) / Math.min(buyVol, sellVol)).toFixed(2));

  if (spreadBps > params.maxSpreadBps) {
    return {
      direction: 'neutral',
      volumeImbalance,
      reason: `Spread ${spreadBps.toFixed(1)} bps exceeds max ${params.maxSpreadBps.toFixed(1)} bps gate.`,
    };
  }

  const bullishTrend = curr.emaFast > curr.emaSlow && curr.close >= curr.emaFast * 0.9992;
  const bearishTrend = curr.emaFast < curr.emaSlow && curr.close <= curr.emaFast * 1.0008;

  const longRsiPullback = prev.rsi <= params.rsiOversold + 10 || curr.rsi <= params.rsiOversold + 16;
  const shortRsiPop = prev.rsi >= params.rsiOverbought - 10 || curr.rsi >= params.rsiOverbought - 16;

  if (bullishTrend && longRsiPullback && buyVol > sellVol && volumeImbalance >= params.volumeImbalanceMin) {
    return {
      direction: 'long',
      volumeImbalance,
      reason: `Fast EMA above Slow EMA with ${volumeImbalance.toFixed(2)}× buy imbalance and RSI reset (${curr.rsi.toFixed(1)}).`,
    };
  }
  if (bearishTrend && shortRsiPop && sellVol > buyVol && volumeImbalance >= params.volumeImbalanceMin) {
    return {
      direction: 'short',
      volumeImbalance,
      reason: `Fast EMA below Slow EMA with ${volumeImbalance.toFixed(2)}× sell imbalance and RSI cap (${curr.rsi.toFixed(1)}).`,
    };
  }

  return {
    direction: 'neutral',
    volumeImbalance,
    reason: `Awaiting ${params.volumeImbalanceMin.toFixed(2)}× order-flow trigger on ${spec.symbol}.`,
  };
}

export function buildOrderBook(
  price: number,
  spec: InstrumentSpec,
  buyRatio: number
): { asks: OrderBookLevel[]; bids: OrderBookLevel[]; spreadBps: number } {
  const halfSpread = (spec.typicalSpreadBps / 10000) * price * 0.5;
  const asks: OrderBookLevel[] = [];
  const bids: OrderBookLevel[] = [];
  let askTotal = 0;
  let bidTotal = 0;

  for (let i = 0; i < 7; i++) {
    const step = (i + 1) * spec.tickSize * (spec.assetClass === 'futures' ? 2 : 3);
    const askPrice = roundToTick(price + halfSpread + step * i, spec.tickSize, spec.priceDecimals);
    const bidPrice = roundToTick(Math.max(spec.tickSize, price - halfSpread - step * i), spec.tickSize, spec.priceDecimals);
    const askSize = Math.round((25 + ((i * 19 + 11) % 64)) * (1.35 - buyRatio * 0.5));
    const bidSize = Math.round((25 + ((i * 23 + 7) % 64)) * (0.65 + buyRatio * 0.7));
    askTotal += askSize;
    bidTotal += bidSize;
    asks.push({ price: askPrice, size: askSize, total: askTotal });
    bids.push({ price: bidPrice, size: bidSize, total: bidTotal });
  }

  const spreadBps = Number((((asks[0].price - bids[0].price) / price) * 10000).toFixed(2));
  return { asks: asks.reverse(), bids, spreadBps: Math.max(0.4, spreadBps) };
}

export function hydrateLiveCandles(
  raw: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    buyRatio: number;
  }>,
  spec: InstrumentSpec,
  timeframe: Timeframe,
  params: StrategyParams
): Candle[] {
  const mapped: Candle[] = raw.map((r) => ({
    time: r.time,
    label: formatBarLabel(r.time, timeframe),
    open: roundToTick(r.open, spec.tickSize, spec.priceDecimals),
    high: roundToTick(r.high, spec.tickSize, spec.priceDecimals),
    low: roundToTick(r.low, spec.tickSize, spec.priceDecimals),
    close: roundToTick(r.close, spec.tickSize, spec.priceDecimals),
    volume: Math.max(1, Math.round(r.volume)),
    buyRatio: Number(Math.min(0.88, Math.max(0.12, r.buyRatio)).toFixed(2)),
    emaFast: r.close,
    emaSlow: r.close,
    rsi: 50,
    atr: Math.max(spec.tickSize * 2, r.high - r.low),
  }));
  return recomputeIndicators(mapped, params);
}

export function applyLiveTickToCandles(
  candles: Candle[],
  spec: InstrumentSpec,
  timeframe: Timeframe,
  params: StrategyParams,
  tick: { price: number; side: 'buy' | 'sell'; size: number; timeMs: number }
): Candle[] {
  if (candles.length === 0) return candles;
  const bucketMs = timeframeMs(timeframe);
  const last = candles[candles.length - 1];
  const lastBucket = Math.floor(last.time / bucketMs) * bucketMs;
  const tickBucket = Math.floor(tick.timeMs / bucketMs) * bucketMs;
  const roundedPrice = roundToTick(tick.price, spec.tickSize, spec.priceDecimals);
  const tickVol = Math.max(1, tick.size || 1);

  let updated: Candle[];
  if (tickBucket > lastBucket) {
    const newBar: Candle = {
      time: tickBucket,
      label: formatBarLabel(tickBucket, timeframe),
      open: last.close,
      high: Math.max(last.close, roundedPrice),
      low: Math.min(last.close, roundedPrice),
      close: roundedPrice,
      volume: tickVol,
      buyRatio: tick.side === 'buy' ? 0.65 : 0.35,
      emaFast: roundedPrice,
      emaSlow: roundedPrice,
      rsi: last.rsi,
      atr: last.atr,
    };
    updated = [...candles.slice(-119), newBar];
  } else {
    const buyDelta = tick.side === 'buy' ? 0.03 : -0.03;
    const nextBar: Candle = {
      ...last,
      high: Math.max(last.high, roundedPrice),
      low: Math.min(last.low, roundedPrice),
      close: roundedPrice,
      volume: last.volume + tickVol,
      buyRatio: Number(Math.min(0.9, Math.max(0.1, last.buyRatio + buyDelta)).toFixed(2)),
    };
    updated = [...candles.slice(0, -1), nextBar];
  }

  return recomputeIndicators(updated, params);
}

export function runBacktest(opts: {
  spec: InstrumentSpec;
  timeframe: Timeframe;
  params: StrategyParams;
  startingCapital: number;
  riskPerTradePct: number;
  slippageBps: number;
  barsCount: number;
  propMaxDailyLossPct?: number;
  propMaxTrailingDDPct?: number;
  seedSuffix?: string;
  strategyVersion?: number;
  externalCandles?: Candle[];
}): BacktestResult {
  const {
    spec,
    timeframe,
    params,
    startingCapital,
    riskPerTradePct,
    slippageBps,
    barsCount,
    propMaxDailyLossPct = 3.0,
    propMaxTrailingDDPct = 6.0,
    seedSuffix = 'bt-2026',
    strategyVersion = 1,
    externalCandles,
  } = opts;

  const candles =
    externalCandles && externalCandles.length >= 40
      ? recomputeIndicators(externalCandles, params)
      : generateSeededCandles(spec, barsCount, timeframe, params, undefined, seedSuffix);
  const actualBarsCount = candles.length;
  const trades: TradeRecord[] = [];
  const equityCurve: BacktestResult['equityCurve'] = [];

  let equity = startingCapital;
  let peakEquity = startingCapital;
  let maxDrawdownPct = 0;
  let totalFees = 0;
  let cooldownRemaining = 0;
  let consecutiveLosses = 0;
  let maxConsecutiveLosses = 0;
  let propRulePassed = true;
  let propViolationReason: string | null = null;
  let dayStartEquity = startingCapital;

  let open: {
    side: 'long' | 'short';
    entryPrice: number;
    stopPrice: number;
    targetPrice: number;
    qty: number;
    entryBar: number;
    riskDollars: number;
    entryTime: number;
  } | null = null;

  const slipMult = slippageBps / 10000;

  for (let i = 25; i < candles.length; i++) {
    const bar = candles[i];
    const prev = candles[i - 1];

    if (cooldownRemaining > 0) cooldownRemaining--;

    // Simple session boundary every 60 bars for daily loss tracking
    if (i % 60 === 0) {
      dayStartEquity = equity;
    }

    if (open) {
      let exitPrice: number | null = null;
      let exitReason: TradeRecord['exitReason'] = 'Reversal';

      if (open.side === 'long') {
        if (bar.low <= open.stopPrice) {
          exitPrice = open.stopPrice * (1 - slipMult);
          exitReason = 'Stop Loss';
        } else if (bar.high >= open.targetPrice) {
          exitPrice = open.targetPrice * (1 - slipMult * 0.4);
          exitReason = 'Target Hit';
        } else if (bar.emaFast < bar.emaSlow && prev.emaFast >= prev.emaSlow) {
          exitPrice = bar.close * (1 - slipMult);
          exitReason = 'Reversal';
        }
      } else {
        if (bar.high >= open.stopPrice) {
          exitPrice = open.stopPrice * (1 + slipMult);
          exitReason = 'Stop Loss';
        } else if (bar.low <= open.targetPrice) {
          exitPrice = open.targetPrice * (1 + slipMult * 0.4);
          exitReason = 'Target Hit';
        } else if (bar.emaFast > bar.emaSlow && prev.emaFast <= prev.emaSlow) {
          exitPrice = bar.close * (1 + slipMult);
          exitReason = 'Reversal';
        }
      }

      if (exitPrice !== null) {
        const rawPnl =
          open.side === 'long'
            ? (exitPrice - open.entryPrice) * open.qty * spec.multiplier
            : (open.entryPrice - exitPrice) * open.qty * spec.multiplier;
        const fees = open.qty * spec.commissionPerUnit * 2;
        const net = rawPnl - fees;
        equity += net;
        totalFees += fees;

        const rMult = open.riskDollars > 0 ? net / open.riskDollars : 0;
        if (net < 0) {
          consecutiveLosses += 1;
          maxConsecutiveLosses = Math.max(maxConsecutiveLosses, consecutiveLosses);
        } else {
          consecutiveLosses = 0;
        }

        trades.push({
          id: `bt-${i}-${trades.length}`,
          symbol: spec.symbol,
          assetClass: spec.assetClass,
          brokerId: spec.brokerId,
          side: open.side,
          qty: Number(open.qty.toFixed(spec.assetClass === 'crypto' ? 3 : 2)),
          entryPrice: roundToTick(open.entryPrice, spec.tickSize, spec.priceDecimals),
          exitPrice: roundToTick(exitPrice, spec.tickSize, spec.priceDecimals),
          pnl: Number(net.toFixed(2)),
          rMultiple: Number(rMult.toFixed(2)),
          fees: Number(fees.toFixed(2)),
          slippageBps,
          holdSeconds: Math.max(30, (i - open.entryBar) * (timeframeMs(timeframe) / 1000)),
          exitReason,
          strategyVersion,
          closedAtIso: new Date(bar.time).toISOString(),
        });

        open = null;
        cooldownRemaining = params.cooldownBars;
      }
    }

    if (!open && cooldownRemaining === 0 && i < candles.length - 1) {
      const buyVol = bar.buyRatio;
      const sellVol = Math.max(0.05, 1 - buyVol);
      const imb = Math.max(buyVol, sellVol) / Math.min(buyVol, sellVol);
      const spreadOk = spec.typicalSpreadBps <= params.maxSpreadBps;

      if (spreadOk && imb >= params.volumeImbalanceMin) {
        const longSignal = bar.emaFast > bar.emaSlow && bar.rsi <= params.rsiOverbought - 6 && bar.rsi >= params.rsiOversold - 4 && buyVol > sellVol;
        const shortSignal = bar.emaFast < bar.emaSlow && bar.rsi >= params.rsiOversold + 6 && bar.rsi <= params.rsiOverbought + 4 && sellVol > buyVol;

        if (longSignal || shortSignal) {
          const side = longSignal ? 'long' : 'short';
          const entryPrice = side === 'long' ? bar.close * (1 + slipMult) : bar.close * (1 - slipMult);
          const stopDist = Math.max(spec.tickSize * 4, bar.atr * params.atrStopMult);
          const targetDist = Math.max(spec.tickSize * 6, bar.atr * params.atrTargetMult);
          const riskDollars = equity * (riskPerTradePct / 100);
          const perUnitRisk = Math.max(spec.tickSize * spec.multiplier, stopDist * spec.multiplier);
          const rawQty = riskDollars / perUnitRisk;
          const qty =
            spec.assetClass === 'crypto'
              ? Math.max(0.01, Number(rawQty.toFixed(3)))
              : Math.max(1, Math.min(spec.assetClass === 'futures' || spec.assetClass === 'prop' ? 10 : 500, Math.floor(rawQty)));

          open = {
            side,
            entryPrice,
            stopPrice: side === 'long' ? entryPrice - stopDist : entryPrice + stopDist,
            targetPrice: side === 'long' ? entryPrice + targetDist : entryPrice - targetDist,
            qty,
            entryBar: i,
            riskDollars,
            entryTime: bar.time,
          };
        }
      }
    }

    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const dailyLossPct = dayStartEquity > 0 ? ((dayStartEquity - equity) / dayStartEquity) * 100 : 0;
    if (propRulePassed && dailyLossPct > propMaxDailyLossPct) {
      propRulePassed = false;
      propViolationReason = `Daily loss breached ${propMaxDailyLossPct.toFixed(1)}% (${dailyLossPct.toFixed(2)}%) at ${bar.label}.`;
    }
    if (propRulePassed && ddPct > propMaxTrailingDDPct) {
      propRulePassed = false;
      propViolationReason = `Trailing drawdown breached ${propMaxTrailingDDPct.toFixed(1)}% (${ddPct.toFixed(2)}%) at ${bar.label}.`;
    }

    if (i % 4 === 0 || i === candles.length - 1) {
      equityCurve.push({
        index: equityCurve.length,
        label: bar.label,
        equity: Number(equity.toFixed(2)),
        drawdownPct: Number((-ddPct).toFixed(2)),
      });
    }
  }

  const winsArr = trades.filter((t) => t.pnl > 0);
  const lossArr = trades.filter((t) => t.pnl <= 0);
  const grossProfit = winsArr.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(lossArr.reduce((s, t) => s + t.pnl, 0));
  const netPnl = equity - startingCapital;
  const winRate = trades.length > 0 ? (winsArr.length / trades.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 4.0 : 0;
  const avgWin = winsArr.length > 0 ? grossProfit / winsArr.length : 0;
  const avgLoss = lossArr.length > 0 ? grossLoss / lossArr.length : 0;
  const expectancy = trades.length > 0 ? netPnl / trades.length : 0;

  const returns = trades.map((t) => t.pnl / startingCapital);
  const meanRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const stdRet =
    returns.length > 1
      ? Math.sqrt(returns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (returns.length - 1))
      : 0;
  const downReturns = returns.filter((r) => r < 0);
  const downStd =
    downReturns.length > 1
      ? Math.sqrt(downReturns.reduce((s, r) => s + r ** 2, 0) / downReturns.length)
      : stdRet;

  const sharpeRatio = stdRet > 0 ? (meanRet / stdRet) * Math.sqrt(Math.max(12, trades.length)) : 0;
  const sortinoRatio = downStd > 0 ? (meanRet / downStd) * Math.sqrt(Math.max(12, trades.length)) : 0;

  return {
    id: `bt-${spec.symbol}-${Date.now()}`,
    symbol: spec.symbol,
    assetClass: spec.assetClass,
    timeframe,
    barsTested: actualBarsCount,
    startingCapital,
    endingCapital: Number(equity.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    returnPct: Number(((netPnl / startingCapital) * 100).toFixed(2)),
    totalTrades: trades.length,
    wins: winsArr.length,
    losses: lossArr.length,
    winRate: Number(winRate.toFixed(1)),
    profitFactor: Number(profitFactor.toFixed(2)),
    sharpeRatio: Number(sharpeRatio.toFixed(2)),
    sortinoRatio: Number(sortinoRatio.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    expectancy: Number(expectancy.toFixed(2)),
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    maxConsecutiveLosses,
    totalFees: Number(totalFees.toFixed(2)),
    propRulePassed,
    propViolationReason,
    params,
    equityCurve,
    trades,
    createdAtIso: new Date().toISOString(),
  };
}

function toWindowMetrics(res: BacktestResult): WalkForwardWindowMetrics {
  return {
    trades: res.totalTrades,
    winRate: res.winRate,
    profitFactor: res.profitFactor,
    returnPct: res.returnPct,
    expectancy: res.expectancy,
    maxDrawdownPct: res.maxDrawdownPct,
    sharpeRatio: res.sharpeRatio,
    propRulePassed: res.propRulePassed,
  };
}

/**
 * Walk-forward out-of-sample gate run before any AI-proposed strategy version is auto-promoted.
 * Uses the first 60% of bars as in-sample and validates on the unseen final 40% out-of-sample window.
 */
export function runWalkForwardGate(opts: {
  spec: InstrumentSpec;
  timeframe: Timeframe;
  feedSource: FeedSource;
  currentParams: StrategyParams;
  proposedParams: StrategyParams;
  startingCapital: number;
  riskPerTradePct: number;
  slippageBps: number;
  propMaxDailyLossPct: number;
  propMaxTrailingDDPct: number;
  externalCandles?: Candle[];
}): WalkForwardGateResult {
  const {
    spec,
    timeframe,
    feedSource,
    currentParams,
    proposedParams,
    startingCapital,
    riskPerTradePct,
    slippageBps,
    propMaxDailyLossPct,
    propMaxTrailingDDPct,
    externalCandles,
  } = opts;

  const fullSeries =
    externalCandles && externalCandles.length >= 140
      ? externalCandles
      : generateSeededCandles(
          spec,
          280,
          timeframe,
          currentParams,
          externalCandles?.[externalCandles.length - 1]?.close,
          `wf-${timeframe}-${Math.floor(Date.now() / 60000)}`
        );

  const splitIdx = Math.floor(fullSeries.length * 0.6);
  const inSampleBars = fullSeries.slice(0, splitIdx);
  // Include 25 warmup bars from end of in-sample so OOS indicators are primed
  const oosBars = fullSeries.slice(Math.max(0, splitIdx - 25));

  const common = {
    spec,
    timeframe,
    startingCapital,
    riskPerTradePct,
    slippageBps,
    barsCount: fullSeries.length,
    propMaxDailyLossPct,
    propMaxTrailingDDPct,
  };

  const isCurr = runBacktest({ ...common, params: currentParams, externalCandles: inSampleBars });
  const isProp = runBacktest({ ...common, params: proposedParams, externalCandles: inSampleBars });
  const oosCurr = runBacktest({ ...common, params: currentParams, externalCandles: oosBars });
  const oosProp = runBacktest({ ...common, params: proposedParams, externalCandles: oosBars });

  const minTradesPass = oosProp.totalTrades >= 2;
  const propPass = oosProp.propRulePassed;
  const pfThreshold = Math.max(0.95, Number((oosCurr.profitFactor - 0.05).toFixed(2)));
  const pfPass = oosProp.profitFactor >= pfThreshold;
  const ddCap = Number((Math.max(0.8, oosCurr.maxDrawdownPct) + 0.75).toFixed(2));
  const ddPass = oosProp.maxDrawdownPct <= ddCap;
  const expectancyPass = oosProp.expectancy >= oosCurr.expectancy || oosProp.returnPct > oosCurr.returnPct;

  const checks = [
    {
      label: 'OOS prop rule compliance',
      passed: propPass,
      detail: propPass
        ? `Within ${propMaxDailyLossPct.toFixed(1)}% daily / ${propMaxTrailingDDPct.toFixed(1)}% trailing limits`
        : oosProp.propViolationReason || 'Drawdown limit breached',
    },
    {
      label: 'OOS sample size',
      passed: minTradesPass,
      detail: `${oosProp.totalTrades} forward trades (min 2 required)`,
    },
    {
      label: 'OOS profit factor',
      passed: pfPass,
      detail: `${oosProp.profitFactor.toFixed(2)} vs ${oosCurr.profitFactor.toFixed(2)} current (min ${pfThreshold.toFixed(2)})`,
    },
    {
      label: 'OOS drawdown guard',
      passed: ddPass,
      detail: `-${oosProp.maxDrawdownPct.toFixed(2)}% vs cap -${ddCap.toFixed(2)}%`,
    },
    {
      label: 'OOS expectancy lift',
      passed: expectancyPass,
      detail: `${oosProp.expectancy >= 0 ? '+' : ''}$${oosProp.expectancy.toFixed(2)} vs ${oosCurr.expectancy >= 0 ? '+' : ''}$${oosCurr.expectancy.toFixed(2)} current`,
    },
  ];

  const passed = propPass && minTradesPass && pfPass && ddPass && expectancyPass;
  const passedCount = checks.filter((c) => c.passed).length;

  return {
    passed,
    decision: passed ? 'Auto-Promoted' : 'Blocked by Gate',
    symbol: spec.symbol,
    timeframe,
    feedSource: externalCandles && externalCandles.length >= 140 ? feedSource : 'simulated',
    barsInSample: inSampleBars.length,
    barsOutOfSample: Math.max(0, fullSeries.length - splitIdx),
    inSampleCurrent: toWindowMetrics(isCurr),
    inSampleProposed: toWindowMetrics(isProp),
    outOfSampleCurrent: toWindowMetrics(oosCurr),
    outOfSampleProposed: toWindowMetrics(oosProp),
    checks,
    summary: passed
      ? `Passed ${passedCount}/5 walk-forward checks (OOS PF ${oosProp.profitFactor.toFixed(2)}, DD -${oosProp.maxDrawdownPct.toFixed(2)}%).`
      : `Blocked (${passedCount}/5 checks passed). Kept current strategy live to prevent overfitting.`,
  };
}

// Seed initial realistic closed trade history for the journal so AI reflection works immediately
export function generateInitialTradeHistory(specs: InstrumentSpec[]): TradeRecord[] {
  const trades: TradeRecord[] = [];
  const reasons: TradeRecord['exitReason'][] = ['Target Hit', 'Target Hit', 'Stop Loss', 'Trailing Stop', 'Reversal'];
  const rand = mulberry32(847291);
  const now = Date.now();

  for (let i = 0; i < 16; i++) {
    const spec = specs[i % specs.length];
    const side: 'long' | 'short' = rand() > 0.44 ? 'long' : 'short';
    const isWin = rand() > 0.41;
    const rMult = isWin ? Number((0.8 + rand() * 1.65).toFixed(2)) : Number((-0.45 - rand() * 0.65).toFixed(2));
    const entry = roundToTick(spec.basePrice * (1 + (rand() - 0.5) * 0.008), spec.tickSize, spec.priceDecimals);
    const riskMove = entry * spec.volatility * 1.3;
    const move = side === 'long' ? rMult * riskMove : -rMult * riskMove;
    const exit = roundToTick(entry + move, spec.tickSize, spec.priceDecimals);
    const qty = spec.assetClass === 'crypto' ? 0.25 : spec.assetClass === 'futures' || spec.assetClass === 'prop' ? 1 : 40;
    const rawPnl = side === 'long' ? (exit - entry) * qty * spec.multiplier : (entry - exit) * qty * spec.multiplier;
    const clampedPnl = Number(Math.max(-420, Math.min(760, rawPnl)).toFixed(2));
    const fees = Number((qty * spec.commissionPerUnit * 2).toFixed(2));

    trades.push({
      id: `hist-${i + 1}`,
      symbol: spec.symbol,
      assetClass: spec.assetClass,
      brokerId: spec.brokerId,
      side,
      qty,
      entryPrice: entry,
      exitPrice: exit,
      pnl: Number((clampedPnl - fees).toFixed(2)),
      rMultiple: rMult,
      fees,
      slippageBps: Number((0.4 + rand() * 2.1).toFixed(2)),
      holdSeconds: Math.round(45 + rand() * 480),
      exitReason: isWin ? (rand() > 0.35 ? 'Target Hit' : 'Trailing Stop') : reasons[2],
      strategyVersion: 1,
      closedAtIso: new Date(now - (16 - i) * 19 * 60_000).toISOString(),
    });
  }

  return trades.reverse();
}
