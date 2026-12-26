import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Grid2x2,
  Pause,
  Play,
  Plus,
  Rewind,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AssetClass,
  Candle,
  ChartDrawing,
  ChartOverlays,
  CryptoTradePrint,
  CustomIndicatorDef,
  DeskAlertRule,
  DetectedPattern,
  FeedSource,
  GannAnalysis,
  InstrumentSpec,
  MarketRegion,
  OpenPosition,
  OrderBookLevel,
  RiskConfig,
  SignalReview,
  StrategyParams,
  StrategyVersion,
  Timeframe,
  TradeRecord,
} from '../types/trading';
import { ASSET_CLASS_LABELS, REGION_LABELS } from '../lib/constants';
import type { MarketSessionStatus } from '../lib/marketSessionEngine';
import { evaluateFormulaSeries } from '../lib/formulaEngine';
import { formatCurrency, formatPct, formatPrice } from '../lib/formatters';
import { CandlestickChart } from './CandlestickChart';
import { AlertsDrawer } from './AlertsDrawer';
import { ConsensusVoteTable } from './ConsensusVoteTable';
import { BarReplayBar, createInitialReplayState, type ReplaySandboxState } from './BarReplayBar';
import { MultiChartGrid } from './MultiChartGrid';
import { FootprintPanel } from './FootprintPanel';
import { IndicatorsModal } from './IndicatorsModal';
import { PatternsPopover } from './PatternsPopover';
import { ObjectTreeDrawer } from './ObjectTreeDrawer';
import {
  INDICATOR_CATALOG,
  INDICATOR_META_MAP,
  computeIndicatorSeries,
  getDefaultParams,
  type ActiveIndicatorInstance,
} from '../lib/indicatorRegistry';
import { PATTERN_CATALOG, scanAll88Patterns, type ExtendedPatternHit } from '../lib/patternCatalog';
import { STRATEGY_LIBRARY } from '../lib/strategyLibrary';
import type { ScannerRow } from '../lib/quantAnalytics';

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
  scannerRows: ScannerRow[];
  overlays: ChartOverlays;
  onToggleOverlay: (key: keyof ChartOverlays) => void;
  onAddCustomTicker: (symbol: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveCustomTicker: (symbol: string) => void;
  alerts: DeskAlertRule[];
  onAddAlert: (alert: Omit<DeskAlertRule, 'id' | 'createdAtIso'>) => void;
  onToggleAlert: (id: string) => void;
  onResetAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
  onUpdatePositionLevels: (
    positionId: string,
    patch: { stopPrice?: number; targetPrice?: number }
  ) => void;
  gann?: GannAnalysis | null;
  patterns?: DetectedPattern[];
  customIndicators?: CustomIndicatorDef[];
  candlesBySymbol?: Record<string, Candle[]>;
  recentTrades?: CryptoTradePrint[];
  drawings?: ChartDrawing[];
  onChangeDrawings?: (next: ChartDrawing[]) => void;
  sessionStatus?: MarketSessionStatus;
  simPracticeMode?: boolean;
  onToggleSimPractice?: () => void;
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
    scannerRows,
    overlays,
    onToggleOverlay,
    onAddCustomTicker,
    onRemoveCustomTicker,
    alerts,
    onAddAlert,
    onToggleAlert,
    onResetAlert,
    onDeleteAlert,
    onUpdatePositionLevels,
    gann = null,
    patterns = [],
    customIndicators = [],
    candlesBySymbol = {},
    recentTrades = [],
    drawings = [],
    onChangeDrawings,
    sessionStatus,
    simPracticeMode = false,
    onToggleSimPractice,
  } = props;

  const scannerCustomIndicators = useMemo(
    () => customIndicators.filter((ci) => ci.showInScanner).slice(0, 2),
    [customIndicators]
  );

  const [classFilter, setClassFilter] = useState<'all' | AssetClass>('all');
  const [regionFilter, setRegionFilter] = useState<'all' | MarketRegion>('all');
  const [scannerFilter, setScannerFilter] = useState<'all' | 'confirmed'>('all');
  const [tickerQuery, setTickerQuery] = useState('');
  const [tickerAdding, setTickerAdding] = useState(false);
  const [tickerError, setTickerError] = useState<string | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [depthTab, setDepthTab] = useState<'book' | 'tape'>('book');
  const [chartLayout, setChartLayout] = useState<'1x1' | '1x2' | '2x2'>('1x1');
  const [paneSymbols, setPaneSymbols] = useState<string[]>(['NQ1!', 'BTC-USD', 'NVDA', 'SPY']);
  const [showFootprint, setShowFootprint] = useState(false);
  const [indicatorsModalOpen, setIndicatorsModalOpen] = useState(false);
  const [patternsModalOpen, setPatternsModalOpen] = useState(false);
  const [objectTreeOpen, setObjectTreeOpen] = useState(false);
  const [activeIndicators, setActiveIndicators] = useState<ActiveIndicatorInstance[]>([]);
  const [favoriteIndicators, setFavoriteIndicators] = useState<string[]>(['rsi', 'macd', 'supertrend', 'vrvp_poc', 'ema']);
  const [activeStrategyId, setActiveStrategyId] = useState<string>('none');
  const [patternExplainNote, setPatternExplainNote] = useState<string | null>(null);
  const [replay, setReplay] = useState<ReplaySandboxState>(() => createInitialReplayState(220));
  const [scorecardLoading, setScorecardLoading] = useState(false);
  const [scorecardBanner, setScorecardBanner] = useState<{
    summary: string;
    top: Array<{ symbol: string; score: number; verdict: string }>;
  } | null>(null);
  const spec = instruments.find((i) => i.symbol === selectedSymbol) ?? instruments[0];

  const displayedCandles = useMemo(
    () => (replay.active ? candles.slice(0, Math.max(20, Math.min(candles.length, replay.cursorIdx + 1))) : candles),
    [replay.active, replay.cursorIdx, candles]
  );

  const extendedPatternHits = useMemo(
    () => (candles.length >= 20 ? scanAll88Patterns(candles) : []),
    [candles]
  );

  const computedActiveIndicators = useMemo(
    () =>
      activeIndicators
        .filter((i) => i.visible)
        .map((inst) => ({
          inst,
          result: computeIndicatorSeries(inst.id, displayedCandles, inst.params),
        }))
        .filter((x): x is { inst: ActiveIndicatorInstance; result: NonNullable<ReturnType<typeof computeIndicatorSeries>> } => x.result !== null),
    [activeIndicators, displayedCandles]
  );

  const activeStrategySignals = useMemo(() => {
    if (activeStrategyId === 'none' || displayedCandles.length < 30) return null;
    const strat = STRATEGY_LIBRARY.find((s) => s.id === activeStrategyId);
    if (!strat) return null;
    let longs = 0;
    let shorts = 0;
    let lastSide: 'long' | 'short' | 'flat' = 'flat';
    for (let i = 1; i < displayedCandles.length; i++) {
      const s = strat.signalFn(displayedCandles, i);
      if (s === 'long') { longs++; lastSide = 'long'; }
      else if (s === 'short') { shorts++; lastSide = 'short'; }
    }
    return { strat, longs, shorts, lastSide };
  }, [activeStrategyId, displayedCandles]);

  // Auto-advance isolated Bar Replay cursor while playing
  useEffect(() => {
    if (!replay.active || !replay.playing) return;
    const id = window.setInterval(() => {
      setReplay((prev) => {
        if (!prev.active || !prev.playing) return prev;
        if (prev.cursorIdx >= candles.length - 1) {
          return { ...prev, playing: false };
        }
        return { ...prev, cursorIdx: prev.cursorIdx + 1 };
      });
    }, replay.speedMs);
    return () => window.clearInterval(id);
  }, [replay.active, replay.playing, replay.speedMs, candles.length]);

  const handleRunWatchlistScorecard = async () => {
    if (scannerRows.length === 0) return;
    setScorecardLoading(true);
    try {
      const resp = await fetch('/api/ai/watchlist-scorecard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timeframe,
          rows: scannerRows.map((r) => ({
            symbol: r.symbol,
            price: r.price,
            direction: r.direction,
            mtfAlignment: r.mtfAlignment,
            mtfConfirmed: r.mtfConfirmed,
            volumeImbalance: r.volumeImbalance,
            spreadBps: r.spreadBps,
            rsi: r.tf5m.rsi,
          })),
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          summary: string;
          rankings: Array<{ symbol: string; score: number; verdict: string }>;
        };
        setScorecardBanner({ summary: json.summary, top: json.rankings.slice(0, 4) });
      }
    } finally {
      setScorecardLoading(false);
    }
  };
  const activeScannerRow = useMemo(
    () => scannerRows.find((r) => r.symbol === spec.symbol),
    [scannerRows, spec.symbol]
  );
  const visibleScannerRows = useMemo(
    () => (scannerFilter === 'confirmed' ? scannerRows.filter((r) => r.mtfConfirmed) : scannerRows),
    [scannerRows, scannerFilter]
  );
  const latestBar = candles[candles.length - 1];
  const prevBar = candles[candles.length - 2];
  const sessionChangePct =
    latestBar && candles[0] ? ((latestBar.close - candles[0].open) / candles[0].open) * 100 : 0;

  const filteredInstruments = useMemo(() => {
    return instruments.filter((i) => {
      if (classFilter !== 'all' && i.assetClass !== classFilter) return false;
      if (regionFilter !== 'all' && i.region !== regionFilter) return false;
      return true;
    });
  }, [instruments, classFilter, regionFilter]);

  const dailyLossLimitDollars = (totalEquity * riskConfig.maxDailyLossPct) / 100;
  const dailyLossUsedPct =
    dailyPnl < 0 ? Math.min(100, (Math.abs(dailyPnl) / Math.max(1, dailyLossLimitDollars)) * 100) : 0;

  const maxDepth = Math.max(
    orderBook.asks[0]?.total ?? 1,
    orderBook.bids[orderBook.bids.length - 1]?.total ?? 1
  );

  const effectiveSource: FeedSource = wsConnected && spec.assetClass === 'crypto' ? 'live-ws' : feedSource;
  const isLiveFeed = effectiveSource !== 'simulated';

  const activeAlertCount = useMemo(
    () => alerts.filter((a) => a.enabled && !a.triggeredAtIso).length,
    [alerts]
  );

  // Live pre-trade position sizing & $ risk/reward preview matching handlePlaceOrder math
  const preTradePreview = useMemo(() => {
    if (!latestBar) return null;
    const stopDist = Math.max(spec.tickSize * 6, latestBar.atr * params.atrStopMult);
    const targetDist = Math.max(spec.tickSize * 10, latestBar.atr * params.atrTargetMult);
    const riskBudget = Math.max(0.25, totalEquity * (riskConfig.riskPerTradePct / 100) * 0.25);
    const perUnitRisk = Math.max(spec.tickSize * spec.multiplier, stopDist * spec.multiplier);
    const rawQty = riskBudget / perUnitRisk;
    const qty =
      spec.assetClass === 'crypto'
        ? Math.max(0.0001, Number(Math.min(1.5, rawQty).toFixed(4)))
        : spec.assetClass === 'stocks' && rawQty < 1
          ? Math.max(0.01, Number(rawQty.toFixed(2)))
          : Math.max(
              1,
              Math.min(
                spec.assetClass === 'futures' || spec.assetClass === 'prop' ? 3 : 80,
                Math.round(rawQty)
              )
            );
    const riskDollars = qty * stopDist * spec.multiplier;
    const rewardDollars = qty * targetDist * spec.multiplier;
    const rr = stopDist > 0 ? targetDist / stopDist : 0;
    return { qty, riskDollars, rewardDollars, rr, stopDist, targetDist };
  }, [latestBar, spec, params.atrStopMult, params.atrTargetMult, totalEquity, riskConfig.riskPerTradePct]);

  const handleAddTickerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tickerQuery.trim().toUpperCase();
    if (!cleaned) return;
    setTickerAdding(true);
    setTickerError(null);
    const res = await onAddCustomTicker(cleaned);
    setTickerAdding(false);
    if (res.ok) {
      setTickerQuery('');
      setClassFilter('all');
    } else {
      setTickerError(res.error || 'Symbol not found.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Workspace Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-800/80 border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="p-3.5 sm:p-5 bg-[#111827] min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-400 truncate">Combined desk equity</div>
          <div className="font-mono tabular-nums text-base sm:text-xl font-semibold text-white mt-1 sm:mt-1.5 truncate">
            {formatCurrency(totalEquity)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            v{activeVersion.version} · {activeVersion.regime}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 bg-[#111827] min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-400 truncate">Session net P&amp;L</div>
          <div
            className={`font-mono tabular-nums text-base sm:text-xl font-semibold mt-1 sm:mt-1.5 truncate ${
              dailyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {formatCurrency(dailyPnl, true)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            Limit {formatCurrency(-dailyLossLimitDollars)} · {dailyLossUsedPct.toFixed(0)}%
          </div>
        </div>

        <div className="p-3.5 sm:p-5 bg-[#111827] min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-400 truncate">Win rate · PF</div>
          <div className="font-mono tabular-nums text-base sm:text-xl font-semibold text-white mt-1 sm:mt-1.5 truncate">
            {winRate.toFixed(1)}% <span className="text-slate-500 font-normal">/</span> {profitFactor.toFixed(2)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            Streak {consecutiveLosses} / {riskConfig.maxConsecutiveLosses} cap
          </div>
        </div>

        <div className="p-3.5 sm:p-5 bg-[#111827] min-w-0">
          <div className="text-[11px] sm:text-xs text-slate-400 truncate">Trailing drawdown</div>
          <div
            className={`font-mono tabular-nums text-base sm:text-xl font-semibold mt-1 sm:mt-1.5 truncate ${
              trailingDrawdownPct >= riskConfig.maxTrailingDrawdownPct * 0.75
                ? 'text-amber-400'
                : 'text-white'
            }`}
          >
            {formatPct(-trailingDrawdownPct)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            Cap {formatPct(-riskConfig.maxTrailingDrawdownPct)} · {openPositions.length}/{riskConfig.maxOpenPositions}
          </div>
        </div>
      </div>

      {/* Market Selector Strip */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800/80 overflow-x-auto no-scrollbar w-full sm:w-auto">
            {(['all', 'stocks', 'crypto', 'futures', 'prop'] as const).map((cls) => (
              <button
                key={cls}
                onClick={() => {
                  setClassFilter(cls);
                  if (cls !== 'all' && spec.assetClass !== cls) {
                    const firstInClass = instruments.find((i) => i.assetClass === cls);
                    if (firstInClass) onSelectSymbol(firstInClass.symbol);
                  }
                }}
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
          <form onSubmit={handleAddTickerSubmit} className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tickerQuery}
                onChange={(e) => {
                  setTickerQuery(e.target.value);
                  if (tickerError) setTickerError(null);
                }}
                placeholder="Add ticker (e.g. AAPL)"
                aria-label="Add custom ticker symbol"
                className="w-full sm:w-60 pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#111827] border border-slate-800/90 text-white placeholder:text-slate-500 font-mono uppercase focus:outline-none focus:border-[#0EA5E9]"
              />
            </div>
            <button
              type="submit"
              disabled={tickerAdding || !tickerQuery.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-700/90 bg-[#161F30] text-slate-200 hover:border-[#0EA5E9]/60 hover:text-white disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tickerAdding ? 'Adding...' : 'Add'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAlertsOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                alertsOpen
                  ? 'border-[#0EA5E9]/70 bg-[#0EA5E9]/15 text-[#38BDF8]'
                  : 'border-slate-800/90 bg-[#111827] text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Alerts</span>
              {activeAlertCount > 0 && <span>({activeAlertCount})</span>}
            </button>
          </form>
        </div>

        {tickerError && (
          <div className="text-[11px] text-red-300">{tickerError}</div>
        )}

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {(
            ['all', 'us_cme', 'crypto', 'malaysia', 'korea', 'china', 'jp_hk_sg', 'apac_other'] as const
          ).map((reg) => (
            <button
              key={reg}
              type="button"
              onClick={() => {
                setRegionFilter(reg);
                if (reg !== 'all') {
                  const first = instruments.find(
                    (i) => i.region === reg && (classFilter === 'all' || i.assetClass === classFilter)
                  );
                  if (first) onSelectSymbol(first.symbol);
                }
              }}
              className={`px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                regionFilter === reg
                  ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                  : 'border-slate-800/80 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
              }`}
            >
              {REGION_LABELS[reg]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap sm:overflow-visible">
          {filteredInstruments.map((inst) => {
            const active = inst.symbol === spec.symbol;
            return (
              <div
                key={inst.symbol}
                className={`inline-flex items-center rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-[#0EA5E9]/70 bg-[#0EA5E9]/10 text-white font-medium'
                    : 'border-slate-800/80 bg-[#111827] text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSymbol(inst.symbol)}
                  className="px-2.5 py-1 text-xs cursor-pointer whitespace-nowrap"
                  title={`${inst.name}${inst.exchange ? ` · ${inst.exchange}` : ''}`}
                >
                  {inst.symbol}
                </button>
                {inst.isCustom && (
                  <button
                    type="button"
                    onClick={() => onRemoveCustomTicker(inst.symbol)}
                    aria-label={`Remove ${inst.symbol} from watchlist`}
                    title={`Remove ${inst.symbol}`}
                    className="pr-2 pl-0.5 py-1 text-slate-500 hover:text-red-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <AlertsDrawer
        open={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        instruments={instruments}
        selectedSymbol={spec.symbol}
        latestPrice={latestBar?.close ?? null}
        alerts={alerts}
        onAddAlert={onAddAlert}
        onToggleAlert={onToggleAlert}
        onResetAlert={onResetAlert}
        onDeleteAlert={onDeleteAlert}
      />

      {/* Primary Split: OHLC Candlestick Canvas + Execution & Depth Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8 min-w-0 border border-slate-800/80 rounded-xl bg-[#111827] flex flex-col">
          <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 sm:gap-4">
            <div className="min-w-0 w-full sm:w-auto">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <select
                  aria-label="Select chart instrument"
                  value={spec.symbol}
                  onChange={(e) => {
                    const nextSym = e.target.value;
                    onSelectSymbol(nextSym);
                    const nextInst = instruments.find((i) => i.symbol === nextSym);
                    if (nextInst && classFilter !== 'all' && nextInst.assetClass !== classFilter) {
                      setClassFilter('all');
                    }
                  }}
                  className="font-display text-sm sm:text-base font-semibold text-white bg-[#0B0F17] border border-slate-700/90 hover:border-[#0EA5E9]/60 rounded-lg px-2.5 py-1 focus:outline-none focus:border-[#0EA5E9] cursor-pointer w-full sm:w-auto max-w-full min-w-0 truncate"
                >
                  {instruments.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol} — {inst.name}
                    </option>
                  ))}
                </select>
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
                {spec.exchange && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-300">{spec.exchange}</span>
                  </>
                )}
                {spec.currency && spec.currency !== 'USD' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-400">{spec.currency}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Spread {orderBook.spreadBps.toFixed(1)} bps</span>
                <span aria-hidden="true">·</span>
                <span className={isLiveFeed ? 'text-emerald-400' : 'text-slate-400'}>
                  {candlesLoading
                    ? 'Loading bars...'
                    : spec.feedHint === 'tv-webhook'
                      ? 'Proxy / TV Webhook'
                      : FEED_LABELS[effectiveSource]}
                </span>
                {sessionStatus && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-mono ${
                        sessionStatus.isOpen ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {sessionStatus.statusLabel} · {sessionStatus.localTimeLabel}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800 overflow-x-auto no-scrollbar">
                {(['1m', '5m', '15m', '1h', '4h', '1d'] as Timeframe[]).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => onChangeTimeframe(tf)}
                    className={`px-2 py-1 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                      timeframe === tf
                        ? 'bg-[#1C273B] text-white font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                {(['1x1', '1x2', '2x2'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setChartLayout(mode)}
                    title={`Switch to ${mode} chart layout`}
                    className={`inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-mono rounded-md transition-colors cursor-pointer ${
                      chartLayout === mode ? 'bg-[#1C273B] text-[#38BDF8]' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode === '2x2' && <Grid2x2 className="w-3 h-3" />}
                    <span>{mode}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setReplay((prev) =>
                    prev.active
                      ? { ...prev, active: false, playing: false }
                      : {
                          ...createInitialReplayState(candles.length),
                          active: true,
                        }
                  )
                }
                title="Toggle isolated Bar Replay practice sandbox"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  replay.active
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-[#0B0F17] text-slate-300 hover:text-white'
                }`}
              >
                <Rewind className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Replay</span>
              </button>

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

          {/* Holiday / Closed Session Banner with opt-in Sim Practice toggle */}
          {sessionStatus && !sessionStatus.isOpen && (
            <div className="px-3.5 sm:px-5 py-2 border-b border-amber-500/25 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-amber-200 flex items-center gap-2 flex-wrap">
                <span className="font-mono font-semibold text-amber-300">{sessionStatus.statusLabel}</span>
                <span className="text-amber-200/80">
                  {sessionStatus.reason} — chart is frozen at last official close.
                </span>
                <span className="font-mono text-[11px] text-amber-300/80">
                  {sessionStatus.exchange} {sessionStatus.localTimeLabel} ({sessionStatus.timezoneLabel})
                </span>
              </div>
              {onToggleSimPractice && (
                <button
                  type="button"
                  onClick={onToggleSimPractice}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap cursor-pointer transition-colors ${
                    simPracticeMode
                      ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                      : 'border-amber-500/40 bg-[#0B0F17] text-amber-300 hover:bg-amber-500/15'
                  }`}
                >
                  {simPracticeMode ? 'Sim Practice: ON' : 'Enable Sim Practice'}
                </button>
              )}
            </div>
          )}

          {/* Overlay Toggle Toolbar */}
          <div className="px-3 sm:px-5 py-2 border-b border-slate-800/70 flex items-center justify-between gap-2 bg-[#0E1522]/60 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible">
            <div className="flex items-center gap-1.5 flex-nowrap sm:flex-wrap">
              <span className="text-[11px] text-slate-500 mr-1 shrink-0">Overlays</span>
              {(
                [
                  { key: 'vwap', label: 'VWAP' },
                  { key: 'volume', label: 'Vol' },
                  { key: 'sessionHL', label: 'H/L' },
                  { key: 'bollinger', label: 'BB' },
                  { key: 'supportResistance', label: 'S/R' },
                  { key: 'anchoredVwap', label: 'AVWAP' },
                  { key: 'keltner', label: 'KC' },
                  { key: 'linReg', label: 'LR' },
                  { key: 'hma', label: 'HMA' },
                  { key: 'supertrend', label: 'ST' },
                  { key: 'macd', label: 'MACD' },
                  { key: 'cvd', label: 'CVD' },
                  { key: 'adx', label: 'ADX' },
                  { key: 'gannFan', label: 'Gann' },
                  { key: 'patterns', label: 'Pat' },
                  { key: 'smc', label: 'SMC' },
                ] as const
              ).map(({ key, label }) => {
                const enabled = Boolean(overlays[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onToggleOverlay(key)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer shrink-0 ${
                      enabled
                        ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                        : 'border-slate-800 bg-[#0B0F17] text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setShowFootprint((v) => !v)}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer shrink-0 ${
                  showFootprint
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-slate-800 bg-[#0B0F17] text-slate-500 hover:text-slate-300'
                }`}
              >
                FP
              </button>
              <span className="h-3.5 w-px bg-slate-800 mx-0.5 shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setIndicatorsModalOpen(true)}
                className="px-2 py-0.5 text-[11px] font-mono rounded border border-[#0EA5E9]/40 bg-[#0EA5E9]/10 text-[#38BDF8] hover:bg-[#0EA5E9]/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                fx Indicators ({INDICATOR_CATALOG.length}{activeIndicators.length > 0 ? ` · ${activeIndicators.length}` : ''})
              </button>
              <button
                type="button"
                onClick={() => setPatternsModalOpen(true)}
                className="px-2 py-0.5 text-[11px] font-mono rounded border border-purple-500/40 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Patterns ({extendedPatternHits.length}/{PATTERN_CATALOG.length})
              </button>
              <button
                type="button"
                onClick={() => setObjectTreeOpen((v) => !v)}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  objectTreeOpen
                    ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                    : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
                }`}
              >
                Objects ({drawings.length})
              </button>
              <select
                aria-label="Preview quant strategy signals on chart"
                value={activeStrategyId}
                onChange={(e) => setActiveStrategyId(e.target.value)}
                className="px-2 py-0.5 text-[11px] font-mono rounded border border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700 focus:outline-none focus:border-[#0EA5E9] cursor-pointer max-w-[165px] shrink-0"
              >
                <option value="none">Strategy: None (44)</option>
                {STRATEGY_LIBRARY.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
            {openPositions.some((p) => p.symbol === spec.symbol) && (
              <span className="text-[11px] text-slate-400">
                Drag SL / TP lines on chart to adjust levels
              </span>
            )}
          </div>

          {(computedActiveIndicators.length > 0 || activeStrategySignals || patternExplainNote) && (
            <div className="px-3.5 sm:px-5 py-1.5 border-b border-slate-800/60 bg-[#080C12]/90 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
              {computedActiveIndicators.map(({ inst, result }) => {
                const lastLine = result.lines[0];
                const lastVal = lastLine?.values[lastLine.values.length - 1];
                const histVal = result.histogram?.values[result.histogram.values.length - 1];
                const val = Number.isFinite(lastVal) ? lastVal : histVal;
                return (
                  <span key={inst.instanceId} className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: result.meta.color }} />
                    <span>{result.meta.shortName}</span>
                    <span className="text-white tabular-nums">
                      {val !== undefined && Number.isFinite(val) ? val.toFixed(2) : '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveIndicators((prev) => prev.filter((x) => x.instanceId !== inst.instanceId))}
                      className="text-slate-600 hover:text-red-400 cursor-pointer"
                      aria-label={`Remove ${result.meta.shortName}`}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              {activeStrategySignals && (
                <span className="text-sky-300 inline-flex items-center gap-1.5">
                  <span>{activeStrategySignals.strat.name}:</span>
                  <span className="text-emerald-400">{activeStrategySignals.longs}L</span>
                  <span className="text-red-400">{activeStrategySignals.shorts}S</span>
                  <span className="text-slate-400">last {activeStrategySignals.lastSide.toUpperCase()}</span>
                </span>
              )}
              {patternExplainNote && (
                <span className="text-purple-200 inline-flex items-center gap-2 sm:ml-auto max-w-full">
                  <span className="truncate max-w-[220px] sm:max-w-md">{patternExplainNote}</span>
                  <button
                    type="button"
                    onClick={() => setPatternExplainNote(null)}
                    className="text-slate-500 hover:text-white cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}

          {replay.active && (
            <BarReplayBar
              spec={spec}
              candles={candles}
              state={replay}
              onChange={(patch) => setReplay((prev) => ({ ...prev, ...patch }))}
              onExit={() => setReplay((prev) => ({ ...prev, active: false, playing: false }))}
              onResetSandbox={() =>
                setReplay({ ...createInitialReplayState(candles.length), active: true })
              }
              onBuy={() => {
                const bar = displayedCandles[displayedCandles.length - 1];
                if (!bar || replay.position) return;
                setReplay((prev) => ({
                  ...prev,
                  position: { side: 'long', entryPrice: bar.close, qty: 1, entryBarIdx: prev.cursorIdx },
                }));
              }}
              onSell={() => {
                const bar = displayedCandles[displayedCandles.length - 1];
                if (!bar || replay.position) return;
                setReplay((prev) => ({
                  ...prev,
                  position: { side: 'short', entryPrice: bar.close, qty: 1, entryBarIdx: prev.cursorIdx },
                }));
              }}
              onFlatten={() => {
                const bar = displayedCandles[displayedCandles.length - 1];
                if (!bar || !replay.position) return;
                const pnl =
                  (replay.position.side === 'long'
                    ? bar.close - replay.position.entryPrice
                    : replay.position.entryPrice - bar.close) *
                  replay.position.qty *
                  spec.multiplier;
                setReplay((prev) => ({
                  ...prev,
                  position: null,
                  realizedPnl: prev.realizedPnl + pnl,
                  tradesCount: prev.tradesCount + 1,
                  winsCount: prev.winsCount + (pnl > 0 ? 1 : 0),
                }));
              }}
            />
          )}

          {/* OHLC Candlestick Chart Body (Single or Multi-Chart Split + Object Tree) */}
          <div className="p-2 sm:p-3 flex-1 min-h-[340px] sm:min-h-[470px] space-y-3">
            <div className="flex flex-col lg:flex-row gap-2.5 items-stretch min-w-0">
              <div className="flex-1 min-w-0">
                {chartLayout === '1x1' ? (
                  <CandlestickChart
                    candles={displayedCandles}
                    spec={spec}
                    params={params}
                    trades={replay.active ? [] : trades}
                    openPositions={replay.active ? [] : openPositions}
                    height={430}
                    overlays={overlays}
                    gannAnalysis={gann}
                    patterns={patterns}
                    customIndicators={customIndicators}
                    drawings={drawings}
                    onChangeDrawings={onChangeDrawings}
                    onUpdatePositionLevels={onUpdatePositionLevels}
                  />
                ) : (
              <MultiChartGrid
                layout={chartLayout}
                instruments={instruments}
                paneSymbols={paneSymbols}
                onChangePaneSymbol={(idx, sym) =>
                  setPaneSymbols((prev) => {
                    const next = [...prev];
                    next[idx] = sym;
                    return next;
                  })
                }
                selectedSymbol={selectedSymbol}
                onSelectSymbol={onSelectSymbol}
                timeframe={timeframe}
                params={params}
                overlays={overlays}
                activeCandles={displayedCandles}
                  candlesBySymbol={candlesBySymbol}
                />
                )}
              </div>
              <ObjectTreeDrawer
                open={objectTreeOpen}
                onClose={() => setObjectTreeOpen(false)}
                symbol={spec.symbol}
                drawings={drawings}
                selectedId={null}
                onSelect={() => {}}
                onToggleHidden={(id) =>
                  onChangeDrawings?.(drawings.map((d) => (d.id === id ? { ...d, hidden: !d.hidden } : d)))
                }
                onToggleLock={(id) =>
                  onChangeDrawings?.(drawings.map((d) => (d.id === id ? { ...d, locked: !d.locked } : d)))
                }
                onDelete={(id) => onChangeDrawings?.(drawings.filter((d) => d.id !== id))}
                onClearAll={() => onChangeDrawings?.([])}
              />
            </div>
            {showFootprint && (
              <FootprintPanel spec={spec} candles={displayedCandles} recentTrades={recentTrades} />
            )}
          </div>

          {/* Indicator Strip */}
          <div className="px-3.5 sm:px-5 py-3 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-4 text-xs">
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
        <div className="xl:col-span-4 min-w-0 border border-slate-800/80 rounded-xl bg-[#111827] flex flex-col divide-y divide-slate-800/80">
          <div className="p-4 sm:p-5">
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

            {activeScannerRow && (
              <div className="mt-3 pt-2.5 border-t border-slate-800/70 flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="text-slate-400">
                  5m{' '}
                  <span
                    className={
                      activeScannerRow.tf5m.trend === 'up'
                        ? 'text-emerald-400'
                        : activeScannerRow.tf5m.trend === 'down'
                          ? 'text-red-400'
                          : 'text-slate-500'
                    }
                  >
                    {activeScannerRow.tf5m.trend === 'up'
                      ? '↑'
                      : activeScannerRow.tf5m.trend === 'down'
                        ? '↓'
                        : '→'}{' '}
                    {activeScannerRow.tf5m.rsi.toFixed(0)}
                  </span>
                  {' · '}
                  15m{' '}
                  <span
                    className={
                      activeScannerRow.tf15m.trend === 'up'
                        ? 'text-emerald-400'
                        : activeScannerRow.tf15m.trend === 'down'
                          ? 'text-red-400'
                          : 'text-slate-500'
                    }
                  >
                    {activeScannerRow.tf15m.trend === 'up'
                      ? '↑'
                      : activeScannerRow.tf15m.trend === 'down'
                        ? '↓'
                        : '→'}{' '}
                    {activeScannerRow.tf15m.rsi.toFixed(0)}
                  </span>
                </span>
                <span
                  className={`font-sans font-medium ${
                    activeScannerRow.mtfAlignment === 'bull-aligned'
                      ? 'text-emerald-400'
                      : activeScannerRow.mtfAlignment === 'bear-aligned'
                        ? 'text-red-400'
                        : activeScannerRow.mtfAlignment === 'mixed'
                          ? 'text-amber-400'
                          : 'text-slate-500'
                  }`}
                >
                  {activeScannerRow.mtfAlignment === 'bull-aligned'
                    ? 'MTF Bull'
                    : activeScannerRow.mtfAlignment === 'bear-aligned'
                      ? 'MTF Bear'
                      : activeScannerRow.mtfAlignment === 'mixed'
                        ? 'MTF Mixed'
                        : 'MTF Flat'}
                </span>
              </div>
            )}

            {preTradePreview && (
              <div className="mt-3.5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800/80 grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Qty</div>
                  <div className="text-white font-medium">
                    {preTradePreview.qty} {spec.unitLabel}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Risk</div>
                  <div className="text-red-400 font-medium">
                    -{formatCurrency(preTradePreview.riskDollars)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Target</div>
                  <div className="text-emerald-400 font-medium">
                    +{formatCurrency(preTradePreview.rewardDollars)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-sans text-slate-500">R:R</div>
                  <div className="text-[#38BDF8] font-medium">
                    1:{preTradePreview.rr.toFixed(1)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 mt-3">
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
            <div className="mt-2 text-[11px] text-slate-500 font-mono text-center">
              B Buy · S Sell · F Flatten · Space Agent
            </div>
            {riskConfig.killSwitchActive && (
              <div className="mt-2 text-[11px] text-red-300 text-center">
                Execution locked by kill-switch — reset it in Risk Guard.
              </div>
            )}

            <button
              onClick={onRequestSignalReview}
              disabled={signalReviewLoading}
              className="mt-2.5 w-full px-3 py-2 text-xs font-medium rounded-lg border border-slate-700/80 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {signalReviewLoading ? 'Querying AI panel...' : 'Ask AI for setup verdict'}
            </button>

            {signalReviewError && (
              <p className="mt-2.5 text-xs text-red-300">{signalReviewError}</p>
            )}

            {signalReview && signalReview.symbol === spec.symbol && (
              <div className="mt-3 pt-3 border-t border-slate-800/80 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-semibold ${
                      signalReview.stance === 'Execute Long'
                        ? 'text-emerald-400'
                        : signalReview.stance === 'Execute Short'
                          ? 'text-red-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {signalReview.stance}
                  </span>
                  <span className="text-[11px] text-slate-500 truncate">
                    {signalReview.providerSummary || 'AI setup note'}
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">{signalReview.summary}</p>
                <p className="text-slate-500">{signalReview.invalidationNote}</p>
                <ConsensusVoteTable
                  compact
                  consensusStatus={signalReview.consensusStatus}
                  agreementRatio={signalReview.agreementRatio}
                  dissentSummary={signalReview.dissentSummary}
                  votes={signalReview.votes}
                />
              </div>
            )}
          </div>

          <div className="p-4 sm:p-5 flex-1">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0F17] border border-slate-800">
                <button
                  type="button"
                  onClick={() => setDepthTab('book')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer ${
                    depthTab === 'book' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Order book
                </button>
                <button
                  type="button"
                  onClick={() => setDepthTab('tape')}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer ${
                    depthTab === 'tape' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tape
                </button>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-slate-400">
                {depthTab === 'book'
                  ? `Spread ${orderBook.spreadBps.toFixed(1)} bps`
                  : recentTrades.length > 0
                    ? `Live WS (${recentTrades.length})`
                    : 'Simulated tape'}
              </span>
            </div>

            {depthTab === 'book' ? (
              <>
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
              </>
            ) : (
              <>
                <div className="grid grid-cols-3 text-[11px] text-slate-500 pb-1.5">
                  <span>Price</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Time</span>
                </div>
                <div className="space-y-0.5 font-mono tabular-nums text-[11px] max-h-[225px] overflow-y-auto pr-0.5">
                  {(recentTrades.length > 0
                    ? recentTrades.slice(0, 18)
                    : candles
                        .slice(-14)
                        .reverse()
                        .map((c, idx) => ({
                          id: `sim-tape-${idx}`,
                          symbol: spec.symbol,
                          price: c.close,
                          size: Number(Math.max(0.01, c.volume / 24).toFixed(spec.assetClass === 'crypto' ? 4 : 0)),
                          side: (c.buyRatio >= 0.5 ? 'buy' : 'sell') as 'buy' | 'sell',
                          timeMs: c.time,
                        }))
                  ).map((tr) => {
                    const dt = new Date(tr.timeMs);
                    const timeStr = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')}`;
                    return (
                      <div key={tr.id} className="grid grid-cols-3 py-0.5 px-1 rounded hover:bg-slate-800/35">
                        <span className={tr.side === 'buy' ? 'text-emerald-400' : 'text-red-400'}>
                          {formatPrice(tr.price, spec.priceDecimals)}
                        </span>
                        <span className="text-right text-slate-300">
                          {tr.size >= 100 ? Math.round(tr.size).toLocaleString() : tr.size.toFixed(spec.assetClass === 'crypto' ? 4 : 2)}
                        </span>
                        <span className="text-right text-slate-500">{timeStr}</span>
                      </div>
                    );
                  })}
                </div>
                {recentTrades.length === 0 && (
                  <p className="mt-2 text-[10px] text-slate-500">
                    No free live trade tape for {spec.symbol}; showing bar-derived simulated prints.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* All-Market Live Signal Scanner Strip */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              All-market signal scanner ({visibleScannerRows.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              1m trigger cross-checked against 5m and 15m EMA/RSI trend confirmation
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRunWatchlistScorecard}
              disabled={scorecardLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#0EA5E9]/45 bg-[#0EA5E9]/10 text-[#38BDF8] hover:bg-[#0EA5E9]/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3" />
              <span>{scorecardLoading ? 'Scoring...' : 'AI Scorecard'}</span>
            </button>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              {scannerRows.filter((r) => r.mtfConfirmed).length} confirmed ·{' '}
              {scannerRows.filter((r) => r.direction === 'long').length} long ·{' '}
              {scannerRows.filter((r) => r.direction === 'short').length} short
            </div>
            <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
              <button
                onClick={() => setScannerFilter('all')}
                className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer ${
                  scannerFilter === 'all' ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setScannerFilter('confirmed')}
                className={`px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer ${
                  scannerFilter === 'confirmed'
                    ? 'bg-[#1C273B] text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                MTF Confirmed
              </button>
            </div>
          </div>
        </div>
        {scorecardBanner && (
          <div className="px-5 py-3 border-b border-slate-800/80 bg-[#0D1626] flex flex-wrap items-start justify-between gap-3 text-xs">
            <div className="space-y-1 max-w-3xl">
              <div className="font-semibold text-[#38BDF8]">AI Watchlist Confluence Triage</div>
              <p className="text-slate-300 leading-relaxed">{scorecardBanner.summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px]">
              {scorecardBanner.top.map((item) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(item.symbol)}
                  className="px-2 py-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-[#0EA5E9]/60 cursor-pointer"
                >
                  {item.symbol} <span className="text-emerald-400">{item.score}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setScorecardBanner(null)}
                className="p-1 text-slate-500 hover:text-white cursor-pointer"
                aria-label="Dismiss AI Scorecard"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          {visibleScannerRows.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-400">
              No instruments currently have aligned 5m and 15m confirmation. Switch to <span className="text-slate-200">All</span> to inspect mixed setups.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                  <th className="text-left px-5 py-2">Instrument</th>
                  <th className="text-right px-3 py-2">Last</th>
                  <th className="text-right px-3 py-2">Chg</th>
                  <th className="text-right px-3 py-2">RSI</th>
                  <th className="text-right px-3 py-2">Flow</th>
                  <th className="text-right px-3 py-2">Spread</th>
                  <th className="text-center px-3 py-2">5m</th>
                  <th className="text-center px-3 py-2">15m</th>
                  <th className="text-left px-3 py-2">MTF</th>
                  {scannerCustomIndicators.map((ci) => (
                    <th key={ci.id} className="text-right px-3 py-2 font-mono text-sky-400">
                      {ci.shortCode}
                    </th>
                  ))}
                  <th className="text-right px-5 py-2">Signal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50 font-mono tabular-nums">
                {visibleScannerRows.map((row) => {
                  const isActive = row.symbol === selectedSymbol;
                  const renderTf = (tf: ScannerRow['tf5m']) => (
                    <span
                      title={`${tf.timeframe} EMA spread ${tf.emaSpreadPct >= 0 ? '+' : ''}${tf.emaSpreadPct.toFixed(3)}% · slope ${tf.slopePct >= 0 ? '+' : ''}${tf.slopePct.toFixed(3)}% · source: ${tf.source}`}
                      className={
                        tf.trend === 'up'
                          ? 'text-emerald-400'
                          : tf.trend === 'down'
                            ? 'text-red-400'
                            : 'text-slate-500'
                      }
                    >
                      {tf.trend === 'up' ? '↑' : tf.trend === 'down' ? '↓' : '→'} {tf.rsi.toFixed(0)}
                    </span>
                  );
                  return (
                    <tr
                      key={row.symbol}
                      onClick={() => onSelectSymbol(row.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isActive ? 'bg-[#162032]' : 'hover:bg-[#161F30]/60'
                      }`}
                    >
                      <td className="px-5 py-2.5 font-sans">
                        <span className={`font-medium ${isActive ? 'text-[#38BDF8]' : 'text-white'}`}>
                          {row.symbol}
                        </span>
                        <span className="text-[11px] text-slate-500 ml-2">
                          {ASSET_CLASS_LABELS[row.assetClass]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-200">
                        {formatPrice(row.price, row.priceDecimals)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right ${
                          row.changePct >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {formatPct(row.changePct, true)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{row.rsi.toFixed(1)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {row.volumeImbalance.toFixed(2)}×
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-400">
                        {row.spreadBps.toFixed(1)} bps
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {renderTf(row.tf5m)}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {renderTf(row.tf15m)}
                      </td>
                      <td
                        className={`px-3 py-2.5 font-sans whitespace-nowrap ${
                          row.mtfAlignment === 'bull-aligned'
                            ? 'text-emerald-400 font-medium'
                            : row.mtfAlignment === 'bear-aligned'
                              ? 'text-red-400 font-medium'
                              : row.mtfAlignment === 'mixed'
                                ? 'text-amber-400'
                                : 'text-slate-500'
                        }`}
                      >
                        {row.mtfAlignment === 'bull-aligned'
                          ? 'Bull'
                          : row.mtfAlignment === 'bear-aligned'
                            ? 'Bear'
                            : row.mtfAlignment === 'mixed'
                              ? 'Mixed'
                              : 'Flat'}
                      </td>
                      {scannerCustomIndicators.map((ci) => {
                        const rowCandles = candlesBySymbol[row.symbol];
                        let valStr = '—';
                        if (rowCandles && rowCandles.length >= 10) {
                          const r = evaluateFormulaSeries(ci.expression, rowCandles.slice(-80));
                          if (r.ok && r.values.length) {
                            valStr = r.values[r.values.length - 1].toFixed(2);
                          }
                        }
                        return (
                          <td key={ci.id} className="px-3 py-2.5 text-right text-slate-300">
                            {valStr}
                          </td>
                        );
                      })}
                      <td
                        className={`px-5 py-2.5 text-right font-sans font-medium whitespace-nowrap ${
                          row.direction === 'long'
                            ? 'text-emerald-400'
                            : row.direction === 'short'
                              ? 'text-red-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {row.direction === 'long'
                          ? row.mtfConfirmed
                            ? 'Long ✓'
                            : 'Long bias'
                          : row.direction === 'short'
                            ? row.mtfConfirmed
                              ? 'Short ✓'
                              : 'Short bias'
                            : 'Wait'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Open Positions Table */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-3.5 sm:px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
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
                          {pos.executionVenue && pos.executionVenue !== 'local-sim'
                            ? ` · ${pos.executionVenue}`
                            : ''}
                          {pos.breakevenMoved ? ' · BE' : ''}
                          {pos.trailingActive ? ' · Trail' : ''}
                          {pos.scaledOut ? ' · 50% out' : ''}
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

      <IndicatorsModal
        open={indicatorsModalOpen}
        onClose={() => setIndicatorsModalOpen(false)}
        activeInstances={activeIndicators}
        favorites={favoriteIndicators}
        onToggleFavorite={(id) =>
          setFavoriteIndicators((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
          )
        }
        onAddInstance={(id) => {
          const meta = INDICATOR_META_MAP[id];
          if (!meta) return;
          setActiveIndicators((prev) => [
            ...prev,
            {
              instanceId: `${id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              id,
              params: getDefaultParams(id),
              visible: true,
            },
          ]);
        }}
        onRemoveInstance={(instanceId) =>
          setActiveIndicators((prev) => prev.filter((i) => i.instanceId !== instanceId))
        }
        onToggleVisible={(instanceId) =>
          setActiveIndicators((prev) =>
            prev.map((i) => (i.instanceId === instanceId ? { ...i, visible: !i.visible } : i))
          )
        }
        onUpdateParam={(instanceId, key, value) =>
          setActiveIndicators((prev) =>
            prev.map((i) =>
              i.instanceId === instanceId ? { ...i, params: { ...i.params, [key]: value } } : i
            )
          )
        }
      />

      <PatternsPopover
        open={patternsModalOpen}
        onClose={() => setPatternsModalOpen(false)}
        hits={extendedPatternHits}
        onSelectPattern={(hit: ExtendedPatternHit) => {
          setPatternExplainNote(
            `${hit.name} (${hit.bias.toUpperCase()}, ${hit.confidence}%) — ${hit.description}`
          );
          setPatternsModalOpen(false);
        }}
        onExplainPattern={(hit: ExtendedPatternHit) => {
          setPatternExplainNote(
            `Quant Read · ${hit.name} [${hit.family}] ${hit.confidence}% confidence: ${hit.description} Key level ${formatPrice(hit.priceLevel, spec.priceDecimals)}.`
          );
          setPatternsModalOpen(false);
        }}
      />
    </div>
  );
}
