import { useEffect, useMemo, useState } from 'react';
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
import { Play, Save, Sparkles } from 'lucide-react';
import { PARAM_LABELS } from '../lib/constants';
import { formatCurrency, formatPct } from '../lib/formatters';
import { hydrateLiveCandles, runBacktest } from '../lib/marketEngine';
import type {
  BacktestResult,
  Candle,
  FeedSource,
  InstrumentSpec,
  RiskConfig,
  StrategyParams,
  StrategyVersion,
  Timeframe,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';

interface BacktesterViewProps {
  instruments: InstrumentSpec[];
  activeVersion: StrategyVersion;
  baselineVersion: StrategyVersion;
  riskConfig: RiskConfig;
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
}

export function BacktesterView({
  instruments,
  activeVersion,
  baselineVersion,
  riskConfig,
  savedBacktests,
  onSaveBacktest,
  onPromoteParams,
}: BacktesterViewProps) {
  const [symbol, setSymbol] = useState<string>(instruments[0].symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [barsCount, setBarsCount] = useState<number>(360);
  const [startingCapital, setStartingCapital] = useState<number>(50000);
  const [slippageBps, setSlippageBps] = useState<number>(1.2);
  const [useLiveBars, setUseLiveBars] = useState<boolean>(true);
  const [chartTab, setChartTab] = useState<'equity' | 'candles'>('equity');
  const [draftParams, setDraftParams] = useState<StrategyParams>(activeVersion.params);
  const [liveCandles, setLiveCandles] = useState<Candle[] | null>(null);
  const [dataSource, setDataSource] = useState<FeedSource>('simulated');
  const [loadingBars, setLoadingBars] = useState(false);

  const selectedSpec = useMemo(
    () => instruments.find((i) => i.symbol === symbol) ?? instruments[0],
    [instruments, symbol]
  );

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
      strategyVersion: activeVersion.version,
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
      strategyVersion: baselineVersion.version,
    })
  );

  const [optimizing, setOptimizing] = useState(false);
  const [optError, setOptError] = useState<string | null>(null);
  const [optNote, setOptNote] = useState<{
    rationale: string;
    expectedImpact: string;
    warnings: string[];
    proposedParams: StrategyParams;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!useLiveBars) {
      setLiveCandles(null);
      setDataSource('simulated');
      return;
    }
    let cancelled = false;
    setLoadingBars(true);
    fetch(`/api/market/candles?symbol=${encodeURIComponent(selectedSpec.symbol)}&timeframe=${timeframe}&limit=${Math.min(360, barsCount)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json && Array.isArray(json.candles) && json.candles.length >= 60) {
          const hydrated = hydrateLiveCandles(json.candles, selectedSpec, timeframe, draftParams);
          setLiveCandles(hydrated);
          setDataSource((json.source as FeedSource) || 'live-yahoo');
        } else {
          setLiveCandles(null);
          setDataSource('simulated');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLiveCandles(null);
          setDataSource('simulated');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBars(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSpec.symbol, timeframe, useLiveBars]);

  const handleRun = (overrideParams?: StrategyParams) => {
    const useParams = overrideParams ?? draftParams;
    const seed = `bt-${timeframe}-${barsCount}`;
    const ext = useLiveBars && liveCandles && liveCandles.length >= 60 ? liveCandles : undefined;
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
      seedSuffix: seed,
      strategyVersion: activeVersion.version,
      externalCandles: ext,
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
      seedSuffix: seed,
      strategyVersion: baselineVersion.version,
      externalCandles: ext,
    });
    setResult(next);
    setBaselineResult(base);
    setSavedNotice(null);
  };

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

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveBacktest(result);
      setSavedNotice('Backtest snapshot saved to workspace.');
    } finally {
      setSaving(false);
    }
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

  return (
    <div className="space-y-6">
      {/* Configuration Toolbar */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 flex-1">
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
              <option value={900}>900 bars</option>
            </select>
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Capital ($)</span>
            <input
              type="number"
              min={5000}
              step={5000}
              value={startingCapital}
              onChange={(e) => setStartingCapital(Math.max(5000, Number(e.target.value)))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-white text-xs font-mono tabular-nums"
            />
          </label>

          <label className="text-xs">
            <span className="text-slate-400 block mb-1">Slippage (bps)</span>
            <input
              type="number"
              min={0}
              max={15}
              step={0.2}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Math.max(0, Number(e.target.value)))}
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
            onClick={() => handleRun()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run backtest</span>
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

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>
          Feed source:{' '}
          <span className={dataSource !== 'simulated' ? 'text-emerald-400' : 'text-slate-400'}>
            {loadingBars ? 'Loading real intraday bars...' : dataSource}
          </span>{' '}
          · Vertical dashed line marks 60% in-sample / 40% out-of-sample split
        </span>
        {savedNotice && <span className="text-emerald-400">{savedNotice}</span>}
      </div>

      {optError && (
        <div className="p-3.5 rounded-lg border border-red-500/35 bg-red-500/10 text-xs text-red-200">
          {optError}
        </div>
      )}

      {optNote && (
        <div className="border border-sky-500/30 rounded-xl bg-[#111827] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="text-xs font-medium text-sky-400">Gemini parameter recommendation</div>
            <p className="text-sm text-slate-200 leading-relaxed">{optNote.rationale}</p>
            <p className="text-xs text-emerald-300">{optNote.expectedImpact}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setDraftParams(optNote.proposedParams);
                handleRun(optNote.proposedParams);
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-white hover:bg-[#1C273B] cursor-pointer whitespace-nowrap"
            >
              Test proposed params
            </button>
            <button
              onClick={() =>
                onPromoteParams(
                  optNote.proposedParams,
                  `AI Backtest Opt (${result.symbol} ${timeframe})`,
                  optNote.rationale,
                  optNote.expectedImpact
                )
              }
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
            >
              Promote live
            </button>
          </div>
        </div>
      )}

      {/* Result KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 border border-slate-800/80 rounded-xl bg-[#111827] divide-y xl:divide-y-0 xl:divide-x divide-slate-800/80">
        <div className="p-4">
          <div className="text-[11px] text-slate-400">Net P&amp;L</div>
          <div className={`font-mono tabular-nums text-base font-semibold mt-1 ${result.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {formatCurrency(result.netPnl, true)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {formatPct(result.returnPct, true)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-slate-400">Win rate · Trades</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
            {result.winRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {result.wins}W / {result.losses}L ({result.totalTrades})
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-slate-400">Profit factor</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
            {result.profitFactor.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Baseline {baselineResult.profitFactor.toFixed(2)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-slate-400">Sharpe / Sortino</div>
          <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
            {result.sharpeRatio.toFixed(2)} / {result.sortinoRatio.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Exp {formatCurrency(result.expectancy, true)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-slate-400">Max drawdown</div>
          <div className="font-mono tabular-nums text-base font-semibold text-amber-400 mt-1">
            -{result.maxDrawdownPct.toFixed(2)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Fees {formatCurrency(result.totalFees)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] text-slate-400">Prop rule check</div>
          <div className={`text-base font-semibold mt-1 ${result.propRulePassed ? 'text-emerald-400' : 'text-red-400'}`}>
            {result.propRulePassed ? 'Passed' : 'Breached'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={result.propViolationReason || 'Within daily and trailing limits'}>
            {result.propViolationReason || 'Within limits'}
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
                {result.symbol} · {timeframe} · {result.barsTested} bars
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
            ) : liveCandles && liveCandles.length > 0 ? (
              <CandlestickChart
                candles={liveCandles}
                spec={selectedSpec}
                params={draftParams}
                trades={result.trades}
                openPositions={[]}
                height={270}
              />
            ) : (
              <div className="h-[260px] flex items-center justify-center text-xs text-slate-400">
                Enable <span className="text-slate-200 mx-1">Live bars</span> to inspect OHLC fill markers from exchange candles.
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
              onClick={() => setDraftParams(activeVersion.params)}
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
                    onChange={(e) =>
                      setDraftParams((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                    }
                    className="w-full accent-[#0EA5E9]"
                  />
                </div>
              );
            })}
          </div>
        </div>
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
    </div>
  );
}
