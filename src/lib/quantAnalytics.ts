import {
  evaluateMultiTimeframeConfirmation,
  evaluateScalpSignal,
  generateSeededCandles,
  runBacktest,
  type MultiTimeframeConfirmation,
  type TimeframeTrendState,
} from './marketEngine';
import type {
  AssetClass,
  Candle,
  InstrumentSpec,
  StrategyParams,
  Timeframe,
  TradeRecord,
} from '../types/trading';

export interface PropEvalPreset {
  id: string;
  firm: string;
  category: 'futures' | 'forex' | 'crypto' | 'micro';
  drawdownModel: 'static' | 'eod_trailing' | 'intraday_trailing';
  name: string;
  startingCapital: number;
  profitTargetPct: number;
  dailyLossLimitPct: number;
  maxTrailingDDPct: number;
  consistencyCapPct: number;
  maxDays: number;
  tradesPerDay: number;
}

export const PROP_EVAL_PRESETS: PropEvalPreset[] = [
  // Micro / Small Demo Accounts ($100+)
  {
    id: 'micro-100',
    firm: 'Personal Micro',
    category: 'micro',
    drawdownModel: 'static',
    name: 'Personal $100 Micro Test',
    startingCapital: 100,
    profitTargetPct: 20.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 15.0,
    consistencyCapPct: 100,
    maxDays: 30,
    tradesPerDay: 3,
  },
  {
    id: 'micro-500',
    firm: 'Personal Micro',
    category: 'micro',
    drawdownModel: 'static',
    name: 'Personal $500 Small Account',
    startingCapital: 500,
    profitTargetPct: 15.0,
    dailyLossLimitPct: 4.0,
    maxTrailingDDPct: 12.0,
    consistencyCapPct: 100,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'micro-1000',
    firm: 'Personal Micro',
    category: 'micro',
    drawdownModel: 'static',
    name: 'Personal $1,000 Growth',
    startingCapital: 1000,
    profitTargetPct: 12.0,
    dailyLossLimitPct: 3.5,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 100,
    maxDays: 30,
    tradesPerDay: 4,
  },
  // Futures Prop Firms
  {
    id: 'topstep-50k',
    firm: 'Topstep',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Topstep 50K Combine',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.0,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'topstep-100k',
    firm: 'Topstep',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Topstep 100K Combine',
    startingCapital: 100000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.0,
    maxTrailingDDPct: 3.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'topstep-150k',
    firm: 'Topstep',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Topstep 150K Combine',
    startingCapital: 150000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.0,
    maxTrailingDDPct: 3.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'apex-50k',
    firm: 'Apex',
    category: 'futures',
    drawdownModel: 'intraday_trailing',
    name: 'Apex 50K Eval (Intraday DD)',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 3.0,
    maxTrailingDDPct: 5.0,
    consistencyCapPct: 30,
    maxDays: 30,
    tradesPerDay: 5,
  },
  {
    id: 'apex-150k',
    firm: 'Apex',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Apex 150K Eval (EOD)',
    startingCapital: 150000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.5,
    maxTrailingDDPct: 3.3,
    consistencyCapPct: 30,
    maxDays: 30,
    tradesPerDay: 5,
  },
  {
    id: 'mffu-50k',
    firm: 'MyFundedFutures',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'MFFU 50K Starter / Pro',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.5,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'tradeify-50k',
    firm: 'Tradeify',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Tradeify 50K Select',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 4.0,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'tpt-50k',
    firm: 'Take Profit Trader',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Take Profit Trader 50K',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.2,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'earn2trade-50k',
    firm: 'Earn2Trade',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Earn2Trade 50K TCP',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.2,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 30,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'bulenox-50k',
    firm: 'Bulenox',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Bulenox 50K Option 2 (EOD)',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.2,
    maxTrailingDDPct: 5.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'alpha-futures-50k',
    firm: 'Alpha Futures',
    category: 'futures',
    drawdownModel: 'eod_trailing',
    name: 'Alpha Futures 50K Zero',
    startingCapital: 50000,
    profitTargetPct: 6.0,
    dailyLossLimitPct: 2.0,
    maxTrailingDDPct: 4.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 4,
  },
  // Forex / CFD / Multi-Asset Prop Firms
  {
    id: 'ftmo-10k',
    firm: 'FTMO',
    category: 'forex',
    drawdownModel: 'static',
    name: 'FTMO 10K Phase 1',
    startingCapital: 10000,
    profitTargetPct: 10.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'ftmo-100k',
    firm: 'FTMO',
    category: 'forex',
    drawdownModel: 'static',
    name: 'FTMO 100K Phase 1',
    startingCapital: 100000,
    profitTargetPct: 10.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'fundednext-100k',
    firm: 'FundedNext',
    category: 'forex',
    drawdownModel: 'static',
    name: 'FundedNext Stellar 2-Step 100K',
    startingCapital: 100000,
    profitTargetPct: 8.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'fundingpips-100k',
    firm: 'FundingPips',
    category: 'forex',
    drawdownModel: 'static',
    name: 'FundingPips 2-Step 100K',
    startingCapital: 100000,
    profitTargetPct: 8.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 45,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'the5ers-100k',
    firm: 'The5ers',
    category: 'forex',
    drawdownModel: 'static',
    name: 'The5ers High Stakes 100K',
    startingCapital: 100000,
    profitTargetPct: 8.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'e8-100k',
    firm: 'E8 Markets',
    category: 'forex',
    drawdownModel: 'eod_trailing',
    name: 'E8 One 100K',
    startingCapital: 100000,
    profitTargetPct: 9.0,
    dailyLossLimitPct: 4.0,
    maxTrailingDDPct: 6.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'alpha-capital-100k',
    firm: 'Alpha Capital',
    category: 'forex',
    drawdownModel: 'static',
    name: 'Alpha Capital 100K Pro',
    startingCapital: 100000,
    profitTargetPct: 8.0,
    dailyLossLimitPct: 5.0,
    maxTrailingDDPct: 10.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  {
    id: 'blue-guardian-100k',
    firm: 'Blue Guardian',
    category: 'forex',
    drawdownModel: 'static',
    name: 'Blue Guardian 100K 2-Step',
    startingCapital: 100000,
    profitTargetPct: 8.0,
    dailyLossLimitPct: 4.0,
    maxTrailingDDPct: 8.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 4,
  },
  // Crypto Prop Firms
  {
    id: 'breakout-50k',
    firm: 'Breakout Crypto',
    category: 'crypto',
    drawdownModel: 'static',
    name: 'Breakout Crypto 50K 1-Step',
    startingCapital: 50000,
    profitTargetPct: 10.0,
    dailyLossLimitPct: 3.0,
    maxTrailingDDPct: 6.0,
    consistencyCapPct: 50,
    maxDays: 30,
    tradesPerDay: 5,
  },
  {
    id: 'hyrotrader-50k',
    firm: 'HyroTrader',
    category: 'crypto',
    drawdownModel: 'static',
    name: 'HyroTrader 50K 1-Step',
    startingCapital: 50000,
    profitTargetPct: 10.0,
    dailyLossLimitPct: 4.0,
    maxTrailingDDPct: 6.0,
    consistencyCapPct: 40,
    maxDays: 30,
    tradesPerDay: 5,
  },
];

export interface MonteCarloResult {
  runs: number;
  preset: PropEvalPreset;
  passPct: number;
  bustPct: number;
  openPct: number;
  consistencyBreachPct: number;
  medianDaysToPass: number | null;
  worst5PctDD: number;
  medianEndingEquity: number;
  insufficientTrades: boolean;
  fanCurve: Array<{
    day: number;
    p10: number;
    p50: number;
    p90: number;
    target: number;
    floor: number;
  }>;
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

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

export function runMonteCarloPropSim(opts: {
  preset: PropEvalPreset;
  sourceTrades: TradeRecord[];
  startingCapital: number;
  runs?: number;
  riskScale?: number;
}): MonteCarloResult {
  const { preset, sourceTrades, startingCapital, runs = 1000, riskScale = 1 } = opts;
  const rand = mulberry32(20261224 + preset.startingCapital + sourceTrades.length);

  const cap = preset.startingCapital;
  const targetEquity = cap * (1 + preset.profitTargetPct / 100);
  const dailyLossDollars = cap * (preset.dailyLossLimitPct / 100);
  const trailingDDDollars = cap * (preset.maxTrailingDDPct / 100);
  const floorLine = cap - trailingDDDollars;

  // Never substitute synthetic/hardcoded returns when trade sample is too small
  if (sourceTrades.length < 4) {
    return {
      runs: 0,
      preset,
      passPct: 0,
      bustPct: 0,
      openPct: 0,
      consistencyBreachPct: 0,
      medianDaysToPass: null,
      worst5PctDD: 0,
      medianEndingEquity: cap,
      insufficientTrades: true,
      fanCurve: [],
    };
  }

  const sampleReturns = sourceTrades.map((t) => (t.pnl / Math.max(1000, startingCapital)) * riskScale);

  let passedCount = 0;
  let bustCount = 0;
  let consistencyBreachCount = 0;
  const daysToPass: number[] = [];
  const maxDrawdowns: number[] = [];
  const endingEquities: number[] = [];
  const dayBuckets: number[][] = Array.from({ length: preset.maxDays + 1 }, () => []);

  for (let r = 0; r < runs; r++) {
    let equity = cap;
    let peak = cap;
    let maxDDPct = 0;
    let status: 'open' | 'pass' | 'bust' = 'open';
    let bestDayProfit = 0;
    dayBuckets[0].push(cap);

    for (let day = 1; day <= preset.maxDays; day++) {
      if (status !== 'open') {
        dayBuckets[day].push(equity);
        continue;
      }

      const dayStart = equity;
      for (let t = 0; t < preset.tradesPerDay; t++) {
        const ret = sampleReturns[Math.floor(rand() * sampleReturns.length)];
        equity += equity * ret;
        if (equity > peak) peak = equity;
        const ddDollars = peak - equity;
        const ddPct = peak > 0 ? (ddDollars / peak) * 100 : 0;
        if (ddPct > maxDDPct) maxDDPct = ddPct;

        if (dayStart - equity >= dailyLossDollars || ddDollars >= trailingDDDollars) {
          status = 'bust';
          break;
        }
        if (equity >= targetEquity) {
          const dayProfit = Math.max(0, equity - dayStart);
          if (dayProfit > bestDayProfit) bestDayProfit = dayProfit;
          const totalProfit = Math.max(1, equity - cap);
          if ((bestDayProfit / totalProfit) * 100 > preset.consistencyCapPct) {
            consistencyBreachCount += 1;
          }
          status = 'pass';
          daysToPass.push(day);
          break;
        }
      }

      const dayProfit = equity - dayStart;
      if (dayProfit > bestDayProfit) bestDayProfit = dayProfit;
      dayBuckets[day].push(equity);
    }

    if (status === 'pass') passedCount += 1;
    else if (status === 'bust') bustCount += 1;

    maxDrawdowns.push(maxDDPct);
    endingEquities.push(equity);
  }

  daysToPass.sort((a, b) => a - b);
  maxDrawdowns.sort((a, b) => a - b);
  endingEquities.sort((a, b) => a - b);

  const fanCurve = dayBuckets.map((vals, day) => {
    vals.sort((a, b) => a - b);
    return {
      day,
      p10: Number(percentile(vals, 10).toFixed(0)),
      p50: Number(percentile(vals, 50).toFixed(0)),
      p90: Number(percentile(vals, 90).toFixed(0)),
      target: Number(targetEquity.toFixed(0)),
      floor: Number(floorLine.toFixed(0)),
    };
  });

  const openCount = runs - passedCount - bustCount;
  return {
    runs,
    preset,
    passPct: Number(((passedCount / runs) * 100).toFixed(1)),
    bustPct: Number(((bustCount / runs) * 100).toFixed(1)),
    openPct: Number(((openCount / runs) * 100).toFixed(1)),
    consistencyBreachPct: Number(((consistencyBreachCount / runs) * 100).toFixed(1)),
    medianDaysToPass: daysToPass.length > 0 ? percentile(daysToPass, 50) : null,
    worst5PctDD: Number(percentile(maxDrawdowns, 95).toFixed(2)),
    medianEndingEquity: Number(percentile(endingEquities, 50).toFixed(0)),
    insufficientTrades: false,
    fanCurve,
  };
}

export type GridSweepAxisMode = 'atr' | 'ema-flow';

export interface GridSweepCell {
  rowVal: number;
  colVal: number;
  profitFactor: number;
  returnPct: number;
  maxDrawdownPct: number;
  winRate: number;
  totalTrades: number;
  propRulePassed: boolean;
  params: StrategyParams;
}

export interface GridSweepResult {
  mode: GridSweepAxisMode;
  rowLabel: string;
  colLabel: string;
  rowValues: number[];
  colValues: number[];
  cells: GridSweepCell[][];
  bestCell: GridSweepCell;
}

export function runParameterGridSweep(opts: {
  spec: InstrumentSpec;
  timeframe: Timeframe;
  baseParams: StrategyParams;
  mode: GridSweepAxisMode;
  startingCapital: number;
  riskPerTradePct: number;
  slippageBps: number;
  barsCount: number;
  propMaxDailyLossPct: number;
  propMaxTrailingDDPct: number;
  autoBreakevenAt1R?: boolean;
  atrTrailingEnabled?: boolean;
  partialTakeProfitAt15R?: boolean;
  externalCandles?: Candle[];
}): GridSweepResult {
  const {
    spec,
    timeframe,
    baseParams,
    mode,
    startingCapital,
    riskPerTradePct,
    slippageBps,
    barsCount,
    propMaxDailyLossPct,
    propMaxTrailingDDPct,
    autoBreakevenAt1R = true,
    atrTrailingEnabled = true,
    partialTakeProfitAt15R = true,
    externalCandles,
  } = opts;

  const rowValues = mode === 'atr' ? [0.9, 1.2, 1.5, 1.9, 2.4] : [5, 7, 9, 12, 16];
  const colValues = mode === 'atr' ? [1.8, 2.4, 3.0, 3.8, 4.6] : [1.1, 1.2, 1.3, 1.45, 1.65];

  const cells: GridSweepCell[][] = [];
  let bestCell: GridSweepCell | null = null;

  const seedSuffix = `bt-${timeframe}-${barsCount}`;

  for (const rVal of rowValues) {
    const row: GridSweepCell[] = [];
    for (const cVal of colValues) {
      const candidateParams: StrategyParams =
        mode === 'atr'
          ? {
              ...baseParams,
              atrStopMult: rVal,
              atrTargetMult: Number(Math.max(rVal * 1.15, cVal).toFixed(2)),
            }
          : {
              ...baseParams,
              emaFast: rVal,
              emaSlow: Math.max(rVal + 6, baseParams.emaSlow),
              volumeImbalanceMin: cVal,
            };

      const res = runBacktest({
        spec,
        timeframe,
        params: candidateParams,
        startingCapital,
        riskPerTradePct,
        slippageBps,
        barsCount: Math.min(1000, barsCount),
        propMaxDailyLossPct,
        propMaxTrailingDDPct,
        autoBreakevenAt1R,
        atrTrailingEnabled,
        partialTakeProfitAt15R,
        seedSuffix,
        externalCandles,
      });

      const cell: GridSweepCell = {
        rowVal: rVal,
        colVal: cVal,
        profitFactor: res.profitFactor,
        returnPct: res.returnPct,
        maxDrawdownPct: res.maxDrawdownPct,
        winRate: res.winRate,
        totalTrades: res.totalTrades,
        propRulePassed: res.propRulePassed,
        params: candidateParams,
      };
      row.push(cell);

      const score = (c: GridSweepCell) =>
        (c.propRulePassed ? 10 : 0) + c.profitFactor * 2 + c.returnPct * 0.4 - c.maxDrawdownPct * 0.5;
      if (!bestCell || score(cell) > score(bestCell)) {
        bestCell = cell;
      }
    }
    cells.push(row);
  }

  return {
    mode,
    rowLabel: mode === 'atr' ? 'ATR Stop ×' : 'EMA Fast',
    colLabel: mode === 'atr' ? 'ATR Target ×' : 'Flow Imb ×',
    rowValues,
    colValues,
    cells,
    bestCell: bestCell!,
  };
}

export interface ScannerRow {
  symbol: string;
  assetClass: AssetClass;
  price: number;
  priceDecimals: number;
  changePct: number;
  direction: 'long' | 'short' | 'neutral';
  rsi: number;
  volumeImbalance: number;
  spreadBps: number;
  trend: 'up' | 'down' | 'flat';
  tf5m: TimeframeTrendState;
  tf15m: TimeframeTrendState;
  mtfAlignment: MultiTimeframeConfirmation['alignment'];
  mtfConfirmed: boolean;
}

export function scanAllInstruments(opts: {
  instruments: InstrumentSpec[];
  params: StrategyParams;
  liveAnchors: Record<string, number>;
  activeSymbol: string;
  activeTimeframe?: Timeframe;
  activeCandles: Candle[];
  tickBucket: number;
}): ScannerRow[] {
  const {
    instruments,
    params,
    liveAnchors,
    activeSymbol,
    activeTimeframe = '1m',
    activeCandles,
    tickBucket,
  } = opts;

  return instruments.map((spec) => {
    const isSelected = spec.symbol === activeSymbol && activeCandles.length >= 25;
    const bars = isSelected
      ? activeCandles
      : generateSeededCandles(
          spec,
          48,
          '1m',
          params,
          liveAnchors[spec.symbol],
          `scan-${spec.symbol}-${tickBucket}`
        );

    const last = bars[bars.length - 1];
    const first = bars[0];
    const evalRes = evaluateScalpSignal(bars, spec, params, spec.typicalSpreadBps);
    const changePct =
      last && first && first.open > 0 ? ((last.close - first.open) / first.open) * 100 : 0;
    const trend: ScannerRow['trend'] =
      last && last.emaFast > last.emaSlow * 1.0001
        ? 'up'
        : last && last.emaFast < last.emaSlow * 0.9999
          ? 'down'
          : 'flat';

    const priceAnchor = last ? last.close : liveAnchors[spec.symbol] ?? spec.basePrice;
    const mtf = evaluateMultiTimeframeConfirmation({
      spec,
      params,
      anchorPrice: priceAnchor,
      baseTimeframe: isSelected ? activeTimeframe : '1m',
      baseCandles: isSelected ? activeCandles : undefined,
      seedBucket: tickBucket,
    });

    const mtfConfirmed =
      (evalRes.direction === 'long' && mtf.alignment === 'bull-aligned') ||
      (evalRes.direction === 'short' && mtf.alignment === 'bear-aligned') ||
      (evalRes.direction === 'neutral' &&
        ((trend === 'up' && mtf.alignment === 'bull-aligned') ||
          (trend === 'down' && mtf.alignment === 'bear-aligned')));

    return {
      symbol: spec.symbol,
      assetClass: spec.assetClass,
      price: priceAnchor,
      priceDecimals: spec.priceDecimals,
      changePct: Number(changePct.toFixed(2)),
      direction: evalRes.direction,
      rsi: last ? Number(last.rsi.toFixed(1)) : 50,
      volumeImbalance: evalRes.volumeImbalance,
      spreadBps: spec.typicalSpreadBps,
      trend,
      tf5m: mtf.tf5m,
      tf15m: mtf.tf15m,
      mtfAlignment: mtf.alignment,
      mtfConfirmed,
    };
  });
}

export interface HourlyExpectancyBucket {
  hour: number;
  label: string;
  trades: number;
  winRate: number;
  expectancy: number;
  netPnl: number;
}

export interface AssetClassExpectancyRow {
  assetClass: AssetClass;
  trades: number;
  winRate: number;
  profitFactor: number;
  expectancy: number;
  netPnl: number;
  avgR: number;
}

export function computeJournalAnalytics(trades: TradeRecord[]): {
  hourlyBuckets: HourlyExpectancyBucket[];
  assetRows: AssetClassExpectancyRow[];
} {
  const hourMap = new Map<number, TradeRecord[]>();
  const classOrder: AssetClass[] = ['stocks', 'crypto', 'futures', 'prop'];

  for (const t of trades) {
    const d = new Date(t.closedAtIso);
    const h = Number.isNaN(d.getTime()) ? 0 : d.getHours();
    const list = hourMap.get(h) ?? [];
    list.push(t);
    hourMap.set(h, list);
  }

  const hourlyBuckets: HourlyExpectancyBucket[] = Array.from(hourMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hour, list]) => {
      const wins = list.filter((t) => t.pnl > 0).length;
      const netPnl = list.reduce((s, t) => s + t.pnl, 0);
      return {
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        trades: list.length,
        winRate: Number(((wins / Math.max(1, list.length)) * 100).toFixed(1)),
        expectancy: Number((netPnl / Math.max(1, list.length)).toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
      };
    });

  const assetRows: AssetClassExpectancyRow[] = classOrder.map((cls) => {
    const list = trades.filter((t) => t.assetClass === cls);
    const wins = list.filter((t) => t.pnl > 0);
    const losses = list.filter((t) => t.pnl <= 0);
    const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const netPnl = list.reduce((s, t) => s + t.pnl, 0);
    const avgR = list.length > 0 ? list.reduce((s, t) => s + t.rMultiple, 0) / list.length : 0;

    return {
      assetClass: cls,
      trades: list.length,
      winRate: list.length > 0 ? Number(((wins.length / list.length) * 100).toFixed(1)) : 0,
      profitFactor:
        list.length === 0 ? 0 : grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 3.5 : 0,
      expectancy: list.length > 0 ? Number((netPnl / list.length).toFixed(2)) : 0,
      netPnl: Number(netPnl.toFixed(2)),
      avgR: Number(avgR.toFixed(2)),
    };
  });

  return { hourlyBuckets, assetRows };
}
