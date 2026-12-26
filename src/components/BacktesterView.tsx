import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Download, Lock, Play, Save, Sparkles, XCircle } from 'lucide-react';
import { PARAM_LABELS } from '../lib/constants';
import { formatCurrency, formatPct, formatPrice, formatTimeShort } from '../lib/formatters';
import { hydrateLiveCandles, runBacktest, runWalkForwardGate } from '../lib/marketEngine';
import type {
  AiBrainConfig,
  BacktestResult,
  Candle,
  CustomIndicatorDef,
  FeedSource,
  InstrumentSpec,
  OptimizeRecommendation,
  RiskConfig,
  StrategyParams,
  StrategyVersion,
  Timeframe,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';
import { ConsensusVoteTable } from './ConsensusVoteTable';
import {
  PROP_EVAL_PRESETS,
  runMonteCarloPropSim,
  runParameterGridSweep,
  type GridSweepAxisMode,
  type PropEvalPreset,
} from '../lib/quantAnalytics';
import {
  STRATEGY_LIBRARY,
  runMonteCarloStress,
  runStrategyLeaderboard,
  type MonteCarloSummary,
  type StrategyBacktestRow,
} from '../lib/strategyLibrary';

interface BacktesterViewProps {
  instruments: InstrumentSpec[];
  activeVersion: StrategyVersion;
  baselineVersion: StrategyVersion;
  riskConfig: RiskConfig;
  aiConfig: AiBrainConfig;
  savedBacktests: Array<{
    id: string;
    symbol: string;
    timeframe: Timeframe;
    barsTested: number;
    netPnl: number;
    returnPct: number;
    winRate: number;
    profitFactor: number;
    sharpeRatio: number;
    maxDrawdownPct: number;
    propRulePassed: boolean;
    createdAtIso: string;
  }>;
  onSaveBacktest: (result: BacktestResult) => Promise<void>;
  onPromoteParams: (params: StrategyParams, label: string, rationale: string, expectedImpact: string) => void;
  customIndicators?: CustomIndicatorDef[];
}

function escapeCsv(val: string | number): string {
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function formatHoldDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function BacktesterView({
  instruments,
  activeVersion,
  baselineVersion,
  riskConfig,
  aiConfig,
  savedBacktests,
  onSaveBacktest,
  onPromoteParams,
  customIndicators = [],
}: BacktesterViewProps) {
  const [symbol, setSymbol] = useState<string>(instruments[0].symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [barsCount, setBarsCount] = useState<number>(360);
  const [startingCapital, setStartingCapital] = useState<number>(50000);
  const [slippageBps, setSlippageBps] = useState<number>(1.2);
  const [useLiveBars, setUseLiveBars] = useState<boolean>(true);
  const [selectedCustomId, setSelectedCustomId] = useState<string>('');
  const [chartTab, setChartTab] = useState<'equity' | 'candles'>('equity');
  const [draftParams, setDraftParams] = useState<StrategyParams>(activeVersion.params);
  const [liveCandles, setLiveCandles] = useState<Candle[] | null>(null);
  const [dataSource, setDataSource] = useState<FeedSource>('simulated');
  const [liveFallbackNotice, setLiveFallbackNotice] = useState<string | null>(null);
  const [loadingBars, setLoadingBars] = useState(false);

  const ruleCapableIndicators = useMemo(
    () => customIndicators.filter((ci) => Boolean(ci.entryRule && ci.entryRule.trim())),
    [customIndicators]
  );

  const activeCustomIndicator = useMemo(
    () => ruleCapableIndicators.find((ci) => ci.id === selectedCustomId) ?? null,
    [ruleCapableIndicators, selectedCustomId]
  );

  useEffect(() => {
    if (selectedCustomId && !ruleCapableIndicators.some((ci) => ci.id === selectedCustomId)) {
      setSelectedCustomId('');
    }
  }, [ruleCapableIndicators, selectedCustomId]);

  const selectedSpec = useMemo(
    () => instruments.find((i) => i.symbol === symbol) ?? instruments[0],
    [instruments, symbol]
  );

  // Guard against a deleted custom symbol leaving symbol stale
  useEffect(() => {
    if (!instruments.some((i) => i.symbol === symbol) && instruments[0]) {
      setSymbol(instruments[0].symbol);
    }
  }, [instruments, symbol]);

  const autoBE = riskConfig.autoBreakevenAt1R ?? true;
  const atrTrail = riskConfig.atrTrailingEnabled ?? true;
  const partialTP = riskConfig.partialTakeProfitAt15R ?? true;

  const initialSeed = `bt-5m-360`;
  const [result, setResult] = useState<BacktestResult>(() =>
    runBacktest({
      spec: instruments[0],
      timeframe: '5m',
      params: activeVersion.params,
      startingCapital: 50000,
      riskPerTradePct: riskConfig.riskPerTradePct,
      slippageBps: 1.2,
      barsCount: 360,
      propMaxDailyLossPct: riskConfig.maxDailyLossPct,
      propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
      autoBreakevenAt1R: autoBE,
      atrTrailingEnabled: atrTrail,
      partialTakeProfitAt15R: partialTP,
      seedSuffix: initialSeed,
      strategyVersion: activeVersion.version,
      feedSource: 'simulated',
    })
  );
  const [baselineResult, setBaselineResult] = useState<BacktestResult>(() =>
    runBacktest({
      spec: instruments[0],
      timeframe: '5m',
      params: baselineVersion.params,
      startingCapital: 50000,
      riskPerTradePct: riskConfig.riskPerTradePct,
      slippageBps: 1.2,
      barsCount: 360,
      propMaxDailyLossPct: riskConfig.maxDailyLossPct,
      propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
      autoBreakevenAt1R: autoBE,
      atrTrailingEnabled: atrTrail,
      partialTakeProfitAt15R: partialTP,
      seedSuffix: initialSeed,
      strategyVersion: baselineVersion.version,
      feedSource: 'simulated',
    })
  );

  const [optimizing, setOptimizing] = useState(false);
  const [optError, setOptError] = useState<string | null>(null);
  const [optNote, setOptNote] = useState<OptimizeRecommendation | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [propPresetId, setPropPresetId] = useState<PropEvalPreset['id']>('topstep-50k');
  const [sweepAxis, setSweepAxis] = useState<GridSweepAxisMode>('atr');
  const [sweepRunNonce, setSweepRunNonce] = useState(0);

  const draftParamsRef = useRef(draftParams);
  draftParamsRef.current = draftParams;

  // Fetch up to 1,000 real live candles whenever symbol, timeframe, barsCount, or Live bars toggle changes
  useEffect(() => {
    if (!useLiveBars) {
      setLiveCandles(null);
      setDataSource('simulated');
      setLiveFallbackNotice(null);
      setLoadingBars(false);
      return;
    }
    let cancelled = false;
    setLoadingBars(true);
    setLiveFallbackNotice(null);
    const reqLimit = Math.min(1000, Math.max(60, barsCount));

    fetch(
      `/api/market/candles?symbol=${encodeURIComponent(selectedSpec.symbol)}&timeframe=${timeframe}&limit=${reqLimit}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json && Array.isArray(json.candles) && json.candles.length >= 60) {
          const hydrated = hydrateLiveCandles(json.candles, selectedSpec, timeframe, draftParamsRef.current);
          setLiveCandles(hydrated);
          setDataSource((json.source as FeedSource) || 'live-yahoo');
          if (hydrated.length < barsCount * 0.85) {
            setLiveFallbackNotice(
              `Exchange returned ${hydrated.length} of ${barsCount} requested ${timeframe} bars.`
            );
          } else {
            setLiveFallbackNotice(null);
          }
        } else {
          setLiveCandles(null);
          setDataSource('simulated');
          setLiveFallbackNotice(`Live feed unavailable for ${selectedSpec.symbol}; using simulated bars.`);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveCandles(null);
          setDataSource('simulated');
          setLiveFallbackNotice(`Could not reach live feed for ${selectedSpec.symbol}; using simulated bars.`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBars(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSpec, timeframe, barsCount, useLiveBars]);

  const executeBacktest = useCallback(
    (overrideParams?: StrategyParams) => {
      const useParams = overrideParams ?? draftParamsRef.current;
      const seed = `bt-${timeframe}-${barsCount}`;
      const ext = useLiveBars && liveCandles && liveCandles.length >= 60 ? liveCandles : undefined;
      const effectiveSource: FeedSource = ext ? dataSource : 'simulated';

      const customRule = activeCustomIndicator
        ? {
            name: activeCustomIndicator.name,
            expression: activeCustomIndicator.expression,
            entryRule: activeCustomIndicator.entryRule,
            exitRule: activeCustomIndicator.exitRule,
          }
        : undefined;

      const next = runBacktest({
        spec: selectedSpec,
        timeframe,
        params: useParams,
        startingCapital,
        riskPerTradePct: riskConfig.riskPerTradePct,
        slippageBps,
        barsCount,
        propMaxDailyLossPct: riskConfig.maxDailyLossPct,
        propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
        autoBreakevenAt1R: autoBE,
        atrTrailingEnabled: atrTrail,
        partialTakeProfitAt15R: partialTP,
        seedSuffix: seed,
        strategyVersion: activeVersion.version,
        externalCandles: ext,
        feedSource: effectiveSource,
        customIndicatorRule: customRule,
      });

      const base = runBacktest({
        spec: selectedSpec,
        timeframe,
        params: baselineVersion.params,
        startingCapital,
        riskPerTradePct: riskConfig.riskPerTradePct,
        slippageBps,
        barsCount,
        propMaxDailyLossPct: riskConfig.maxDailyLossPct,
        propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
        autoBreakevenAt1R: autoBE,
        atrTrailingEnabled: atrTrail,
        partialTakeProfitAt15R: partialTP,
        seedSuffix: seed,
        strategyVersion: baselineVersion.version,
        externalCandles: ext,
        feedSource: effectiveSource,
      });

      setResult(next);
      setBaselineResult(base);
      setSavedNotice(null);
      setSaveError(null);
      setSweepRunNonce((n) => n + 1);
    },
    [
      selectedSpec,
      timeframe,
      barsCount,
      startingCapital,
      slippageBps,
      useLiveBars,
      liveCandles,
      dataSource,
      riskConfig.riskPerTradePct,
      riskConfig.maxDailyLossPct,
      riskConfig.maxTrailingDrawdownPct,
      autoBE,
      atrTrail,
      partialTP,
      activeVersion.version,
      baselineVersion.params,
      baselineVersion.version,
      activeCustomIndicator,
    ]
  );

  // Auto-re-run whenever instrument, timeframe, bars, capital, slippage, live bars, or risk rules change
  useEffect(() => {
    if (useLiveBars && loadingBars) return;
    const timer = window.setTimeout(() => {
      executeBacktest();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [executeBacktest, useLiveBars, loadingBars]);

  // Clear AI optimizer suggestion when switching symbol or timeframe so stale params are never promoted
  useEffect(() => {
    setOptNote(null);
    setOptError(null);
  }, [selectedSpec.symbol, timeframe]);

  const handleOptimize = async () => {
    setOptimizing(true);
    setOptError(null);
    try {
      const res = await fetch('/api/agent/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSpec.symbol,
          timeframe,
          assetClass: selectedSpec.assetClass,
          currentParams: draftParams,
          backtestSummary: {
            netPnl: result.netPnl,
            returnPct: result.returnPct,
            totalTrades: result.totalTrades,
            winRate: result.winRate,
            profitFactor: result.profitFactor,
            sharpeRatio: result.sharpeRatio,
            maxDrawdownPct: result.maxDrawdownPct,
            expectancy: result.expectancy,
            avgWin: result.avgWin,
            avgLoss: result.avgLoss,
            maxConsecutiveLosses: result.maxConsecutiveLosses,
            propRulePassed: result.propRulePassed,
          },
          aiConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setOptError(json.error || 'Optimization request failed.');
        return;
      }
      setOptNote(json);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : 'Unable to reach optimizer endpoint.');
    } finally {
      setOptimizing(false);
    }
  };

  // Mandatory 60/40 walk-forward gate evaluated whenever an AI optimization proposal is present
  const optWalkForward = useMemo(() => {
    if (!optNote) return null;
    return runWalkForwardGate({
      spec: selectedSpec,
      timeframe,
      feedSource: result.feedSource ?? dataSource,
      currentParams: activeVersion.params,
      proposedParams: optNote.proposedParams,
      startingCapital,
      riskPerTradePct: riskConfig.riskPerTradePct,
      slippageBps,
      propMaxDailyLossPct: riskConfig.maxDailyLossPct,
      propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
      autoBreakevenAt1R: autoBE,
      atrTrailingEnabled: atrTrail,
      partialTakeProfitAt15R: partialTP,
      externalCandles: result.candlesUsed,
    });
  }, [
    optNote,
    selectedSpec,
    timeframe,
    result.feedSource,
    result.candlesUsed,
    dataSource,
    activeVersion.params,
    startingCapital,
    riskConfig.riskPerTradePct,
    slippageBps,
    riskConfig.maxDailyLossPct,
    riskConfig.maxTrailingDrawdownPct,
    autoBE,
    atrTrail,
    partialTP,
  ]);

  const optQuorumMet = optNote ? optNote.consensusStatus !== 'quorum_not_met' : false;
  const canPromoteOpt = Boolean(optNote && optQuorumMet && optWalkForward?.passed);

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSavedNotice(null);
    try {
      await onSaveBacktest(result);
      setSavedNotice('Backtest snapshot saved to workspace.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save backtest snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (result.trades.length === 0) return;
    const headers = [
      'Index',
      'ClosedAtISO',
      'Symbol',
      'Side',
      'Qty',
      'EntryPrice',
      'ExitPrice',
      'NetPnL',
      'RMultiple',
      'Fees',
      'SlippageBps',
      'HoldSeconds',
      'ExitReason',
      'StrategyVersion',
    ];
    const rows = result.trades.map((t, idx) =>
      [
        idx + 1,
        t.closedAtIso,
        t.symbol,
        t.side,
        t.qty,
        t.entryPrice,
        t.exitPrice,
        t.pnl,
        t.rMultiple,
        t.fees,
        t.slippageBps,
        t.holdSeconds,
        t.exitReason,
        t.strategyVersion,
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strata-backtest-${result.symbol}-${result.timeframe}-${result.barsTested}bars.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const mergedEquity = useMemo(() => {
    return result.equityCurve.map((pt, idx) => ({
      label: pt.label,
      candidate: pt.equity,
      baseline: baselineResult.equityCurve[idx]?.equity ?? startingCapital,
      drawdownPct: pt.drawdownPct,
    }));
  }, [result, baselineResult, startingCapital]);

  const splitLabel =
    mergedEquity.length > 5
      ? mergedEquity[Math.floor(mergedEquity.length * 0.6)]?.label
      : undefined;

  const selectedPropPreset =
    PROP_EVAL_PRESETS.find((p) => p.id === propPresetId) ?? PROP_EVAL_PRESETS[0];

  const monteCarlo = useMemo(
    () =>
      runMonteCarloPropSim({
        preset: selectedPropPreset,
        sourceTrades: result.trades,
        startingCapital: result.startingCapital,
        runs: 1000,
      }),
    [selectedPropPreset, result.trades, result.startingCapital]
  );

  // Sync grid sweep inputs with active settings so the 5x5 heatmap is never stale
  const gridSweep = useMemo(
    () =>
      runParameterGridSweep({
        spec: selectedSpec,
        timeframe,
        baseParams: draftParams,
        mode: sweepAxis,
        startingCapital,
        riskPerTradePct: riskConfig.riskPerTradePct,
        slippageBps,
        barsCount,
        propMaxDailyLossPct: riskConfig.maxDailyLossPct,
        propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
        autoBreakevenAt1R: autoBE,
        atrTrailingEnabled: atrTrail,
        partialTakeProfitAt15R: partialTP,
        externalCandles:
          useLiveBars && liveCandles && liveCandles.length >= 60 ? liveCandles : undefined,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      selectedSpec,
      timeframe,
      sweepAxis,
      useLiveBars,
      liveCandles,
      startingCapital,
      riskConfig.riskPerTradePct,
      riskConfig.maxDailyLossPct,
      riskConfig.maxTrailingDrawdownPct,
      slippageBps,
      barsCount,
      autoBE,
      atrTrail,
      partialTP,
      sweepRunNonce,
    ]
  );

  const chartCandles = result.candlesUsed ?? (useLiveBars ? liveCandles : null) ?? [];

  return (
    <div className="space-y-6">
      {/* Configuration Toolbar */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-3.5 sm:p-5 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3 flex-1">
          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Instrument</span>
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs"
            >
              {instruments.map((i) => (
                <option key={i.symbol} value={i.symbol}>
                  {i.symbol} ({i.assetClass})
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Timeframe</span>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as Timeframe)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs font-mono"
            >
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
              <option value="1d">1d</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Bars</span>
            <select
              value={barsCount}
              onChange={(e) => setBarsCount(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs font-mono"
            >
              <option value={240}>240 bars</option>
              <option value={360}>360 bars</option>
              <option value={600}>600 bars</option>
              <option value={1000}>1,000 bars</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Capital ($) · min $100</span>
            <input
              type="number"
              min={100}
              step={100}
              value={startingCapital}
              onChange={(e) => setStartingCapital(Math.max(100, Number(e.target.value) || 100))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs font-mono tabular-nums"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {[100, 500, 1000, 5000, 50000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setStartingCapital(amt)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded border cursor-pointer transition-colors ${
                    startingCapital === amt
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                      : 'border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  ${amt >= 1000 ? `${amt / 1000}K` : amt}
                </button>
              ))}
            </div>
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Slippage (bps)</span>
            <input
              type="number"
              min={0}
              max={15}
              step={0.2}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs font-mono tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="flex items-center gap-1.5 text-xs text-slate-300 mr-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useLiveBars}
              onChange={(e) => setUseLiveBars(e.target.checked)}
              className="accent-[#0EA5E9] w-3.5 h-3.5"
            />
            <span>Live bars</span>
          </label>

          <button
            onClick={() => executeBacktest()}
            disabled={useLiveBars && loadingBars}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8] disabled:opacity-55 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{loadingBars ? 'Loading...' : 'Run backtest'}</span>
          </button>

          <button
            onClick={handleOptimize}
            disabled={optimizing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-slate-100 hover:bg-[#1C273B] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{optimizing ? 'Optimizing...' : 'Tune with AI'}</span>
          </button>

          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#111827] text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save run'}</span>
          </button>
        </div>
      </div>

      {/* Engine Status & Realism Disclosure Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            Feed:{' '}
            <span className={result.feedSource && result.feedSource !== 'simulated' ? 'text-emerald-400' : 'text-slate-300'}>
              {loadingBars ? 'Loading live bars...' : result.feedSource ?? dataSource}
            </span>
          </span>
          <span aria-hidden="true">·</span>
          <span>Next-bar open fills</span>
          <span aria-hidden="true">·</span>
          <span>Stop-first conservative</span>
          <span aria-hidden="true">·</span>
          <span>
            Rules: {autoBE ? 'BE@1R' : 'No BE'} / {atrTrail ? 'ATR Trail' : 'No Trail'} / {partialTP ? '50%@1.5R' : 'Full Hold'}
          </span>
          {ruleCapableIndicators.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-slate-400">Signal:</span>
                <select
                  value={selectedCustomId}
                  onChange={(e) => setSelectedCustomId(e.target.value)}
                  className="px-2 py-0.5 rounded bg-[#0B0F17] border border-slate-700 text-slate-200 text-[11px]"
                >
                  <option value="">Built-in scalp rules</option>
                  {ruleCapableIndicators.map((ci) => (
                    <option key={ci.id} value={ci.id}>
                      Custom: {ci.shortCode} ({ci.name})
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {(result.ambiguousBarsCount ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400">
                {result.ambiguousBarsCount} ambiguous bar{result.ambiguousBarsCount === 1 ? '' : 's'} (stop-first)
              </span>
            </>
          )}
          {result.openAtEndClosed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-sky-400">Open trade MTM closed at end</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          {liveFallbackNotice && <span className="text-amber-400/90">{liveFallbackNotice}</span>}
          {savedNotice && <span className="text-emerald-400">{savedNotice}</span>}
          {saveError && <span className="text-red-400">{saveError}</span>}
        </div>
      </div>

      {optError && (
        <div className="p-3.5 rounded-lg border border-red-500/35 bg-red-500/10 text-xs text-red-200">
          {optError}
        </div>
      )}

      {optNote && (
        <div className="border border-sky-500/30 rounded-xl bg-[#111827] p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <div className="text-xs font-medium text-sky-400">
                {optNote.providerSummary
                  ? `Parameter recommendation · ${optNote.providerSummary}`
                  : 'AI parameter recommendation'}
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">{optNote.rationale}</p>
              <p className="text-xs text-emerald-300">{optNote.expectedImpact}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setDraftParams(optNote.proposedParams);
                  executeBacktest(optNote.proposedParams);
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-white hover:bg-[#1C273B] cursor-pointer whitespace-nowrap"
              >
                Test proposed params
              </button>
              <button
                onClick={() => {
                  if (!canPromoteOpt) return;
                  onPromoteParams(
                    optNote.proposedParams,
                    `AI Backtest Opt (${result.symbol} ${timeframe})`,
                    `${optNote.rationale} [${optWalkForward?.summary ?? ''}]`,
                    optNote.expectedImpact
                  );
                }}
                disabled={!canPromoteOpt}
                title={
                  canPromoteOpt
                    ? 'Passed 60/40 walk-forward gate and consensus quorum'
                    : 'Blocked until 60/40 walk-forward gate passes and consensus quorum is met'
                }
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                  canPromoteOpt
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                }`}
              >
                {!canPromoteOpt && <Lock className="w-3.5 h-3.5" />}
                <span>{canPromoteOpt ? 'Promote live' : 'Promote locked (gate failed)'}</span>
              </button>
            </div>
          </div>

          {optWalkForward && (
            <div className="border border-slate-800/80 rounded-lg bg-[#0B0F17] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={optWalkForward.passed && optQuorumMet ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                  60/40 Walk-Forward Gate: {optWalkForward.passed ? 'Passed' : 'Blocked'} ({optWalkForward.barsInSample} IS / {optWalkForward.barsOutOfSample} OOS bars)
                  {!optQuorumMet ? ' · Quorum not met' : ''}
                </span>
                <span className="text-slate-500">{optWalkForward.summary}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {optWalkForward.checks.map((c) => (
                  <div
                    key={c.label}
                    className={`px-2.5 py-2 rounded border text-[11px] ${
                      c.passed
                        ? 'border-emerald-500/25 bg-emerald-500/5 text-emerald-200'
                        : 'border-red-500/25 bg-red-500/5 text-red-200'
                    }`}
                  >
                    <div className="flex items-center gap-1 font-medium">
                      {c.passed ? (
                        <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3 h-3 shrink-0 text-red-400" />
                      )}
                      <span className="truncate">{c.label}</span>
                    </div>
                    <div className="text-[10px] opacity-80 mt-0.5 leading-snug">{c.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {optNote.warnings && optNote.warnings.length > 0 && (
            <ul className="text-xs text-amber-300/90 list-disc pl-4 space-y-1">
              {optNote.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}

          <ConsensusVoteTable
            consensusStatus={optNote.consensusStatus}
            agreementRatio={optNote.agreementRatio}
            dissentSummary={optNote.dissentSummary}
            providerSummary={optNote.providerSummary}
            votes={optNote.votes}
          />
        </div>
      )}

      {/* Result KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px bg-slate-800/80 border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Net P&amp;L</div>
          <div className={`font-mono tabular-nums text-base font-semibold mt-1 truncate ${result.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {formatCurrency(result.netPnl, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            {formatPct(result.returnPct, true)}
          </div>
        </div>

        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Win rate · Trades</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1 truncate">
            {result.winRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            {result.wins}W / {result.losses}L ({result.totalTrades})
          </div>
        </div>

        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Profit factor</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1 truncate">
            {result.profitFactor.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            Baseline {baselineResult.profitFactor.toFixed(2)}
          </div>
        </div>

        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Sharpe / Sortino</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1 truncate">
            {result.sharpeRatio.toFixed(2)} / {result.sortinoRatio.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            Exp {formatCurrency(result.expectancy, true)}
          </div>
        </div>

        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Max drawdown</div>
          <div className="font-mono tabular-nums text-base font-semibold text-amber-400 mt-1 truncate">
            -{result.maxDrawdownPct.toFixed(2)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            Fees {formatCurrency(result.totalFees)}
          </div>
        </div>

        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400">Prop rule check</div>
          <div className={`text-base font-semibold mt-1 ${result.propRulePassed ? 'text-emerald-400' : 'text-red-400'}`}>
            {result.propRulePassed ? 'Passed' : 'Breached'}
          </div>
          <div
            className="text-[11px] text-slate-500 mt-0.5 truncate"
            title={
              result.propViolationReason ||
              `Within calendar-day & trailing limits (max single risk $${(result.actualMaxRiskDollars ?? 0).toFixed(0)})`
            }
          >
            {result.propViolationReason ||
              ((result.actualMaxRiskDollars ?? 0) > 0
                ? `Max risk ${formatCurrency(result.actualMaxRiskDollars ?? 0)}`
                : 'Within limits')}
          </div>
        </div>
      </div>

      {/* Charts + Parameter Tuner Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 space-y-6">
          <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                <button
                  onClick={() => setChartTab('equity')}
                  className={`px-3 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                    chartTab === 'equity' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Equity curve
                </button>
                <button
                  onClick={() => setChartTab('candles')}
                  className={`px-3 py-1 text-xs rounded-md transition-colors cursor-pointer ${
                    chartTab === 'candles' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Bars &amp; fill markers
                </button>
              </div>
              <span className="text-xs text-slate-500">
                {result.symbol} · {result.timeframe} · {result.barsTested} bars
              </span>
            </div>

            {chartTab === 'equity' ? (
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={mergedEquity} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: 'rgba(148,163,184,0.14)' }}
                    tickLine={false}
                    minTickGap={40}
                  />
                  <YAxis
                    orientation="right"
                    tickFormatter={(v) => `$${(Number(v) / 1000).toFixed(1)}k`}
                    tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid rgba(148,163,184,0.22)',
                      borderRadius: 8,
                      fontSize: 12,
                      fontFamily: 'JetBrains Mono',
                    }}
                  />
                  {splitLabel && (
                    <ReferenceLine
                      x={splitLabel}
                      stroke="#F59E0B"
                      strokeDasharray="4 4"
                      label={{ value: 'OOS', fill: '#F59E0B', fontSize: 10, position: 'insideTopRight' }}
                    />
                  )}
                  <Line type="monotone" dataKey="candidate" name="Candidate" stroke="#38BDF8" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="baseline" name="Baseline v1" stroke="#64748B" strokeWidth={1.5} strokeDasharray="4 3" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : chartCandles.length > 0 ? (
              <CandlestickChart
                candles={chartCandles}
                spec={instruments.find((i) => i.symbol === result.symbol) ?? selectedSpec}
                params={result.params}
                trades={result.trades}
                openPositions={[]}
                height={270}
              />
            ) : (
              <div className="h-[260px] flex items-center justify-center text-xs text-slate-400">
                No bars available for this run.
              </div>
            )}
          </div>

          <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
            <h3 className="font-display text-sm font-semibold text-white mb-3">
              Drawdown profile (%)
            </h3>
            <ResponsiveContainer width="100%" height={150}>
              <AreaChart data={mergedEquity} margin={{ top: 4, right: 8, left: 4, bottom: 0 }}>
                <XAxis dataKey="label" hide />
                <YAxis
                  orientation="right"
                  tickFormatter={(v) => `${Number(v).toFixed(1)}%`}
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid rgba(148,163,184,0.22)',
                    borderRadius: 8,
                    fontSize: 12,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="drawdownPct"
                  name="Drawdown %"
                  stroke="#EF4444"
                  fill="#EF4444"
                  fillOpacity={0.14}
                  strokeWidth={1.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Parameter Controls */}
        <div className="xl:col-span-4 border border-slate-800/80 rounded-xl bg-[#111827] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">Strategy parameters</h3>
            <button
              onClick={() => {
                setDraftParams(activeVersion.params);
                executeBacktest(activeVersion.params);
              }}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Reset to v{activeVersion.version}
            </button>
          </div>

          <div className="space-y-3">
            {(Object.keys(PARAM_LABELS) as (keyof StrategyParams)[]).map((key) => {
              const meta = PARAM_LABELS[key];
              return (
                <div key={key}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-400">{meta.label}</span>
                    <span className="font-mono tabular-nums text-white">
                      {draftParams[key]}
                      {meta.unit ? ` ${meta.unit}` : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    value={draftParams[key]}
                    onChange={(e) => {
                      const next = { ...draftParams, [key]: Number(e.target.value) };
                      setDraftParams(next);
                    }}
                    onMouseUp={() => executeBacktest()}
                    onTouchEnd={() => executeBacktest()}
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Monte Carlo Prop Simulator + 5x5 Parameter Sensitivity Grid Sweep */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-6 border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Monte Carlo prop evaluation odds (1,000 runs)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Bootstrapped 30-day equity paths using current backtest trade distribution
              </p>
            </div>
            <select
              value={propPresetId}
              onChange={(e) => setPropPresetId(e.target.value as PropEvalPreset['id'])}
              className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-white"
            >
              {PROP_EVAL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {monteCarlo.insufficientTrades ? (
            <div className="h-[260px] border border-dashed border-slate-800 rounded-lg flex flex-col items-center justify-center px-6 text-center gap-1.5">
              <div className="text-sm font-medium text-slate-300">
                Not enough trades for Monte Carlo simulation
              </div>
              <p className="text-xs text-slate-500 max-w-sm">
                This backtest produced {result.trades.length} trade{result.trades.length === 1 ? '' : 's'} (at least 4 closed trades are required so pass/bust odds reflect real results instead of synthetic filler). Try more bars or a lower Flow Imbalance threshold.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 text-xs border-y border-slate-800/70 py-3">
                <div>
                  <div className="text-slate-500">Pass odds</div>
                  <div className="font-mono tabular-nums text-emerald-400 font-semibold mt-0.5">
                    {monteCarlo.passPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Bust odds</div>
                  <div className="font-mono tabular-nums text-red-400 font-semibold mt-0.5">
                    {monteCarlo.bustPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Open (30d)</div>
                  <div className="font-mono tabular-nums text-slate-200 font-semibold mt-0.5">
                    {monteCarlo.openPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Med. pass</div>
                  <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                    {monteCarlo.medianDaysToPass != null ? `${monteCarlo.medianDaysToPass}d` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Worst 5% DD</div>
                  <div className="font-mono tabular-nums text-amber-400 font-semibold mt-0.5">
                    -{monteCarlo.worst5PctDD.toFixed(2)}%
                  </div>
                </div>
              </div>

              <ResponsiveContainer width="100%" height={210}>
                <LineChart data={monteCarlo.fanCurve} margin={{ top: 6, right: 8, left: 4, bottom: 0 }}>
                  <XAxis
                    dataKey="day"
                    tickFormatter={(d) => `D${d}`}
                    tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: 'rgba(148,163,184,0.14)' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    orientation="right"
                    domain={['auto', 'auto']}
                    tickFormatter={(v) => `$${(Number(v) / 1000).toFixed(1)}k`}
                    tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid rgba(148,163,184,0.22)',
                      borderRadius: 8,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                  />
                  <Line type="monotone" dataKey="target" name="Target" stroke="#10B981" strokeDasharray="3 3" strokeWidth={1.2} dot={false} />
                  <Line type="monotone" dataKey="floor" name="DD Floor" stroke="#EF4444" strokeDasharray="3 3" strokeWidth={1.2} dot={false} />
                  <Line type="monotone" dataKey="p90" name="P90" stroke="#38BDF8" strokeWidth={1.4} dot={false} />
                  <Line type="monotone" dataKey="p50" name="Median P50" stroke="#F8FAFC" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="p10" name="P10" stroke="#F59E0B" strokeWidth={1.4} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </>
          )}
          <div className="text-[11px] text-slate-500">
            Target +{selectedPropPreset.profitTargetPct}% · Daily DD {selectedPropPreset.dailyLossLimitPct}% · Trailing DD {selectedPropPreset.maxTrailingDDPct}% · Consistency breach on pass:{' '}
            <span className="font-mono tabular-nums text-slate-300">
              {monteCarlo.insufficientTrades ? '—' : `${monteCarlo.consistencyBreachPct.toFixed(1)}%`}
            </span>
          </div>
        </div>

        <div className="xl:col-span-6 border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Parameter sensitivity sweep (5×5)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Click any cell to load its parameters and re-run the backtest
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
              <button
                onClick={() => setSweepAxis('atr')}
                className={`px-2.5 py-1 text-[11px] rounded-md cursor-pointer ${
                  sweepAxis === 'atr' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400'
                }`}
              >
                ATR Stop × Target
              </button>
              <button
                onClick={() => setSweepAxis('ema-flow')}
                className={`px-2.5 py-1 text-[11px] rounded-md cursor-pointer ${
                  sweepAxis === 'ema-flow' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400'
                }`}
              >
                EMA × Flow
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono tabular-nums border-separate border-spacing-1">
              <thead>
                <tr>
                  <th className="text-left text-slate-500 font-sans font-normal pb-1 pr-2">
                    {gridSweep.rowLabel} / {gridSweep.colLabel}
                  </th>
                  {gridSweep.colValues.map((cv) => (
                    <th key={cv} className="text-center text-slate-400 pb-1">
                      {cv}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {gridSweep.cells.map((row, rIdx) => (
                  <tr key={gridSweep.rowValues[rIdx]}>
                    <td className="text-slate-400 pr-2 font-medium">
                      {gridSweep.rowValues[rIdx]}
                    </td>
                    {row.map((cell) => {
                      const isBest =
                        cell.rowVal === gridSweep.bestCell.rowVal &&
                        cell.colVal === gridSweep.bestCell.colVal;
                      const bgClass = !cell.propRulePassed
                        ? 'bg-red-950/60 border-red-900/60 text-red-200'
                        : cell.profitFactor >= 1.6
                          ? 'bg-emerald-950/75 border-emerald-700/50 text-emerald-200'
                          : cell.profitFactor >= 1.15
                            ? 'bg-sky-950/65 border-sky-800/50 text-sky-200'
                            : cell.returnPct < 0
                              ? 'bg-red-950/40 border-slate-800 text-red-300'
                              : 'bg-slate-900/70 border-slate-800 text-slate-300';
                      return (
                        <td key={`${cell.rowVal}-${cell.colVal}`} className="p-0">
                          <button
                            onClick={() => {
                              setDraftParams(cell.params);
                              executeBacktest(cell.params);
                            }}
                            title={`PF ${cell.profitFactor.toFixed(2)} · Ret ${cell.returnPct.toFixed(2)}% · DD -${cell.maxDrawdownPct.toFixed(2)}% · ${cell.totalTrades} trades`}
                            className={`w-full rounded-md border px-2 py-2 text-center transition-colors cursor-pointer hover:border-sky-400 ${bgClass} ${
                              isBest ? 'ring-1 ring-[#38BDF8]' : ''
                            }`}
                          >
                            <div className="font-semibold">PF {cell.profitFactor.toFixed(2)}</div>
                            <div className="text-[10px] opacity-80">
                              {cell.returnPct >= 0 ? '+' : ''}
                              {cell.returnPct.toFixed(1)}%
                            </div>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Best cell: {gridSweep.bestCell.rowVal} × {gridSweep.bestCell.colVal} (PF{' '}
              <span className="font-mono text-emerald-400">{gridSweep.bestCell.profitFactor.toFixed(2)}</span>
              , DD -{gridSweep.bestCell.maxDrawdownPct.toFixed(2)}%)
            </span>
            <button
              onClick={() => setSweepRunNonce((n) => n + 1)}
              className="text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Refresh grid
            </button>
          </div>
        </div>
      </div>

      {/* Trade-by-Trade Log with CSV Export */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Simulated trade log ({result.trades.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Next-bar open entries · stop-first intrabar fills · exact post-rounding R-multiples
            </p>
          </div>
          <button
            onClick={handleExportCsv}
            disabled={result.trades.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-[#0EA5E9]/60 hover:text-white disabled:opacity-45 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        {result.trades.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No trades triggered for {result.symbol} on {result.timeframe}. Lower <span className="text-slate-200">Flow Imbalance</span> or widen the RSI bands to generate entries.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#111827] z-10">
                <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                  <th className="text-left px-5 py-2">#</th>
                  <th className="text-left px-3 py-2">Closed</th>
                  <th className="text-left px-3 py-2">Side</th>
                  <th className="text-right px-3 py-2">Qty</th>
                  <th className="text-right px-3 py-2">Entry</th>
                  <th className="text-right px-3 py-2">Exit</th>
                  <th className="text-right px-3 py-2">P&amp;L</th>
                  <th className="text-right px-3 py-2">R</th>
                  <th className="text-right px-3 py-2">Fees</th>
                  <th className="text-right px-3 py-2">Hold</th>
                  <th className="text-right px-5 py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50 font-mono tabular-nums">
                {result.trades.map((t, idx) => {
                  const dec = (instruments.find((i) => i.symbol === t.symbol) ?? selectedSpec).priceDecimals;
                  return (
                    <tr key={t.id} className="hover:bg-[#161F30]/60">
                      <td className="px-5 py-2 text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{formatTimeShort(t.closedAtIso)}</td>
                      <td className={`px-3 py-2 font-sans font-medium ${t.side === 'long' ? 'text-emerald-400' : 'text-red-400'}`}>
                        {t.side === 'long' ? 'Long' : 'Short'}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">{t.qty}</td>
                      <td className="px-3 py-2 text-right text-slate-300">{formatPrice(t.entryPrice, dec)}</td>
                      <td className="px-3 py-2 text-right text-slate-300">{formatPrice(t.exitPrice, dec)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${t.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {formatCurrency(t.pnl, true)}
                      </td>
                      <td className={`px-3 py-2 text-right ${t.rMultiple >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {t.rMultiple >= 0 ? '+' : ''}
                        {t.rMultiple.toFixed(2)}R
                      </td>
                      <td className="px-3 py-2 text-right text-slate-500">{formatCurrency(t.fees)}</td>
                      <td className="px-3 py-2 text-right text-slate-400 whitespace-nowrap">{formatHoldDuration(t.holdSeconds)}</td>
                      <td className="px-5 py-2 text-right font-sans text-slate-300 whitespace-nowrap">{t.exitReason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {savedBacktests.length > 0 && (
        <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80">
            <h3 className="font-display text-sm font-semibold text-white">
              Saved backtest snapshots ({savedBacktests.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-500">
                  <th className="text-left px-5 py-2.5">Instrument</th>
                  <th className="text-left px-3 py-2.5">TF / Bars</th>
                  <th className="text-right px-3 py-2.5">Net P&amp;L</th>
                  <th className="text-right px-3 py-2.5">Win Rate</th>
                  <th className="text-right px-3 py-2.5">PF</th>
                  <th className="text-right px-3 py-2.5">Sharpe</th>
                  <th className="text-right px-3 py-2.5">Max DD</th>
                  <th className="text-right px-5 py-2.5">Prop Rules</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {savedBacktests.map((run) => (
                  <tr key={run.id} className="hover:bg-[#161F30]/60">
                    <td className="px-5 py-2.5 font-sans text-white font-medium">{run.symbol}</td>
                    <td className="px-3 py-2.5 text-slate-400">
                      {run.timeframe} · {run.barsTested}
                    </td>
                    <td className={`px-3 py-2.5 text-right ${run.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {formatCurrency(run.netPnl, true)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-200">{run.winRate.toFixed(1)}%</td>
                    <td className="px-3 py-2.5 text-right text-slate-200">{run.profitFactor.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-200">{run.sharpeRatio.toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-400">-{run.maxDrawdownPct.toFixed(2)}%</td>
                    <td className={`px-5 py-2.5 text-right font-sans ${run.propRulePassed ? 'text-emerald-400' : 'text-red-400'}`}>
                      {run.propRulePassed ? 'Pass' : 'Fail'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* 44-Strategy Quant Leaderboard & 1,000-Run Monte Carlo */}
      <StrategyLeaderboardPanel
        candles={chartCandles}
        spec={instruments.find((i) => i.symbol === result.symbol) ?? selectedSpec}
        startingCapital={startingCapital}
        riskPerTradePct={riskConfig.riskPerTradePct}
        maxDailyLossPct={riskConfig.maxDailyLossPct}
        maxTrailingDDPct={riskConfig.maxTrailingDrawdownPct}
        tradePnls={result.trades.map((t) => t.pnl)}
      />
    </div>
  );
}

function StrategyLeaderboardPanel({
  candles,
  spec,
  startingCapital,
  riskPerTradePct,
  maxDailyLossPct,
  maxTrailingDDPct,
  tradePnls,
}: {
  candles: Candle[];
  spec: InstrumentSpec;
  startingCapital: number;
  riskPerTradePct: number;
  maxDailyLossPct: number;
  maxTrailingDDPct: number;
  tradePnls: number[];
}) {
  const [catFilter, setCatFilter] = useState<string>('All');
  const [rows, setRows] = useState<StrategyBacktestRow[] | null>(null);
  const [mc, setMc] = useState<MonteCarloSummary | null>(null);
  const [targetPct, setTargetPct] = useState(8);

  const visibleRows = useMemo(() => {
    if (!rows) return [];
    return catFilter === 'All' ? rows : rows.filter((r) => r.category === catFilter);
  }, [rows, catFilter]);

  const categories = ['All', 'Trend', 'Mean Reversion', 'Volatility & Breakout', 'Momentum', 'SMC & Structure', 'Regime & Meta'];

  return (
    <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">
            {STRATEGY_LIBRARY.length}-Strategy Quant Leaderboard &amp; 1,000-Run Monte Carlo
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Ranks every built-in strategy on {spec.symbol} using {formatCurrency(startingCapital)} capital (minimum $100) and strict next-bar fills.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <span>Target %</span>
            <input
              type="number"
              min={1}
              max={100}
              value={targetPct}
              onChange={(e) => setTargetPct(Math.max(1, Number(e.target.value) || 8))}
              className="w-14 px-2 py-1 text-xs font-mono rounded bg-[#0B0F17] border border-slate-700 text-white"
            />
          </label>
          <button
            type="button"
            onClick={() =>
              setMc(runMonteCarloStress(tradePnls, startingCapital, targetPct, maxTrailingDDPct, 1000))
            }
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap"
          >
            Run 1,000× Monte Carlo
          </button>
          <button
            type="button"
            onClick={() =>
              setRows(
                runStrategyLeaderboard(
                  candles,
                  spec,
                  startingCapital,
                  riskPerTradePct,
                  maxDailyLossPct,
                  maxTrailingDDPct
                )
              )
            }
            disabled={candles.length < 40}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8] disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            Scan all {STRATEGY_LIBRARY.length} strategies
          </button>
        </div>
      </div>

      {mc && (
        <div className="px-5 py-3.5 border-b border-slate-800/80 bg-[#0B0F17] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <div className="text-[11px] text-slate-500">Prop Pass Prob</div>
            <div className="font-mono font-semibold text-emerald-400 mt-0.5">{mc.passProbabilityPct}%</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Ruin / Breach Prob</div>
            <div className={`font-mono font-semibold mt-0.5 ${mc.ruinProbabilityPct > 25 ? 'text-red-400' : 'text-amber-300'}`}>
              {mc.ruinProbabilityPct}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Median Final</div>
            <div className="font-mono text-white mt-0.5">{formatCurrency(mc.medianFinalEquity)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">P5 / P95 Final</div>
            <div className="font-mono text-slate-300 mt-0.5">
              {formatCurrency(mc.p5FinalEquity)} / {formatCurrency(mc.p95FinalEquity)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Median Max DD</div>
            <div className="font-mono text-amber-300 mt-0.5">-{mc.medianMaxDdPct}%</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">95th Pct DD</div>
            <div className="font-mono text-red-400 mt-0.5">-{mc.p95MaxDdPct}%</div>
          </div>
        </div>
      )}

      {rows && (
        <>
          <div className="px-5 py-2.5 border-b border-slate-800/80 flex items-center gap-1 overflow-x-auto bg-[#0B0F17]/50">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`px-2.5 py-1 text-[11px] rounded border whitespace-nowrap shrink-0 cursor-pointer ${
                  catFilter === cat
                    ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                    : 'border-slate-800 bg-[#080C12] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#111827]">
                <tr className="border-b border-slate-800/80 text-slate-500">
                  <th className="text-left px-5 py-2">#</th>
                  <th className="text-left px-3 py-2">Strategy</th>
                  <th className="text-left px-3 py-2">Category</th>
                  <th className="text-right px-3 py-2">Trades</th>
                  <th className="text-right px-3 py-2">Win %</th>
                  <th className="text-right px-3 py-2">PF</th>
                  <th className="text-right px-3 py-2">Net P&amp;L</th>
                  <th className="text-right px-3 py-2">Max DD</th>
                  <th className="text-right px-3 py-2">Sharpe</th>
                  <th className="text-right px-5 py-2">Prop</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {visibleRows.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-[#161F30]/60">
                    <td className="px-5 py-2 text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2 font-sans text-white font-medium" title={row.description}>
                      {row.name}
                    </td>
                    <td className="px-3 py-2 font-sans text-slate-400 whitespace-nowrap">{row.category}</td>
                    <td className="px-3 py-2 text-right text-slate-300">{row.trades}</td>
                    <td className="px-3 py-2 text-right text-slate-200">{row.winRate.toFixed(1)}%</td>
                    <td className="px-3 py-2 text-right text-slate-200">{row.profitFactor.toFixed(2)}</td>
                    <td className={`px-3 py-2 text-right font-semibold ${row.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {formatCurrency(row.netPnl, true)}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-400">-{row.maxDrawdownPct.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right text-slate-300">{row.sharpeRatio.toFixed(2)}</td>
                    <td className={`px-5 py-2 text-right font-sans ${row.passedProp ? 'text-emerald-400' : 'text-red-400'}`}>
                      {row.passedProp ? 'Pass' : 'Fail'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
