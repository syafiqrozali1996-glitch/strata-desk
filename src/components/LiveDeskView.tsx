import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Play, Pause, Square, X } from 'lucide-react';
import type {
  AssetClass,
  Candle,
  FeedSource,
  InstrumentSpec,
  OpenPosition,
  OrderBookLevel,
  RiskConfig,
  SignalReview,
  StrategyParams,
  StrategyVersion,
  Timeframe,
  TradeRecord,
} from '../types/trading';
import { ASSET_CLASS_LABELS } from '../lib/constants';
import { formatCurrency, formatPct, formatPrice } from '../lib/formatters';
import { CandlestickChart } from './CandlestickChart';

interface LiveDeskViewProps {
  instruments: InstrumentSpec[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  onChangeTimeframe: (tf: Timeframe) => void;
  candles: Candle[];
  feedSource: FeedSource;
  wsConnected: boolean;
  candlesLoading: boolean;
  orderBook: { asks: OrderBookLevel[]; bids: OrderBookLevel[]; spreadBps: number };
  signal: { direction: 'long' | 'short' | 'neutral'; volumeImbalance: number; reason: string };
  params: StrategyParams;
  activeVersion: StrategyVersion;
  riskConfig: RiskConfig;
  openPositions: OpenPosition[];
  trades: TradeRecord[];
  agentRunning: boolean;
  onToggleAgent: () => void;
  totalEquity: number;
  dailyPnl: number;
  trailingDrawdownPct: number;
  winRate: number;
  profitFactor: number;
  consecutiveLosses: number;
  onPlaceOrder: (side: 'long' | 'short') => void;
  onClosePosition: (id: string, reason: 'Manual Flatten') => void;
  onFlattenAll: () => void;
  onRequestSignalReview: () => Promise<void>;
  signalReview: SignalReview | null;
  signalReviewLoading: boolean;
  signalReviewError: string | null;
}

const FEED_LABELS: Record<FeedSource, string> = {
  'live-ws': 'Coinbase WebSocket live',
  'live-coinbase': 'Coinbase exchange bars',
  'live-binance': 'Binance klines live',
  'live-yahoo': 'Yahoo intraday bars',
  simulated: 'Simulated session bars',
};

export function LiveDeskView(props: LiveDeskViewProps) {
  const {
    instruments,
    selectedSymbol,
    onSelectSymbol,
    timeframe,
    onChangeTimeframe,
    candles,
    feedSource,
    wsConnected,
    candlesLoading,
    orderBook,
    signal,
    params,
    activeVersion,
    riskConfig,
    openPositions,
    trades,
    agentRunning,
    onToggleAgent,
    totalEquity,
    dailyPnl,
    trailingDrawdownPct,
    winRate,
    profitFactor,
    consecutiveLosses,
    onPlaceOrder,
    onClosePosition,
    onFlattenAll,
    onRequestSignalReview,
    signalReview,
    signalReviewLoading,
    signalReviewError,
  } = props;

  const [classFilter, setClassFilter] = useState<'all' | AssetClass>('all');
  const spec = instruments.find((i) => i.symbol === selectedSymbol) ?? instruments[0];
  const latestBar = candles[candles.length - 1];
  const prevBar = candles[candles.length - 2];
  const sessionChangePct =
    latestBar && candles[0] ? ((latestBar.close - candles[0].open) / candles[0].open) * 100 : 0;

  const filteredInstruments = useMemo(() => {
    if (classFilter === 'all') return instruments;
    return instruments.filter((i) => i.assetClass === classFilter);
  }, [instruments, classFilter]);

  const dailyLossLimitDollars = (totalEquity * riskConfig.maxDailyLossPct) / 100;
  const dailyLossUsedPct =
    dailyPnl < 0 ? Math.min(100, (Math.abs(dailyPnl) / Math.max(1, dailyLossLimitDollars)) * 100) : 0;

  const maxDepth = Math.max(
    orderBook.asks[0]?.total ?? 1,
    orderBook.bids[orderBook.bids.length - 1]?.total ?? 1
  );

  const effectiveSource: FeedSource = wsConnected && spec.assetClass === 'crypto' ? 'live-ws' : feedSource;
  const isLiveFeed = effectiveSource !== 'simulated';

  return (
    <div className="space-y-6">
      {/* Compact Workspace Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-800/80 rounded-xl bg-[#111827] divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-400">Combined desk equity</div>
          <div className="font-mono tabular-nums text-xl font-semibold text-white mt-1.5">
            {formatCurrency(totalEquity)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Strategy v{activeVersion.version} · {activeVersion.regime}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-400">Session net P&amp;L</div>
          <div
            className={`font-mono tabular-nums text-xl font-semibold mt-1.5 ${
              dailyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {formatCurrency(dailyPnl, true)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Daily limit {formatCurrency(-dailyLossLimitDollars)} · {dailyLossUsedPct.toFixed(0)}% used
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-400">Win rate · Profit factor</div>
          <div className="font-mono tabular-nums text-xl font-semibold text-white mt-1.5">
            {winRate.toFixed(1)}% <span className="text-slate-500 font-normal">/</span> {profitFactor.toFixed(2)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Loss streak {consecutiveLosses} / {riskConfig.maxConsecutiveLosses} circuit cap
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-slate-400">Trailing drawdown</div>
          <div
            className={`font-mono tabular-nums text-xl font-semibold mt-1.5 ${
              trailingDrawdownPct >= riskConfig.maxTrailingDrawdownPct * 0.75
                ? 'text-amber-400'
                : 'text-white'
            }`}
          >
            {formatPct(-trailingDrawdownPct)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Hard cap {formatPct(-riskConfig.maxTrailingDrawdownPct)} · {openPositions.length}/{riskConfig.maxOpenPositions} open
          </div>
        </div>
      </div>

      {/* Market Selector Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800/80 overflow-x-auto">
          {(['all', 'stocks', 'crypto', 'futures', 'prop'] as const).map((cls) => (
            <button
              key={cls}
              onClick={() => setClassFilter(cls)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                classFilter === cls
                  ? 'bg-[#1C273B] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {ASSET_CLASS_LABELS[cls]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          {filteredInstruments.map((inst) => {
            const active = inst.symbol === spec.symbol;
            return (
              <button
                key={inst.symbol}
                onClick={() => onSelectSymbol(inst.symbol)}
                className={`px-3 py-1.5 text-xs rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0EA5E9]/70 bg-[#0EA5E9]/10 text-white font-medium'
                    : 'border-slate-800/80 bg-[#111827] text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {inst.symbol}
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Split: OHLC Candlestick Canvas + Execution & Depth Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8 border border-slate-800/80 rounded-xl bg-[#111827] flex flex-col">
          <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-baseline gap-3">
                <h2 className="font-display text-lg font-semibold text-white whitespace-nowrap">
                  {spec.symbol}
                </h2>
                <span className="font-mono tabular-nums text-lg font-semibold text-white">
                  {latestBar ? formatPrice(latestBar.close, spec.priceDecimals) : '—'}
                </span>
                <span
                  className={`font-mono tabular-nums text-xs font-medium flex items-center ${
                    sessionChangePct >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {sessionChangePct >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {formatPct(sessionChangePct, true)}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                <span>{spec.name}</span>
                <span aria-hidden="true">·</span>
                <span>{ASSET_CLASS_LABELS[spec.assetClass]}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Spread {orderBook.spreadBps.toFixed(1)} bps</span>
                <span aria-hidden="true">·</span>
                <span className={isLiveFeed ? 'text-emerald-400' : 'text-slate-400'}>
                  {candlesLoading ? 'Loading bars...' : FEED_LABELS[effectiveSource]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                {(['1m', '5m', '15m'] as Timeframe[]).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => onChangeTimeframe(tf)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                      timeframe === tf
                        ? 'bg-[#1C273B] text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              <button
                onClick={onToggleAgent}
                disabled={riskConfig.killSwitchActive}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                  agentRunning && !riskConfig.killSwitchActive
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/20'
                    : 'bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8]'
                }`}
              >
                {agentRunning && !riskConfig.killSwitchActive ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause Agent</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Run Agent</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* OHLC Candlestick Chart Body */}
          <div className="p-4 flex-1 min-h-[370px]">
            <CandlestickChart
              candles={candles}
              spec={spec}
              params={params}
              trades={trades}
              openPositions={openPositions}
              height={340}
            />
          </div>

          {/* Indicator Strip */}
          <div className="px-5 py-3 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
            <div>
              <div className="text-slate-500">EMA {params.emaFast}</div>
              <div className="font-mono tabular-nums text-emerald-400 mt-0.5">
                {latestBar ? formatPrice(latestBar.emaFast, spec.priceDecimals) : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">EMA {params.emaSlow}</div>
              <div className="font-mono tabular-nums text-amber-400 mt-0.5">
                {latestBar ? formatPrice(latestBar.emaSlow, spec.priceDecimals) : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">RSI ({params.rsiPeriod})</div>
              <div className="font-mono tabular-nums text-white mt-0.5">
                {latestBar ? latestBar.rsi.toFixed(1) : '—'}
                {prevBar && latestBar && (
                  <span className="text-slate-500 ml-1">
                    {latestBar.rsi >= prevBar.rsi ? '↑' : '↓'}
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-slate-500">ATR (14)</div>
              <div className="font-mono tabular-nums text-white mt-0.5">
                {latestBar ? formatPrice(latestBar.atr, spec.priceDecimals) : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Flow imbalance</div>
              <div className="font-mono tabular-nums text-white mt-0.5">
                {signal.volumeImbalance.toFixed(2)}× / {params.volumeImbalanceMin.toFixed(2)}×
              </div>
            </div>
          </div>
        </div>

        {/* Right Rail: Order Flow, Signal & Quick Paper Order */}
        <div className="xl:col-span-4 border border-slate-800/80 rounded-xl bg-[#111827] flex flex-col divide-y divide-slate-800/80">
          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-400">Live scalp signal</span>
              <span
                className={`text-xs font-semibold ${
                  signal.direction === 'long'
                    ? 'text-emerald-400'
                    : signal.direction === 'short'
                      ? 'text-red-400'
                      : 'text-slate-300'
                }`}
              >
                {signal.direction === 'long'
                  ? 'Long Bias'
                  : signal.direction === 'short'
                    ? 'Short Bias'
                    : 'Standing Aside'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">{signal.reason}</p>

            <div className="grid grid-cols-2 gap-2.5 mt-4">
              <button
                onClick={() => onPlaceOrder('long')}
                disabled={riskConfig.killSwitchActive}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
              >
                Buy {spec.symbol}
              </button>
              <button
                onClick={() => onPlaceOrder('short')}
                disabled={riskConfig.killSwitchActive}
                className="px-3 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-500 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
              >
                Sell {spec.symbol}
              </button>
            </div>

            <button
              onClick={onRequestSignalReview}
              disabled={signalReviewLoading}
              className="mt-2.5 w-full px-3 py-2 text-xs font-medium rounded-lg border border-slate-700/80 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {signalReviewLoading ? 'Analyzing setup with Gemini...' : 'Ask AI for setup verdict'}
            </button>

            {signalReviewError && (
              <p className="mt-2.5 text-xs text-red-300">{signalReviewError}</p>
            )}

            {signalReview && signalReview.symbol === spec.symbol && (
              <div className="mt-3 pt-3 border-t border-slate-800/80 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-white">{signalReview.stance}</span>
                  <span className="text-slate-500">Gemini setup note</span>
                </div>
                <p className="text-slate-300 leading-relaxed">{signalReview.summary}</p>
                <p className="text-slate-500">{signalReview.invalidationNote}</p>
              </div>
            )}
          </div>

          <div className="p-5 flex-1">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
              <span>Order book depth</span>
              <span className="font-mono tabular-nums">Spread {orderBook.spreadBps.toFixed(1)} bps</span>
            </div>

            <div className="grid grid-cols-3 text-[11px] text-slate-500 pb-1.5">
              <span>Price</span>
              <span className="text-right">Size</span>
              <span className="text-right">Total</span>
            </div>

            <div className="space-y-0.5 font-mono tabular-nums text-[11px]">
              {orderBook.asks.slice(-5).map((lvl, idx) => (
                <div key={`ask-${idx}`} className="relative grid grid-cols-3 py-0.5 px-1 rounded overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 right-0 bg-red-500/12"
                    style={{ width: `${Math.min(100, (lvl.total / maxDepth) * 100)}%` }}
                  />
                  <span className="relative text-red-400">{formatPrice(lvl.price, spec.priceDecimals)}</span>
                  <span className="relative text-right text-slate-300">{lvl.size}</span>
                  <span className="relative text-right text-slate-500">{lvl.total}</span>
                </div>
              ))}
            </div>

            <div className="my-2 py-1 border-y border-slate-800/80 text-center font-mono tabular-nums text-xs font-semibold text-white">
              {latestBar ? formatPrice(latestBar.close, spec.priceDecimals) : '—'}
            </div>

            <div className="space-y-0.5 font-mono tabular-nums text-[11px]">
              {orderBook.bids.slice(0, 5).map((lvl, idx) => (
                <div key={`bid-${idx}`} className="relative grid grid-cols-3 py-0.5 px-1 rounded overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 right-0 bg-emerald-500/12"
                    style={{ width: `${Math.min(100, (lvl.total / maxDepth) * 100)}%` }}
                  />
                  <span className="relative text-emerald-400">{formatPrice(lvl.price, spec.priceDecimals)}</span>
                  <span className="relative text-right text-slate-300">{lvl.size}</span>
                  <span className="relative text-right text-slate-500">{lvl.total}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Open Positions Table */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Open positions ({openPositions.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Monitored against ATR stop/target bands and account drawdown guardrails
            </p>
          </div>
          {openPositions.length > 0 && (
            <button
              onClick={onFlattenAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3" />
              <span>Flatten all</span>
            </button>
          )}
        </div>

        {openPositions.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">
            No active scalping positions right now. Enable <span className="text-slate-200 font-medium">Run Agent</span> or place a manual order above to see live SL/TP levels and fill markers on the candlestick chart.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                  <th className="text-left px-5 py-2.5">Instrument</th>
                  <th className="text-left px-3 py-2.5">Side</th>
                  <th className="text-right px-3 py-2.5">Qty</th>
                  <th className="text-right px-3 py-2.5">Entry</th>
                  <th className="text-right px-3 py-2.5">Mark</th>
                  <th className="text-right px-3 py-2.5">Stop / Target</th>
                  <th className="text-right px-3 py-2.5">Open P&amp;L</th>
                  <th className="text-right px-3 py-2.5">R</th>
                  <th className="text-right px-5 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {openPositions.map((pos) => {
                  const posSpec = instruments.find((i) => i.symbol === pos.symbol);
                  const dec = posSpec?.priceDecimals ?? 2;
                  return (
                    <tr key={pos.id} className="hover:bg-[#161F30]/60 transition-colors">
                      <td className="px-5 py-3 font-sans">
                        <div className="font-medium text-white">{pos.symbol}</div>
                        <div className="text-[11px] text-slate-500">
                          {pos.brokerId} · v{pos.strategyVersion}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 font-sans font-medium ${
                          pos.side === 'long' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {pos.side === 'long' ? 'Long' : 'Short'}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-200">{pos.qty}</td>
                      <td className="px-3 py-3 text-right text-slate-300">
                        {formatPrice(pos.entryPrice, dec)}
                      </td>
                      <td className="px-3 py-3 text-right text-white">
                        {formatPrice(pos.currentPrice, dec)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-400">
                        {formatPrice(pos.stopPrice, dec)} / {formatPrice(pos.targetPrice, dec)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold ${
                          pos.unrealizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {formatCurrency(pos.unrealizedPnl, true)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right ${
                          pos.rMultiple >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {pos.rMultiple >= 0 ? '+' : ''}
                        {pos.rMultiple.toFixed(2)}R
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => onClosePosition(pos.id, 'Manual Flatten')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 font-sans text-[11px] font-medium rounded border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span>Close</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
