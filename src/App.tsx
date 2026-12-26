import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BookOpen,
  BrainCircuit,
  Compass,
  FlaskConical,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  Network,
  ShieldAlert,
  Sigma,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import {
  DEFAULT_AI_BRAIN_CONFIG,
  DEFAULT_CHART_OVERLAYS,
  INITIAL_BROKERS,
  INITIAL_RISK_CONFIG,
  INITIAL_STRATEGY_VERSIONS,
  INSTRUMENTS,
  TRADER_AVATAR_PATH,
} from './lib/constants';
import {
  deleteTradeDoc,
  loadUserWorkspace,
  markReflectionApplied,
  saveAiConfigDoc,
  saveBacktestDoc,
  saveBrokerStateDoc,
  saveDeskPrefsDoc,
  saveReflectionDoc,
  saveRiskConfigDoc,
  saveStrategyVersionDoc,
  saveTradeDoc,
  setActiveStrategyVersionBatch,
} from './lib/firestoreStore';
import {
  applyLiveTickToCandles,
  buildOrderBook,
  evaluateScalpSignal,
  generateInitialTradeHistory,
  generateSeededCandles,
  hydrateLiveCandles,
  runWalkForwardGate,
  stepLiveCandle,
} from './lib/marketEngine';
import { useCryptoSocket } from './lib/useCryptoSocket';
import { scanAllInstruments } from './lib/quantAnalytics';
import { computeQuantRegime } from './lib/quantMath';
import { computeGannAnalysis } from './lib/gannEngine';
import { detectAllPatterns } from './lib/patternEngine';
import { computeConfluenceScorecard } from './lib/confluenceEngine';
import { getMarketSessionStatus } from './lib/marketSessionEngine';
import { playAlertChime } from './lib/chartIndicators';
import { formatCurrency, formatPrice } from './lib/formatters';
import type {
  AiBrainConfig,
  AiProviderDescriptor,
  AiProviderId,
  AiProviderTestResult,
  AssetClass,
  BacktestResult,
  BrokerProfile,
  Candle,
  ChartDrawing,
  ChartOverlays,
  ConfluenceAiVerdict,
  CustomIndicatorDef,
  DeskAlertRule,
  DeskPrefs,
  FeedSource,
  InstrumentSpec,
  McpStatusInfo,
  NavSection,
  OpenPosition,
  OrderBookDepthSnapshot,
  ReflectionReport,
  RiskConfig,
  SignalReview,
  StrategyParams,
  StrategyVersion,
  Timeframe,
  TradeRecord,
} from './types/trading';
import { SignInGate } from './components/SignInGate';
import { LiveDeskView } from './components/LiveDeskView';
import { QuantLabView } from './components/QuantLabView';
import { GannStudioView } from './components/GannStudioView';
import { IndicatorBuilderView } from './components/IndicatorBuilderView';
import { SelfImproveView } from './components/SelfImproveView';
import { AiBrainsView } from './components/AiBrainsView';
import { AiBrainSwitcher } from './components/AiBrainSwitcher';
import { BrokersView } from './components/BrokersView';
import { RiskGuardView } from './components/RiskGuardView';
import { BacktesterView } from './components/BacktesterView';
import { JournalView } from './components/JournalView';
import { CommandPalette } from './components/CommandPalette';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'desk', label: 'Live Desk', icon: Activity },
  { id: 'quant', label: 'Quant Lab', icon: Sigma },
  { id: 'gann', label: 'Gann Studio', icon: Compass },
  { id: 'indicators', label: 'Indicator Builder', icon: Wrench },
  { id: 'improve', label: 'Self-Improve', icon: Sparkles },
  { id: 'brains', label: 'AI Brains', icon: BrainCircuit },
  { id: 'brokers', label: 'Brokers', icon: Network },
  { id: 'risk', label: 'Risk Guard', icon: ShieldAlert },
  { id: 'backtester', label: 'Backtester', icon: FlaskConical },
  { id: 'journal', label: 'Journal', icon: BookOpen },
];

type SavedBacktestSummary = {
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
};

const DESK_PREFS_STORAGE_KEY = 'strata-desk-prefs-v1';

const OPTIONAL_OVERLAY_KEYS: (keyof ChartOverlays)[] = [
  'anchoredVwap',
  'keltner',
  'linReg',
  'hma',
  'donchian',
  'pivots',
  'supertrend',
  'ichimoku',
  'macd',
  'cvd',
  'adx',
  'gannFan',
  'gannSq9',
  'gannBox',
  'gannSwing',
  'patterns',
  'smc',
];

function loadLocalDeskPrefs(): DeskPrefs {
  try {
    const raw = window.localStorage.getItem(DESK_PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        customSymbols: [],
        chartOverlays: { ...DEFAULT_CHART_OVERLAYS },
        alerts: [],
        customIndicators: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<DeskPrefs>;
    const overlays: ChartOverlays = {
      vwap: typeof parsed.chartOverlays?.vwap === 'boolean' ? parsed.chartOverlays.vwap : true,
      volume: typeof parsed.chartOverlays?.volume === 'boolean' ? parsed.chartOverlays.volume : true,
      sessionHL: typeof parsed.chartOverlays?.sessionHL === 'boolean' ? parsed.chartOverlays.sessionHL : true,
      bollinger: typeof parsed.chartOverlays?.bollinger === 'boolean' ? parsed.chartOverlays.bollinger : false,
      supportResistance:
        typeof parsed.chartOverlays?.supportResistance === 'boolean'
          ? parsed.chartOverlays.supportResistance
          : true,
    };
    for (const key of OPTIONAL_OVERLAY_KEYS) {
      if (typeof parsed.chartOverlays?.[key] === 'boolean') {
        overlays[key] = parsed.chartOverlays[key];
      }
    }
    return {
      customSymbols: Array.isArray(parsed.customSymbols) ? parsed.customSymbols.slice(0, 25) : [],
      chartOverlays: overlays,
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, 40) : [],
      customIndicators: Array.isArray(parsed.customIndicators)
        ? parsed.customIndicators.slice(0, 25)
        : [],
    };
  } catch {
    return {
      customSymbols: [],
      chartOverlays: { ...DEFAULT_CHART_OVERLAYS },
      alerts: [],
      customIndicators: [],
    };
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    const onCmdK = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onCmdK);
    return () => window.removeEventListener('keydown', onCmdK);
  }, []);

  const [drawingsBySymbol, setDrawingsBySymbol] = useState<Record<string, ChartDrawing[]>>(() => {
    try {
      const raw = window.localStorage.getItem('strata-desk-drawings-v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, ChartDrawing[]>)
        : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('strata-desk-drawings-v1', JSON.stringify(drawingsBySymbol));
    } catch {
      // Ignore storage quota errors
    }
  }, [drawingsBySymbol]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;
      if (e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [section, setSection] = useState<NavSection>('desk');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('NQ1!');
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');

  const [customSymbols, setCustomSymbols] = useState<InstrumentSpec[]>(() => loadLocalDeskPrefs().customSymbols);
  const [chartOverlays, setChartOverlays] = useState<ChartOverlays>(() => loadLocalDeskPrefs().chartOverlays);
  const [alerts, setAlerts] = useState<DeskAlertRule[]>(() => loadLocalDeskPrefs().alerts);
  const [customIndicators, setCustomIndicators] = useState<CustomIndicatorDef[]>(
    () => loadLocalDeskPrefs().customIndicators ?? []
  );
  const [orderBookDepth, setOrderBookDepth] = useState<OrderBookDepthSnapshot | null>(null);
  const [orderBookLoading, setOrderBookLoading] = useState(false);
  const [gannAnchorIndex, setGannAnchorIndex] = useState<number | null>(null);
  const [gannAnchorKind, setGannAnchorKind] = useState<'auto' | 'high' | 'low'>('auto');
  const [gannSwingBars, setGannSwingBars] = useState<2 | 3>(2);
  const [aiConfluenceVerdict, setAiConfluenceVerdict] = useState<ConfluenceAiVerdict | null>(null);

  const [brokers, setBrokers] = useState<BrokerProfile[]>(INITIAL_BROKERS);
  const [riskConfig, setRiskConfig] = useState<RiskConfig>(INITIAL_RISK_CONFIG);
  const [aiConfig, setAiConfig] = useState<AiBrainConfig>(DEFAULT_AI_BRAIN_CONFIG);
  const [aiProviders, setAiProviders] = useState<AiProviderDescriptor[]>([]);
  const [aiProvidersLoading, setAiProvidersLoading] = useState(false);
  const [mcpStatus, setMcpStatus] = useState<McpStatusInfo | null>(null);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [strategyVersions, setStrategyVersions] = useState<StrategyVersion[]>(INITIAL_STRATEGY_VERSIONS);
  const [trades, setTrades] = useState<TradeRecord[]>(() => generateInitialTradeHistory(INSTRUMENTS));
  const [reflections, setReflections] = useState<ReflectionReport[]>([]);
  const [savedBacktests, setSavedBacktests] = useState<SavedBacktestSummary[]>([]);
  const [openPositions, setOpenPositions] = useState<OpenPosition[]>([]);

  const [liveAnchors, setLiveAnchors] = useState<Record<string, number>>({});
  const [feedSource, setFeedSource] = useState<FeedSource>('simulated');
  const [candlesLoading, setCandlesLoading] = useState(false);
  const [agentRunning, setAgentRunning] = useState(false);
  const [tradesSinceLastAudit, setTradesSinceLastAudit] = useState(0);

  const [candles, setCandles] = useState<Candle[]>(() =>
    generateSeededCandles(
      INSTRUMENTS.find((i) => i.symbol === 'NQ1!') ?? INSTRUMENTS[0],
      220,
      '1m',
      INITIAL_STRATEGY_VERSIONS[0].params
    )
  );

  const [runningAudit, setRunningAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [signalReview, setSignalReview] = useState<SignalReview | null>(null);
  const [signalReviewLoading, setSignalReviewLoading] = useState(false);
  const [signalReviewError, setSignalReviewError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [peakTradingPnl, setPeakTradingPnl] = useState(0);

  const riskSaveTimerRef = useRef<number | null>(null);
  const aiSaveTimerRef = useRef<number | null>(null);
  const deskPrefsSaveTimerRef = useRef<number | null>(null);
  const lastPriceBySymbolRef = useRef<Record<string, number>>({});
  const candlesRef = useRef<Candle[]>(candles);
  candlesRef.current = candles;
  const placingOrderRef = useRef(false);
  const [scanTick, setScanTick] = useState(0);

  const allInstruments = useMemo(
    () => [...INSTRUMENTS, ...customSymbols],
    [customSymbols]
  );

  const activeVersion = useMemo(
    () => strategyVersions.find((v) => v.isActive) ?? strategyVersions[strategyVersions.length - 1],
    [strategyVersions]
  );
  const baselineVersion = useMemo(
    () => strategyVersions[0] ?? INITIAL_STRATEGY_VERSIONS[0],
    [strategyVersions]
  );
  const selectedSpec = useMemo(
    () => allInstruments.find((i) => i.symbol === selectedSymbol) ?? INSTRUMENTS[0],
    [allInstruments, selectedSymbol]
  );

  const [simPracticeMode, setSimPracticeMode] = useState(false);
  const [sessionClockMs, setSessionClockMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setSessionClockMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const activeSessionStatus = useMemo(
    () => getMarketSessionStatus(selectedSpec, new Date(sessionClockMs)),
    [selectedSpec, sessionClockMs]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  // Auth listener
  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      setGuestMode(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setGuestMode(false);
      }
    });
    return unsub;
  }, []);

  // Fetch server broker config flags
  const fetchBrokerStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/brokers/status');
      if (!res.ok) return;
      const json = (await res.json()) as {
        brokers?: Record<
          string,
          {
            serverConfigured?: boolean;
            liveSafetyUnlocked?: boolean;
            executionSupported?: boolean;
          }
        >;
      };
      if (json.brokers) {
        setBrokers((prev) =>
          prev.map((b) => {
            const info = json.brokers?.[b.id];
            const unlocked = Boolean(info?.liveSafetyUnlocked);
            return {
              ...b,
              serverConfigured: Boolean(info?.serverConfigured),
              liveSafetyUnlocked: unlocked,
              executionSupported: Boolean(info?.executionSupported),
              // Enforce safety switch: revert to paper if live env lock is closed
              mode: b.mode === 'live' && !unlocked ? 'paper' : b.mode,
            };
          })
        );
      }
    } catch {
      // Keep default paper adapter status when server unreachable
    }
  }, []);

  // Poll real Coinbase spot quotes every 30s for live crypto anchor
  useEffect(() => {
    let active = true;
    const loadQuotes = async () => {
      try {
        const res = await fetch('/api/market/quotes');
        if (!res.ok) return;
        const json = (await res.json()) as {
          liveCryptoFeed?: boolean;
          quotes?: Record<string, number>;
        };
        if (!active) return;
        if (json.quotes) {
          setLiveAnchors((prev) => ({ ...prev, ...json.quotes }));
          Object.entries(json.quotes).forEach(([sym, px]) => {
            lastPriceBySymbolRef.current[sym] = px;
          });
        }
      } catch {
        // Fallback smoothly to local simulation
      }
    };
    fetchBrokerStatus();
    loadQuotes();
    const timer = window.setInterval(loadQuotes, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [fetchBrokerStatus]);

  const fetchAiProviders = useCallback(async () => {
    setAiProvidersLoading(true);
    try {
      const res = await fetch('/api/ai/providers');
      if (!res.ok) return;
      const json = (await res.json()) as { providers?: AiProviderDescriptor[] };
      if (Array.isArray(json.providers)) {
        setAiProviders(json.providers);
      }
    } catch {
      // Retain last known provider list on transient failure
    } finally {
      setAiProvidersLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAiProviders();
  }, [fetchAiProviders]);

  const fetchMcpStatus = useCallback(async () => {
    setMcpLoading(true);
    try {
      const res = await fetch('/api/mcp/status');
      if (!res.ok) return;
      const json = (await res.json()) as McpStatusInfo;
      setMcpStatus(json);
    } catch {
      // Keep last known MCP status on transient failure
    } finally {
      setMcpLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMcpStatus();
  }, [fetchMcpStatus]);

  const handleUpdateAiConfig = useCallback(
    (patch: Partial<AiBrainConfig>) => {
      setAiConfig((prev) => {
        const next: AiBrainConfig = {
          ...prev,
          ...patch,
          enabledPanelIds:
            patch.enabledPanelIds !== undefined
              ? Array.from(new Set(patch.enabledPanelIds))
              : prev.enabledPanelIds,
          modelOverrides:
            patch.modelOverrides !== undefined ? patch.modelOverrides : prev.modelOverrides,
        };
        if (user) {
          if (aiSaveTimerRef.current) window.clearTimeout(aiSaveTimerRef.current);
          aiSaveTimerRef.current = window.setTimeout(() => {
            saveAiConfigDoc(user.uid, next).catch(() => {});
          }, 350);
        }
        return next;
      });
    },
    [user]
  );

  const handleTestAiProvider = useCallback(
    async (providerId: AiProviderId, modelId?: string): Promise<AiProviderTestResult> => {
      try {
        const res = await fetch('/api/ai/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId, modelId }),
        });
        const json = (await res.json().catch(() => ({}))) as Partial<AiProviderTestResult>;
        return {
          ok: Boolean(res.ok && json.ok),
          providerId,
          modelId: json.modelId || modelId || '',
          latencyMs: typeof json.latencyMs === 'number' ? json.latencyMs : 0,
          note: json.note,
          error: json.error || (!res.ok ? 'Provider ping failed.' : undefined),
        };
      } catch (err) {
        return {
          ok: false,
          providerId,
          modelId: modelId || '',
          latencyMs: 0,
          error: err instanceof Error ? err.message : 'Unable to reach AI test endpoint.',
        };
      }
    },
    []
  );

  // Load Firestore workspace once authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    setWorkspaceLoading(true);
    loadUserWorkspace(user.uid)
      .then((ws) => {
        if (cancelled) return;
        if (ws.riskConfig) setRiskConfig(ws.riskConfig);
        if (ws.aiConfig) setAiConfig(ws.aiConfig);
        if (ws.deskPrefs) {
          setCustomSymbols(ws.deskPrefs.customSymbols);
          setChartOverlays(ws.deskPrefs.chartOverlays);
          setAlerts(ws.deskPrefs.alerts);
          if (Array.isArray(ws.deskPrefs.customIndicators)) {
            setCustomIndicators(ws.deskPrefs.customIndicators);
          }
          if (ws.deskPrefs.drawingsBySymbol && typeof ws.deskPrefs.drawingsBySymbol === 'object') {
            setDrawingsBySymbol(ws.deskPrefs.drawingsBySymbol);
          }
          try {
            window.localStorage.setItem(DESK_PREFS_STORAGE_KEY, JSON.stringify(ws.deskPrefs));
          } catch {
            // ignore storage quota errors
          }
        }
        if (Object.keys(ws.brokerOverrides).length > 0) {
          setBrokers((prev) =>
            prev.map((b) =>
              ws.brokerOverrides[b.id] ? { ...b, ...ws.brokerOverrides[b.id] } : b
            )
          );
        }
        if (ws.strategyVersions.length > 0) {
          setStrategyVersions(ws.strategyVersions);
        }
        if (ws.trades.length > 0) {
          setTrades(ws.trades);
        }
        if (ws.reflections.length > 0) {
          setReflections(ws.reflections);
        }
        if (ws.savedBacktests.length > 0) {
          setSavedBacktests(
            ws.savedBacktests.map((b) => ({
              id: b.id,
              symbol: b.symbol,
              timeframe: b.timeframe,
              barsTested: b.barsTested,
              netPnl: b.netPnl,
              returnPct: b.returnPct,
              winRate: b.winRate,
              profitFactor: b.profitFactor,
              sharpeRatio: b.sharpeRatio,
              maxDrawdownPct: b.maxDrawdownPct,
              propRulePassed: b.propRulePassed,
              createdAtIso: b.createdAtIso,
            }))
          );
        }
      })
      .catch((err) => {
        console.error('Failed to load workspace:', err);
        showToast('Could not sync cloud workspace; continuing locally.');
      })
      .finally(() => {
        if (!cancelled) setWorkspaceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, showToast]);

  // Load real exchange OHLC candles on symbol/timeframe change, falling back smoothly to seeded simulation
  useEffect(() => {
    let cancelled = false;
    setCandlesLoading(true);
    setSignalReview(null);
    setSignalReviewError(null);

    const anchor = liveAnchors[selectedSpec.symbol];
    const fallback = generateSeededCandles(
      selectedSpec,
      220,
      timeframe,
      activeVersion.params,
      anchor,
      `desk-${timeframe}`
    );
    // Switch chart immediately so previous symbol's bars never linger during network fetch
    setCandles(fallback);

    fetch(
      `/api/market/candles?symbol=${encodeURIComponent(selectedSpec.symbol)}&timeframe=${timeframe}&limit=220`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json && Array.isArray(json.candles) && json.candles.length >= 25) {
          const hydrated = hydrateLiveCandles(json.candles, selectedSpec, timeframe, activeVersion.params);
          setCandles(hydrated);
          setFeedSource((json.source as FeedSource) || 'live-yahoo');
          const last = hydrated[hydrated.length - 1];
          if (last) lastPriceBySymbolRef.current[selectedSpec.symbol] = last.close;
        } else {
          setCandles(fallback);
          setFeedSource('simulated');
          const last = fallback[fallback.length - 1];
          if (last) lastPriceBySymbolRef.current[selectedSpec.symbol] = last.close;
        }
      })
      .catch(() => {
        if (cancelled) return;
        setCandles(fallback);
        setFeedSource('simulated');
        const last = fallback[fallback.length - 1];
        if (last) lastPriceBySymbolRef.current[selectedSpec.symbol] = last.close;
      })
      .finally(() => {
        if (!cancelled) setCandlesLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSpec.symbol, timeframe]);

  // Live Coinbase WebSocket ticker stream for crypto pairs
  const isCryptoSelected = selectedSpec.assetClass === 'crypto';
  const {
    connected: wsConnected,
    lastTick: wsTick,
    recentTrades: wsRecentTrades,
  } = useCryptoSocket(selectedSpec.symbol, isCryptoSelected);

  useEffect(() => {
    if (!wsTick || wsTick.symbol !== selectedSpec.symbol) return;
    lastPriceBySymbolRef.current[wsTick.symbol] = wsTick.price;
    setCandles((prev) =>
      applyLiveTickToCandles(prev, selectedSpec, timeframe, activeVersion.params, wsTick)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsTick]);

  // Derived portfolio KPIs
  const baseEquity = useMemo(
    () => brokers.filter((b) => b.connected).reduce((sum, b) => sum + b.equity, 0),
    [brokers]
  );
  const realizedDailyPnl = useMemo(() => trades.reduce((sum, t) => sum + t.pnl, 0), [trades]);
  const openUnrealizedPnl = useMemo(
    () => openPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0),
    [openPositions]
  );
  const dailyPnl = realizedDailyPnl + openUnrealizedPnl;
  const totalEquity = baseEquity + realizedDailyPnl + openUnrealizedPnl;

  // Track trailing drawdown purely from trading P&L so connecting, disconnecting,
  // or syncing broker balances never falsely trips the kill-switch.
  useEffect(() => {
    if (dailyPnl > peakTradingPnl) {
      setPeakTradingPnl(dailyPnl);
    }
  }, [dailyPnl, peakTradingPnl]);

  const trailingDrawdownPct = useMemo(() => {
    if (baseEquity <= 0) return 0;
    return Math.max(0, ((peakTradingPnl - dailyPnl) / baseEquity) * 100);
  }, [peakTradingPnl, dailyPnl, baseEquity]);

  const stats = useMemo(() => {
    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl <= 0);
    const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const winRate = trades.length > 0 ? (wins.length / trades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 3.5 : 1.0;
    const avgSlippageBps =
      trades.length > 0 ? trades.reduce((s, t) => s + t.slippageBps, 0) / trades.length : 1.1;

    let consecutiveLosses = 0;
    for (const t of trades) {
      if (t.pnl < 0) consecutiveLosses += 1;
      else break;
    }
    return { winRate, profitFactor, avgSlippageBps, consecutiveLosses };
  }, [trades]);

  const latestBar = candles[candles.length - 1];
  const orderBook = useMemo(() => {
    if (!latestBar) {
      return { asks: [], bids: [], spreadBps: selectedSpec.typicalSpreadBps };
    }
    return buildOrderBook(latestBar.close, selectedSpec, latestBar.buyRatio);
  }, [latestBar, selectedSpec]);

  const liveSignal = useMemo(
    () => evaluateScalpSignal(candles, selectedSpec, activeVersion.params, orderBook.spreadBps),
    [candles, selectedSpec, activeVersion.params, orderBook.spreadBps]
  );

  // Refresh cross-market signal scanner every 15s
  useEffect(() => {
    const id = window.setInterval(() => setScanTick((t) => t + 1), 15000);
    return () => window.clearInterval(id);
  }, []);

  const scannerRows = useMemo(
    () =>
      scanAllInstruments({
        instruments: allInstruments,
        params: activeVersion.params,
        liveAnchors,
        activeSymbol: selectedSpec.symbol,
        activeTimeframe: timeframe,
        activeCandles: candlesRef.current,
        tickBucket: scanTick,
      }),
    [allInstruments, activeVersion.params, liveAnchors, selectedSpec.symbol, timeframe, scanTick]
  );

  // Fetch Level-2 order book snapshot (live Coinbase L2 for crypto pairs, honest simulated L2 fallback otherwise)
  const fetchOrderBookDepth = useCallback(async () => {
    setOrderBookLoading(true);
    try {
      const refPrice = lastPriceBySymbolRef.current[selectedSpec.symbol] ?? selectedSpec.basePrice;
      const res = await fetch(
        `/api/market/orderbook?symbol=${encodeURIComponent(selectedSpec.symbol)}&price=${encodeURIComponent(String(refPrice))}`
      );
      if (!res.ok) return;
      const json = (await res.json()) as OrderBookDepthSnapshot;
      setOrderBookDepth(json);
    } catch {
      // Keep last known order book snapshot on transient failure
    } finally {
      setOrderBookLoading(false);
    }
  }, [selectedSpec.symbol, selectedSpec.basePrice]);

  useEffect(() => {
    setGannAnchorIndex(null);
    setAiConfluenceVerdict(null);
    fetchOrderBookDepth();
    const timer = window.setInterval(fetchOrderBookDepth, 20000);
    return () => window.clearInterval(timer);
  }, [fetchOrderBookDepth]);

  // Multi-symbol candle cache powering correlation matrix, beta/pairs analytics, and scanner custom columns
  const candlesBySymbol = useMemo(() => {
    const map: Record<string, Candle[]> = {};
    for (const inst of allInstruments) {
      if (inst.symbol === selectedSpec.symbol) {
        map[inst.symbol] = candles;
      } else {
        map[inst.symbol] = generateSeededCandles(
          inst,
          140,
          timeframe,
          activeVersion.params,
          liveAnchors[inst.symbol],
          `quant-${timeframe}-${inst.symbol}`
        );
      }
    }
    return map;
  }, [allInstruments, selectedSpec.symbol, candles, timeframe, activeVersion.params, liveAnchors]);

  const gannAnalysis = useMemo(
    () =>
      candles.length >= 25
        ? computeGannAnalysis(candles, {
            anchorIndex: gannAnchorIndex ?? undefined,
            anchorKind: gannAnchorKind,
            swingBars: gannSwingBars,
          })
        : null,
    [candles, gannAnchorIndex, gannAnchorKind, gannSwingBars]
  );

  const detectedPatterns = useMemo(
    () => (candles.length >= 25 ? detectAllPatterns(candles) : []),
    [candles]
  );

  const quantRegime = useMemo(
    () => computeQuantRegime(candles, trades, timeframe, riskConfig.maxTrailingDrawdownPct),
    [candles, trades, timeframe, riskConfig.maxTrailingDrawdownPct]
  );

  const confluenceScorecard = useMemo(
    () =>
      computeConfluenceScorecard({
        symbol: selectedSpec.symbol,
        candles,
        orderBook: orderBookDepth,
        quant: quantRegime,
        gann: gannAnalysis,
        patterns: detectedPatterns,
        customIndicators,
      }),
    [selectedSpec.symbol, candles, orderBookDepth, quantRegime, gannAnalysis, detectedPatterns, customIndicators]
  );

  // Persist deskPrefs (custom watchlist, overlays, alerts) to localStorage + debounced Firestore
  const persistDeskPrefs = useCallback(
    (next: DeskPrefs) => {
      const merged: DeskPrefs = {
        ...next,
        drawingsBySymbol: next.drawingsBySymbol ?? drawingsBySymbol,
      };
      try {
        window.localStorage.setItem(DESK_PREFS_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
      if (user) {
        if (deskPrefsSaveTimerRef.current) window.clearTimeout(deskPrefsSaveTimerRef.current);
        deskPrefsSaveTimerRef.current = window.setTimeout(() => {
          saveDeskPrefsDoc(user.uid, merged).catch(() => {});
        }, 450);
      }
    },
    [user, drawingsBySymbol]
  );

  const handleToggleOverlay = useCallback(
    (key: keyof ChartOverlays) => {
      setChartOverlays((prev) => {
        const next = { ...prev, [key]: !prev[key] };
        persistDeskPrefs({ customSymbols, chartOverlays: next, alerts, customIndicators });
        return next;
      });
    },
    [customSymbols, alerts, customIndicators, persistDeskPrefs]
  );

  const handleSaveCustomIndicators = useCallback(
    (next: CustomIndicatorDef[]) => {
      const capped = next.slice(0, 25);
      setCustomIndicators(capped);
      persistDeskPrefs({ customSymbols, chartOverlays, alerts, customIndicators: capped });
    },
    [customSymbols, chartOverlays, alerts, persistDeskPrefs]
  );

  const handleAddCustomTicker = useCallback(
    async (rawSymbol: string): Promise<{ ok: boolean; error?: string }> => {
      const symbol = rawSymbol.trim().toUpperCase();
      if (!symbol) return { ok: false, error: 'Enter a ticker symbol.' };
      if (allInstruments.some((i) => i.symbol.toUpperCase() === symbol)) {
        setSelectedSymbol(symbol);
        return { ok: true };
      }
      if (customSymbols.length >= 25) {
        return { ok: false, error: 'Custom watchlist limit (25) reached.' };
      }
      try {
        const res = await fetch(`/api/market/lookup?symbol=${encodeURIComponent(symbol)}`);
        const json = (await res.json().catch(() => ({}))) as {
          found?: boolean;
          symbol?: string;
          name?: string;
          assetClass?: AssetClass;
          lastPrice?: number;
          priceDecimals?: number;
          error?: string;
        };
        if (!res.ok || !json.found || !json.symbol || !json.lastPrice) {
          return { ok: false, error: json.error || `No live feed found for ${symbol}.` };
        }
        const ac: AssetClass = json.assetClass ?? 'stocks';
        const decimals = Math.max(0, Math.min(8, json.priceDecimals ?? 2));
        const spec: InstrumentSpec = {
          symbol: json.symbol,
          name: json.name || json.symbol,
          assetClass: ac,
          brokerId:
            ac === 'crypto'
              ? 'coinbase'
              : ac === 'futures'
                ? 'tradovate'
                : ac === 'prop'
                  ? 'ftmo'
                  : 'alpaca',
          basePrice: json.lastPrice,
          tickSize: Math.pow(10, -decimals),
          multiplier: ac === 'futures' ? 10 : ac === 'prop' ? 100000 : 1,
          commissionPerUnit:
            ac === 'crypto' ? 0.001 : ac === 'futures' ? 2.0 : ac === 'prop' ? 3.5 : 0.005,
          typicalSpreadBps:
            ac === 'crypto' ? 3.0 : ac === 'futures' ? 1.5 : ac === 'prop' ? 1.0 : 2.5,
          volatility:
            ac === 'crypto' ? 0.003 : ac === 'futures' ? 0.0015 : ac === 'prop' ? 0.0008 : 0.0022,
          priceDecimals: decimals,
          unitLabel: ac === 'crypto' ? 'coin' : ac === 'futures' ? 'ct' : ac === 'prop' ? 'lot' : 'sh',
          isCustom: true,
        };
        setCustomSymbols((prev) => {
          const next = [...prev, spec];
          persistDeskPrefs({ customSymbols: next, chartOverlays, alerts, customIndicators });
          return next;
        });
        setLiveAnchors((prev) => ({ ...prev, [spec.symbol]: json.lastPrice! }));
        lastPriceBySymbolRef.current[spec.symbol] = json.lastPrice;
        setSelectedSymbol(spec.symbol);
        showToast(`Added ${spec.symbol} (${formatPrice(json.lastPrice, decimals)}) to watchlist.`);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to look up ticker.',
        };
      }
    },
    [allInstruments, customSymbols.length, chartOverlays, alerts, customIndicators, persistDeskPrefs, showToast]
  );

  const handleRemoveCustomTicker = useCallback(
    (symbol: string) => {
      setCustomSymbols((prev) => {
        const next = prev.filter((s) => s.symbol !== symbol);
        persistDeskPrefs({ customSymbols: next, chartOverlays, alerts, customIndicators });
        return next;
      });
      if (selectedSymbol === symbol) {
        setSelectedSymbol('NQ1!');
      }
      showToast(`Removed ${symbol} from watchlist.`);
    },
    [selectedSymbol, chartOverlays, alerts, customIndicators, persistDeskPrefs, showToast]
  );

  const handleAddAlert = useCallback(
    (input: Omit<DeskAlertRule, 'id' | 'createdAtIso'>) => {
      const rule: DeskAlertRule = {
        ...input,
        id: `al-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        createdAtIso: new Date().toISOString(),
      };
      setAlerts((prev) => {
        const next = [rule, ...prev].slice(0, 40);
        persistDeskPrefs({ customSymbols, chartOverlays, alerts: next, customIndicators });
        return next;
      });
      showToast(`Alert saved for ${rule.symbol}.`);
    },
    [customSymbols, chartOverlays, customIndicators, persistDeskPrefs, showToast]
  );

  const handleToggleAlert = useCallback(
    (id: string) => {
      setAlerts((prev) => {
        const next = prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
        persistDeskPrefs({ customSymbols, chartOverlays, alerts: next, customIndicators });
        return next;
      });
    },
    [customSymbols, chartOverlays, customIndicators, persistDeskPrefs]
  );

  const handleResetAlert = useCallback(
    (id: string) => {
      setAlerts((prev) => {
        const next = prev.map((a) => (a.id === id ? { ...a, triggeredAtIso: undefined, enabled: true } : a));
        persistDeskPrefs({ customSymbols, chartOverlays, alerts: next, customIndicators });
        return next;
      });
    },
    [customSymbols, chartOverlays, customIndicators, persistDeskPrefs]
  );

  const handleDeleteAlert = useCallback(
    (id: string) => {
      setAlerts((prev) => {
        const next = prev.filter((a) => a.id !== id);
        persistDeskPrefs({ customSymbols, chartOverlays, alerts: next, customIndicators });
        return next;
      });
    },
    [customSymbols, chartOverlays, customIndicators, persistDeskPrefs]
  );

  const handleUpdatePositionLevels = useCallback(
    (positionId: string, patch: { stopPrice?: number; targetPrice?: number }) => {
      setOpenPositions((prev) =>
        prev.map((pos) => {
          if (pos.id !== positionId) return pos;
          const spec = allInstruments.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
          const nextStop =
            patch.stopPrice !== undefined
              ? Number(patch.stopPrice.toFixed(spec.priceDecimals))
              : pos.stopPrice;
          const nextTarget =
            patch.targetPrice !== undefined
              ? Number(patch.targetPrice.toFixed(spec.priceDecimals))
              : pos.targetPrice;
          const dist = Math.max(spec.tickSize * 4, Math.abs(pos.entryPrice - nextStop));
          const unitMove =
            pos.side === 'long' ? pos.currentPrice - pos.entryPrice : pos.entryPrice - pos.currentPrice;
          const keepRiskDist = pos.breakevenMoved || pos.trailingActive ? pos.initialRiskDist : dist;
          const rMult =
            keepRiskDist && keepRiskDist > 0
              ? Number((unitMove / keepRiskDist).toFixed(2))
              : pos.rMultiple;
          return {
            ...pos,
            stopPrice: nextStop,
            targetPrice: nextTarget,
            initialRiskDist: keepRiskDist,
            rMultiple: rMult,
          };
        })
      );
      if (patch.stopPrice !== undefined) {
        showToast(`Stop loss updated to ${patch.stopPrice}.`);
      } else if (patch.targetPrice !== undefined) {
        showToast(`Take profit updated to ${patch.targetPrice}.`);
      }
    },
    [allInstruments, showToast]
  );

  // Evaluate enabled, untriggered alerts against live price ticks & MTF scanner confirmations
  useEffect(() => {
    if (alerts.length === 0) return;
    const nowIso = new Date().toISOString();
    const firedIds = new Set<string>();
    let toastMessage: string | null = null;
    let chimeKind: 'price' | 'bull' | 'bear' | null = null;

    for (const rule of alerts) {
      if (!rule.enabled || rule.triggeredAtIso) continue;
      if (rule.kind === 'price-above' || rule.kind === 'price-below') {
        if (!rule.targetPrice) continue;
        const livePx =
          rule.symbol === selectedSpec.symbol && latestBar
            ? latestBar.close
            : lastPriceBySymbolRef.current[rule.symbol];
        if (!livePx) continue;
        const hit =
          rule.kind === 'price-above' ? livePx >= rule.targetPrice : livePx <= rule.targetPrice;
        if (hit) {
          firedIds.add(rule.id);
          const dec = allInstruments.find((i) => i.symbol === rule.symbol)?.priceDecimals ?? 2;
          toastMessage = `Alert: ${rule.symbol} ${rule.kind === 'price-above' ? '≥' : '≤'} ${formatPrice(rule.targetPrice, dec)}`;
          if (rule.soundEnabled) chimeKind = 'price';
        }
      } else if (rule.kind === 'mtf-bull' || rule.kind === 'mtf-bear') {
        const want = rule.kind === 'mtf-bull' ? 'bull-aligned' : 'bear-aligned';
        const matchRow = scannerRows.find(
          (r) => (rule.symbol === 'ALL' || r.symbol === rule.symbol) && r.mtfAlignment === want
        );
        if (matchRow) {
          firedIds.add(rule.id);
          toastMessage = `MTF Alert: ${matchRow.symbol} confirmed ${rule.kind === 'mtf-bull' ? 'Bull' : 'Bear'} (5m + 15m)`;
          if (rule.soundEnabled) chimeKind = rule.kind === 'mtf-bull' ? 'bull' : 'bear';
        }
      }
    }

    if (firedIds.size > 0) {
      setAlerts((prev) => {
        const next = prev.map((a) => (firedIds.has(a.id) ? { ...a, triggeredAtIso: nowIso } : a));
        persistDeskPrefs({ customSymbols, chartOverlays, alerts: next, customIndicators });
        return next;
      });
      if (toastMessage) showToast(toastMessage);
      if (chimeKind) playAlertChime(chimeKind);
    }
  }, [
    alerts,
    latestBar,
    scannerRows,
    selectedSpec.symbol,
    allInstruments,
    customSymbols,
    chartOverlays,
    customIndicators,
    persistDeskPrefs,
    showToast,
  ]);

  // Persist risk config debounced so sliders never hammer Firestore
  const handleUpdateRisk = useCallback(
    (patch: Partial<RiskConfig>) => {
      setRiskConfig((prev) => {
        const next = { ...prev, ...patch };
        if (user) {
          if (riskSaveTimerRef.current) window.clearTimeout(riskSaveTimerRef.current);
          riskSaveTimerRef.current = window.setTimeout(() => {
            saveRiskConfigDoc(user.uid, next).catch(() => {});
          }, 900);
        }
        return next;
      });
    },
    [user]
  );

  const recordClosedTrade = useCallback(
    (trade: TradeRecord) => {
      setTrades((prev) => [trade, ...prev].slice(0, 120));
      setTradesSinceLastAudit((c) => c + 1);
      if (user) {
        saveTradeDoc(user.uid, trade).catch(() => {});
      }
    },
    [user]
  );

  const closePositionById = useCallback(
    (id: string, reason: TradeRecord['exitReason']) => {
      setOpenPositions((prev) => {
        const pos = prev.find((p) => p.id === id);
        if (!pos) return prev;
        const spec = allInstruments.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
        const slipBps = Number((0.4 + Math.random() * 1.4).toFixed(2));
        const fees = Number((pos.qty * spec.commissionPerUnit * 2).toFixed(2));
        const netPnl = Number((pos.unrealizedPnl - fees).toFixed(2));
        const holdSeconds = Math.max(4, Math.round((Date.now() - pos.openedAt) / 1000));
        const trade: TradeRecord = {
          id: `tr-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          symbol: pos.symbol,
          assetClass: pos.assetClass,
          brokerId: pos.brokerId,
          side: pos.side,
          qty: pos.qty,
          entryPrice: pos.entryPrice,
          exitPrice: pos.currentPrice,
          pnl: netPnl,
          rMultiple: pos.rMultiple,
          fees,
          slippageBps: slipBps,
          holdSeconds,
          exitReason: reason,
          strategyVersion: pos.strategyVersion,
          closedAtIso: new Date().toISOString(),
        };
        recordClosedTrade(trade);
        return prev.filter((p) => p.id !== id);
      });
    },
    [allInstruments, recordClosedTrade]
  );

  const handleFlattenAll = useCallback(
    async (reason: TradeRecord['exitReason'] = 'Manual Flatten') => {
      const snapshot = openPositions;
      const externalBrokers = new Map<string, 'paper' | 'live'>();
      for (const pos of snapshot) {
        if (pos.executionVenue && pos.executionVenue !== 'local-sim') {
          const mode: 'paper' | 'live' = pos.executionVenue.endsWith('live') ? 'live' : 'paper';
          externalBrokers.set(pos.brokerId, mode);
        }
      }

      setOpenPositions((prev) => {
        for (const pos of prev) {
          const spec = allInstruments.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
          const fees = Number((pos.qty * spec.commissionPerUnit * 2).toFixed(2));
          recordClosedTrade({
            id: `tr-${Date.now()}-${pos.id.slice(-4)}`,
            symbol: pos.symbol,
            assetClass: pos.assetClass,
            brokerId: pos.brokerId,
            side: pos.side,
            qty: pos.qty,
            entryPrice: pos.entryPrice,
            exitPrice: pos.currentPrice,
            pnl: Number((pos.unrealizedPnl - fees).toFixed(2)),
            rMultiple: pos.rMultiple,
            fees,
            slippageBps: 1.1,
            holdSeconds: Math.max(4, Math.round((Date.now() - pos.openedAt) / 1000)),
            exitReason: reason,
            strategyVersion: pos.strategyVersion,
            closedAtIso: new Date().toISOString(),
          });
        }
        return [];
      });

      const venueErrors: string[] = [];
      for (const [bId, mode] of externalBrokers.entries()) {
        try {
          const resp = await fetch(`/api/brokers/${bId}/flatten`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode }),
          });
          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
            venueErrors.push(`${bId}: ${errJson.error || 'flatten failed'}`);
          }
        } catch {
          venueErrors.push(`${bId}: network error`);
        }
      }

      if (venueErrors.length > 0) {
        showToast(`Local positions flattened · Venue warning: ${venueErrors[0]}`);
      } else {
        showToast(
          reason === 'Risk Kill-Switch'
            ? 'Kill-switch engaged — all positions flattened.'
            : 'All open positions flattened.'
        );
      }
    },
    [allInstruments, openPositions, recordClosedTrade, showToast]
  );

  const handlePlaceOrder = useCallback(
    async (side: 'long' | 'short', autoTriggered = false) => {
      if (placingOrderRef.current) return;
      if (riskConfig.killSwitchActive) {
        if (!autoTriggered) showToast('Kill-switch is locked. Reset it in Risk Guard first.');
        return;
      }
      if (openPositions.length >= riskConfig.maxOpenPositions) {
        if (!autoTriggered) showToast(`Max open positions cap (${riskConfig.maxOpenPositions}) reached.`);
        return;
      }
      if (orderBook.spreadBps > riskConfig.maxSpreadBps) {
        if (!autoTriggered) showToast(`Blocked by spread guard (${orderBook.spreadBps.toFixed(1)} bps).`);
        return;
      }
      if (stats.consecutiveLosses >= riskConfig.maxConsecutiveLosses) {
        if (!autoTriggered) showToast('Blocked by consecutive loss circuit breaker.');
        return;
      }
      const bar = candles[candles.length - 1];
      if (!bar) return;

      const broker = brokers.find((b) => b.id === selectedSpec.brokerId);
      if (broker && (!broker.connected || !broker.routingEnabled)) {
        if (!autoTriggered) showToast(`${broker.name} routing is disabled.`);
        return;
      }

      const marketPrice = bar.close;
      const stopDist = Math.max(selectedSpec.tickSize * 6, bar.atr * activeVersion.params.atrStopMult);
      const targetDist = Math.max(selectedSpec.tickSize * 10, bar.atr * activeVersion.params.atrTargetMult);
      const riskDollars = Math.max(0.25, totalEquity * (riskConfig.riskPerTradePct / 100) * 0.25);
      const perUnitRisk = Math.max(selectedSpec.tickSize * selectedSpec.multiplier, stopDist * selectedSpec.multiplier);
      const rawQty = riskDollars / perUnitRisk;
      const qty =
        selectedSpec.assetClass === 'crypto'
          ? Math.max(0.0001, Number(Math.min(1.5, rawQty).toFixed(4)))
          : selectedSpec.assetClass === 'stocks' && rawQty < 1
            ? Math.max(0.01, Number(rawQty.toFixed(2)))
            : Math.max(1, Math.min(selectedSpec.assetClass === 'futures' || selectedSpec.assetClass === 'prop' ? 3 : 80, Math.round(rawQty)));

      const stopPrice = Number((side === 'long' ? marketPrice - stopDist : marketPrice + stopDist).toFixed(selectedSpec.priceDecimals));
      const targetPrice = Number((side === 'long' ? marketPrice + targetDist : marketPrice - targetDist).toFixed(selectedSpec.priceDecimals));

      let entryPrice = marketPrice;
      let externalOrderId: string | undefined;
      let executionVenue: OpenPosition['executionVenue'] = 'local-sim';

      const canRouteServer =
        broker &&
        broker.executionSupported &&
        broker.serverConfigured &&
        broker.routingEnabled &&
        (broker.id === 'alpaca' || broker.id === 'binance');

      if (canRouteServer && broker) {
        const mode: 'paper' | 'live' =
          broker.mode === 'live' && broker.liveSafetyUnlocked ? 'live' : 'paper';
        placingOrderRef.current = true;
        try {
          const resp = await fetch(`/api/brokers/${broker.id}/order`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol: selectedSpec.symbol,
              side,
              qty,
              mode,
              confirmLive: mode === 'live',
              stopPrice,
              targetPrice,
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            error?: string;
            orderId?: string;
            filledAvgPrice?: number | null;
          };
          if (!resp.ok) {
            showToast(`${broker.name} order rejected: ${data.error || 'API error'}`);
            return;
          }
          externalOrderId = data.orderId || undefined;
          if (data.filledAvgPrice && data.filledAvgPrice > 0) {
            entryPrice = data.filledAvgPrice;
          }
          executionVenue =
            broker.id === 'alpaca'
              ? mode === 'live'
                ? 'alpaca-live'
                : 'alpaca-paper'
              : mode === 'live'
                ? 'binance-live'
                : 'binance-testnet';
        } catch (err) {
          showToast(err instanceof Error ? err.message : `Failed to reach ${broker.name} order endpoint.`);
          return;
        } finally {
          placingOrderRef.current = false;
        }
      }

      const pos: OpenPosition = {
        id: `pos-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        symbol: selectedSpec.symbol,
        assetClass: selectedSpec.assetClass,
        brokerId: selectedSpec.brokerId,
        side,
        qty,
        entryPrice,
        currentPrice: entryPrice,
        stopPrice,
        targetPrice,
        initialRiskDist: stopDist,
        unrealizedPnl: 0,
        rMultiple: 0,
        openedAt: Date.now(),
        openedAtIso: new Date().toISOString(),
        strategyVersion: activeVersion.version,
        breakevenMoved: false,
        trailingActive: false,
        scaledOut: false,
        externalOrderId,
        executionVenue,
      };
      setOpenPositions((prev) => [pos, ...prev]);
      if (!autoTriggered) {
        const venueLabel =
          executionVenue === 'local-sim' ? 'sim' : executionVenue.replace('-', ' ');
        showToast(`Opened ${side.toUpperCase()} ${qty} ${selectedSpec.symbol} (${venueLabel}).`);
      }
    },
    [
      riskConfig,
      openPositions.length,
      orderBook.spreadBps,
      stats.consecutiveLosses,
      candles,
      brokers,
      selectedSpec,
      activeVersion,
      totalEquity,
      showToast,
    ]
  );

  // Live market simulation loop + autonomous stop/target & entry checks
  useEffect(() => {
    const timer = window.setInterval(() => {
      // Freeze closed / holiday / break markets unless the trader explicitly enables Sim Practice Mode
      const shouldStepActiveMarket =
        !(wsConnected && selectedSpec.assetClass === 'crypto') &&
        (activeSessionStatus.isOpen || simPracticeMode);
      if (shouldStepActiveMarket) {
        setCandles((prev) => {
          const next = stepLiveCandle(prev, selectedSpec, activeVersion.params, liveAnchors[selectedSpec.symbol]);
          const latest = next[next.length - 1];
          if (latest) {
            lastPriceBySymbolRef.current[selectedSpec.symbol] = latest.close;
          }
          return next;
        });
      }

      setOpenPositions((prev) => {
        if (prev.length === 0) return prev;
        const exits: Array<{ pos: OpenPosition; reason: TradeRecord['exitReason'] }> = [];
        const partials: TradeRecord[] = [];
        const activeAtr = latestBar?.atr ?? 0;

        const updated = prev
          .map((pos) => {
            const spec = allInstruments.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
            const posSessionOpen = getMarketSessionStatus(spec, new Date()).isOpen;
            const marketPx =
              pos.symbol === selectedSpec.symbol && lastPriceBySymbolRef.current[pos.symbol]
                ? lastPriceBySymbolRef.current[pos.symbol]
                : posSessionOpen || simPracticeMode
                  ? Number(
                      (pos.currentPrice * (1 + (Math.random() - 0.495) * spec.volatility * 0.55)).toFixed(
                        spec.priceDecimals
                      )
                    )
                  : pos.currentPrice;
            const initDist =
              pos.initialRiskDist && pos.initialRiskDist > 0
                ? pos.initialRiskDist
                : Math.max(spec.tickSize * 4, Math.abs(pos.entryPrice - pos.stopPrice));
            const rawPnl =
              pos.side === 'long'
                ? (marketPx - pos.entryPrice) * pos.qty * spec.multiplier
                : (pos.entryPrice - marketPx) * pos.qty * spec.multiplier;
            const unitMove = pos.side === 'long' ? marketPx - pos.entryPrice : pos.entryPrice - marketPx;
            const rMultiple = Number((unitMove / initDist).toFixed(2));

            let nextQty = pos.qty;
            let nextStop = pos.stopPrice;
            let breakevenMoved = Boolean(pos.breakevenMoved);
            let trailingActive = Boolean(pos.trailingActive);
            let scaledOut = Boolean(pos.scaledOut);

            // 1. Auto breakeven stop at +1.0R
            if ((riskConfig.autoBreakevenAt1R ?? true) && !breakevenMoved && rMultiple >= 1.0) {
              if (pos.side === 'long' && nextStop < pos.entryPrice) {
                nextStop = pos.entryPrice;
                breakevenMoved = true;
              } else if (pos.side === 'short' && nextStop > pos.entryPrice) {
                nextStop = pos.entryPrice;
                breakevenMoved = true;
              }
            }

            // 2. Partial take-profit scale-out (50%) at +1.5R
            if ((riskConfig.partialTakeProfitAt15R ?? true) && !scaledOut && rMultiple >= 1.5) {
              const halfQty =
                spec.assetClass === 'crypto'
                  ? Number((pos.qty * 0.5).toFixed(3))
                  : Math.floor(pos.qty * 0.5);
              if (halfQty > 0 && pos.qty - halfQty > 0) {
                const partRaw =
                  pos.side === 'long'
                    ? (marketPx - pos.entryPrice) * halfQty * spec.multiplier
                    : (pos.entryPrice - marketPx) * halfQty * spec.multiplier;
                const partFees = Number((halfQty * spec.commissionPerUnit * 2).toFixed(2));
                partials.push({
                  id: `tr-p-${Date.now()}-${Math.floor(Math.random() * 999)}`,
                  symbol: pos.symbol,
                  assetClass: pos.assetClass,
                  brokerId: pos.brokerId,
                  side: pos.side,
                  qty: halfQty,
                  entryPrice: pos.entryPrice,
                  exitPrice: marketPx,
                  pnl: Number((partRaw - partFees).toFixed(2)),
                  rMultiple,
                  fees: partFees,
                  slippageBps: 0.6,
                  holdSeconds: Math.max(4, Math.round((Date.now() - pos.openedAt) / 1000)),
                  exitReason: 'Partial Scale-Out',
                  strategyVersion: pos.strategyVersion,
                  closedAtIso: new Date().toISOString(),
                });
                nextQty = Number((pos.qty - halfQty).toFixed(spec.assetClass === 'crypto' ? 3 : 0));
                if (pos.side === 'long') nextStop = Math.max(nextStop, pos.entryPrice);
                else nextStop = Math.min(nextStop, pos.entryPrice);
                breakevenMoved = true;
                scaledOut = true;
              }
            }

            // 3. Dynamic ATR trailing stop (ratchets strictly in favorable direction)
            if ((riskConfig.atrTrailingEnabled ?? true) && rMultiple >= 0.75) {
              const trailRefAtr =
                pos.symbol === selectedSpec.symbol && activeAtr > 0
                  ? activeAtr
                  : marketPx * spec.volatility;
              const trailDist = Math.max(spec.tickSize * 6, trailRefAtr * 1.1);
              if (pos.side === 'long') {
                const candidate = Number((marketPx - trailDist).toFixed(spec.priceDecimals));
                if (candidate > nextStop && candidate < marketPx) {
                  nextStop = candidate;
                  trailingActive = true;
                }
              } else {
                const candidate = Number((marketPx + trailDist).toFixed(spec.priceDecimals));
                if (candidate < nextStop && candidate > marketPx) {
                  nextStop = candidate;
                  trailingActive = true;
                }
              }
            }

            const adjustedPnl =
              pos.side === 'long'
                ? (marketPx - pos.entryPrice) * nextQty * spec.multiplier
                : (pos.entryPrice - marketPx) * nextQty * spec.multiplier;

            const nextPos: OpenPosition = {
              ...pos,
              qty: nextQty,
              currentPrice: marketPx,
              stopPrice: nextStop,
              initialRiskDist: initDist,
              unrealizedPnl: Number((nextQty === pos.qty ? rawPnl : adjustedPnl).toFixed(2)),
              rMultiple,
              breakevenMoved,
              trailingActive,
              scaledOut,
            };

            const stopReason: TradeRecord['exitReason'] = trailingActive
              ? 'Trailing Stop'
              : breakevenMoved
                ? 'Breakeven Stop'
                : 'Stop Loss';

            if (pos.side === 'long') {
              if (marketPx <= nextStop) exits.push({ pos: nextPos, reason: stopReason });
              else if (marketPx >= pos.targetPrice) exits.push({ pos: nextPos, reason: 'Target Hit' });
            } else {
              if (marketPx >= nextStop) exits.push({ pos: nextPos, reason: stopReason });
              else if (marketPx <= pos.targetPrice) exits.push({ pos: nextPos, reason: 'Target Hit' });
            }
            return nextPos;
          })
          .filter((p) => !exits.some((e) => e.pos.id === p.id));

        for (const partial of partials) {
          recordClosedTrade(partial);
        }

        if (exits.length > 0) {
          for (const { pos, reason } of exits) {
            const spec = allInstruments.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
            const fees = Number((pos.qty * spec.commissionPerUnit * 2).toFixed(2));
            recordClosedTrade({
              id: `tr-${Date.now()}-${Math.floor(Math.random() * 999)}`,
              symbol: pos.symbol,
              assetClass: pos.assetClass,
              brokerId: pos.brokerId,
              side: pos.side,
              qty: pos.qty,
              entryPrice: pos.entryPrice,
              exitPrice: pos.currentPrice,
              pnl: Number((pos.unrealizedPnl - fees).toFixed(2)),
              rMultiple: pos.rMultiple,
              fees,
              slippageBps: Number((0.5 + Math.random() * 1.4).toFixed(2)),
              holdSeconds: Math.max(5, Math.round((Date.now() - pos.openedAt) / 1000)),
              exitReason: reason,
              strategyVersion: pos.strategyVersion,
              closedAtIso: new Date().toISOString(),
            });
          }
        }
        return updated;
      });
    }, 2400);
    return () => window.clearInterval(timer);
  }, [
    selectedSpec,
    activeVersion.params,
    liveAnchors,
    wsConnected,
    activeSessionStatus.isOpen,
    simPracticeMode,
    latestBar?.atr,
    riskConfig.autoBreakevenAt1R,
    riskConfig.atrTrailingEnabled,
    riskConfig.partialTakeProfitAt15R,
    allInstruments,
    recordClosedTrade,
  ]);

  // Live Desk keyboard shortcuts: B Buy, S Sell, F Flatten All, Space Pause/Resume Agent
  useEffect(() => {
    if (!authReady || (!user && !guestMode)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'b' && section === 'desk') {
        e.preventDefault();
        handlePlaceOrder('long', false);
      } else if (key === 's' && section === 'desk') {
        e.preventDefault();
        handlePlaceOrder('short', false);
      } else if (key === 'f' && openPositions.length > 0) {
        e.preventDefault();
        handleFlattenAll('Manual Flatten');
      } else if (e.code === 'Space' && !riskConfig.killSwitchActive && section === 'desk') {
        e.preventDefault();
        setAgentRunning((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    authReady,
    user,
    guestMode,
    section,
    openPositions.length,
    riskConfig.killSwitchActive,
    handlePlaceOrder,
    handleFlattenAll,
  ]);

  // Autonomous agent signal firing & real-time kill-switch check
  useEffect(() => {
    const dailyCapDollars = (totalEquity * riskConfig.maxDailyLossPct) / 100;
    if (!riskConfig.killSwitchActive) {
      if (dailyPnl <= -dailyCapDollars || trailingDrawdownPct >= riskConfig.maxTrailingDrawdownPct) {
        setAgentRunning(false);
        handleUpdateRisk({ killSwitchActive: true });
        handleFlattenAll('Risk Kill-Switch');
        return;
      }
    }

    if (!agentRunning || riskConfig.killSwitchActive) return;
    if (liveSignal.direction !== 'neutral' && openPositions.length < Math.min(2, riskConfig.maxOpenPositions)) {
      const hasSame = openPositions.some((p) => p.symbol === selectedSpec.symbol);
      if (!hasSame && Math.random() > 0.55) {
        handlePlaceOrder(liveSignal.direction, true);
      }
    }
  }, [
    candles,
    agentRunning,
    riskConfig,
    liveSignal.direction,
    openPositions,
    selectedSpec.symbol,
    dailyPnl,
    totalEquity,
    trailingDrawdownPct,
    handlePlaceOrder,
    handleFlattenAll,
    handleUpdateRisk,
  ]);

  const promoteNewStrategyVersion = useCallback(
    async (
      params: StrategyParams,
      label: string,
      source: StrategyVersion['source'],
      regime: string,
      rationale: string,
      expectedImpact: string
    ) => {
      const nextNum =
        strategyVersions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
      const newVer: StrategyVersion = {
        id: `v${nextNum}-${Date.now()}`,
        version: nextNum,
        label: label.slice(0, 120),
        source,
        params,
        regime: regime.slice(0, 80),
        rationale: rationale.slice(0, 1200),
        expectedImpact: expectedImpact.slice(0, 600),
        winRateAtCreation: Number(stats.winRate.toFixed(1)),
        profitFactorAtCreation: Number(stats.profitFactor.toFixed(2)),
        createdAtIso: new Date().toISOString(),
        isActive: true,
      };
      const updated = strategyVersions.map((v) => ({ ...v, isActive: false }));
      setStrategyVersions([...updated, newVer]);
      showToast(`Promoted strategy to v${nextNum}.`);

      if (user) {
        try {
          await saveStrategyVersionDoc(user.uid, newVer);
          await setActiveStrategyVersionBatch(user.uid, [...updated, newVer], newVer.id);
        } catch {
          // Error already logged by handleFirestoreError
        }
      }
    },
    [strategyVersions, stats, user, showToast]
  );

  const handleRunAudit = useCallback(async () => {
    setRunningAudit(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/agent/reflect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSpec.symbol,
          assetClass: selectedSpec.assetClass,
          currentParams: activeVersion.params,
          recentTrades: trades.slice(0, 30).map((t) => ({
            symbol: t.symbol,
            side: t.side,
            pnl: t.pnl,
            rMultiple: t.rMultiple,
            slippageBps: t.slippageBps,
            holdSeconds: t.holdSeconds,
            exitReason: t.exitReason,
          })),
          metrics: {
            winRate: stats.winRate,
            profitFactor: stats.profitFactor,
            dailyPnl,
            dailyLossLimit: (totalEquity * riskConfig.maxDailyLossPct) / 100,
            trailingDrawdownPct,
            maxTrailingDrawdownPct: riskConfig.maxTrailingDrawdownPct,
            avgSlippageBps: stats.avgSlippageBps,
            consecutiveLosses: stats.consecutiveLosses,
          },
          aiConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuditError(data.error || 'AI reflection audit failed.');
        return;
      }

      // Run mandatory 60/40 walk-forward backtest gate before promoting any AI mutation
      const gateResult = runWalkForwardGate({
        spec: selectedSpec,
        timeframe,
        feedSource: wsConnected && selectedSpec.assetClass === 'crypto' ? 'live-ws' : feedSource,
        currentParams: activeVersion.params,
        proposedParams: data.proposedParams,
        startingCapital: Math.max(100, Math.round(totalEquity / 4)),
        riskPerTradePct: riskConfig.riskPerTradePct,
        slippageBps: Math.max(0.8, stats.avgSlippageBps),
        propMaxDailyLossPct: riskConfig.maxDailyLossPct,
        propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
        autoBreakevenAt1R: riskConfig.autoBreakevenAt1R ?? true,
        atrTrailingEnabled: riskConfig.atrTrailingEnabled ?? true,
        partialTakeProfitAt15R: riskConfig.partialTakeProfitAt15R ?? true,
        externalCandles: candles,
      });

      const quorumMet = data.consensusStatus !== 'quorum_not_met';
      const autoPromote = Boolean(riskConfig.autoImproveEnabled && gateResult.passed && quorumMet);

      const report: ReflectionReport = {
        id: `ref-${Date.now()}`,
        symbol: selectedSpec.symbol,
        assetClass: selectedSpec.assetClass,
        regime: data.regime,
        diagnosis: data.diagnosis,
        keyFindings: data.keyFindings,
        riskAdjustment: data.riskAdjustment,
        proposedParams: data.proposedParams,
        baseParams: activeVersion.params,
        expectedImpact: data.expectedImpact,
        confidence: data.confidence,
        applied: autoPromote,
        gatePassed: gateResult.passed && quorumMet,
        gateSummary: quorumMet
          ? gateResult.summary
          : `Consensus quorum not met (${data.agreementRatio?.responded ?? 0}/${data.agreementRatio?.requested ?? 0} responded) — ${gateResult.summary}`,
        gateResult,
        consensusStatus: data.consensusStatus,
        agreementRatio: data.agreementRatio,
        dissentSummary: data.dissentSummary,
        providerSummary: data.providerSummary,
        votes: data.votes,
        createdAtIso: new Date().toISOString(),
      };

      setReflections((prev) => [report, ...prev]);
      setTradesSinceLastAudit(0);
      if (user) {
        saveReflectionDoc(user.uid, report).catch(() => {});
      }

      if (autoPromote) {
        await promoteNewStrategyVersion(
          report.proposedParams,
          `Auto-Evolved (${report.regime})`,
          'ai-reflection',
          report.regime,
          `${report.diagnosis} [${gateResult.summary}]`,
          report.expectedImpact
        );
      } else if (!quorumMet) {
        showToast('Consensus quorum not met — strategy promotion held.');
      } else if (!gateResult.passed) {
        showToast('Walk-forward gate blocked AI mutation — current strategy kept active.');
      } else {
        showToast('Consensus & walk-forward gate passed. Ready to promote in Self-Improve.');
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to complete AI audit.');
    } finally {
      setRunningAudit(false);
    }
  }, [
    selectedSpec,
    timeframe,
    feedSource,
    wsConnected,
    candles,
    activeVersion.params,
    trades,
    stats,
    dailyPnl,
    totalEquity,
    riskConfig,
    trailingDrawdownPct,
    aiConfig,
    user,
    promoteNewStrategyVersion,
    showToast,
  ]);

  // Trigger autonomous reflection automatically when trade interval is hit
  useEffect(() => {
    if (
      agentRunning &&
      riskConfig.autoImproveEnabled &&
      !runningAudit &&
      tradesSinceLastAudit >= riskConfig.autoImproveIntervalTrades
    ) {
      handleRunAudit();
    }
  }, [agentRunning, riskConfig, runningAudit, tradesSinceLastAudit, handleRunAudit]);

  // Debounced non-secret desk telemetry sync for external MCP clients
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const payload = {
        selectedSymbol: selectedSpec.symbol,
        timeframe,
        feedSource: wsConnected && selectedSpec.assetClass === 'crypto' ? 'live-ws' : feedSource,
        strategyVersion: activeVersion.version,
        strategyLabel: activeVersion.label,
        strategyRegime: activeVersion.regime,
        params: activeVersion.params,
        riskSummary: {
          maxDailyLossPct: riskConfig.maxDailyLossPct,
          maxTrailingDrawdownPct: riskConfig.maxTrailingDrawdownPct,
          riskPerTradePct: riskConfig.riskPerTradePct,
          maxOpenPositions: riskConfig.maxOpenPositions,
          maxSpreadBps: riskConfig.maxSpreadBps,
          killSwitchActive: riskConfig.killSwitchActive,
          autoBreakevenAt1R: riskConfig.autoBreakevenAt1R,
          atrTrailingEnabled: riskConfig.atrTrailingEnabled,
          partialTakeProfitAt15R: riskConfig.partialTakeProfitAt15R,
        },
        openPositionsCount: openPositions.length,
        dailyPnl,
        totalEquity,
        orderBook: {
          symbol: selectedSpec.symbol,
          spreadBps: orderBook.spreadBps,
          bids: orderBook.bids.slice(0, 10),
          asks: orderBook.asks.slice(0, 10),
        },
        scannerRows: scannerRows.map((r) => ({
          symbol: r.symbol,
          price: r.price,
          direction: r.direction,
          mtfAlignment: r.mtfAlignment,
          mtfConfirmed: r.mtfConfirmed,
          tf5mTrend: r.tf5m.trend,
          tf5mRsi: r.tf5m.rsi,
          tf15mTrend: r.tf15m.trend,
          tf15mRsi: r.tf15m.rsi,
          volumeImbalance: r.volumeImbalance,
        })),
        customIndicators: customIndicators.slice(0, 25).map((ci) => ({
          id: ci.id,
          name: ci.name,
          shortCode: ci.shortCode,
          placement: ci.placement,
          expression: ci.expression,
          entryRule: ci.entryRule,
          exitRule: ci.exitRule,
          showInScanner: ci.showInScanner,
          enabled: ci.enabled,
        })),
        confluenceSummary: {
          symbol: confluenceScorecard.symbol,
          totalScore: confluenceScorecard.totalScore,
          bias: confluenceScorecard.bias,
          traps: confluenceScorecard.traps.slice(0, 6),
        },
      };
      fetch('/api/mcp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [
    selectedSpec.symbol,
    selectedSpec.assetClass,
    timeframe,
    feedSource,
    wsConnected,
    activeVersion,
    riskConfig,
    openPositions.length,
    dailyPnl,
    totalEquity,
    orderBook.spreadBps,
    orderBook.bids,
    orderBook.asks,
    scannerRows,
    customIndicators,
    confluenceScorecard,
  ]);

  const handleApplyReflection = async (reflectionId: string, overrideGate = false) => {
    const report = reflections.find((r) => r.id === reflectionId);
    if (!report || report.applied) return;
    setReflections((prev) =>
      prev.map((r) => (r.id === reflectionId ? { ...r, applied: true } : r))
    );
    if (user) {
      markReflectionApplied(user.uid, reflectionId).catch(() => {});
    }
    const tag = overrideGate ? 'Manual Override' : 'AI Reflection';
    await promoteNewStrategyVersion(
      report.proposedParams,
      `${tag} (${report.regime})`,
      'ai-reflection',
      report.regime,
      report.diagnosis,
      report.expectedImpact
    );
  };

  const handleRollbackVersion = async (versionId: string) => {
    const updated = strategyVersions.map((v) => ({ ...v, isActive: v.id === versionId }));
    setStrategyVersions(updated);
    const target = updated.find((v) => v.id === versionId);
    if (target) showToast(`Restored strategy v${target.version}.`);
    if (user) {
      await setActiveStrategyVersionBatch(user.uid, updated, versionId).catch(() => {});
    }
  };

  const handleRequestSignalReview = async () => {
    if (!latestBar) return;
    setSignalReviewLoading(true);
    setSignalReviewError(null);
    try {
      const res = await fetch('/api/agent/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSpec.symbol,
          assetClass: selectedSpec.assetClass,
          price: latestBar.close,
          emaFast: latestBar.emaFast,
          emaSlow: latestBar.emaSlow,
          rsi: latestBar.rsi,
          atr: latestBar.atr,
          spreadBps: orderBook.spreadBps,
          volumeImbalance: liveSignal.volumeImbalance,
          signalDirection: liveSignal.direction,
          params: activeVersion.params,
          aiConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSignalReviewError(json.error || 'Signal review failed.');
        return;
      }
      setSignalReview({
        ...json,
        symbol: selectedSpec.symbol,
        createdAtIso: new Date().toISOString(),
      });
    } catch (err) {
      setSignalReviewError(err instanceof Error ? err.message : 'Unable to reach AI signal endpoint.');
    } finally {
      setSignalReviewLoading(false);
    }
  };

  const updateBroker = useCallback(
    (brokerId: string, updater: (b: BrokerProfile) => BrokerProfile) => {
      setBrokers((prev) =>
        prev.map((b) => {
          if (b.id !== brokerId) return b;
          const next = updater(b);
          if (user) {
            saveBrokerStateDoc(user.uid, next).catch(() => {});
          }
          return next;
        })
      );
    },
    [user]
  );

  const handleSyncBrokerAccount = useCallback(
    async (
      brokerId: string,
      mode: 'paper' | 'live'
    ): Promise<{
      ok: boolean;
      equity?: number;
      openPositionsCount?: number;
      status?: string;
      mode?: string;
      error?: string;
    }> => {
      try {
        const res = await fetch(`/api/brokers/${brokerId}/account?mode=${mode}`);
        const json = (await res.json().catch(() => ({}))) as {
          equity?: number;
          openPositionsCount?: number;
          status?: string;
          mode?: string;
          error?: string;
        };
        if (!res.ok) {
          return { ok: false, error: json.error || 'Account sync failed.' };
        }
        if (typeof json.equity === 'number' && json.equity >= 0) {
          updateBroker(brokerId, (b) => ({ ...b, equity: Math.round(json.equity!) }));
        }
        showToast(
          `Synced ${brokerId} (${mode}) · ${json.openPositionsCount ?? 0} open positions.`
        );
        return {
          ok: true,
          equity: json.equity,
          openPositionsCount: json.openPositionsCount,
          status: json.status,
          mode: json.mode,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reach broker account endpoint.',
        };
      }
    },
    [updateBroker, showToast]
  );

  const handleSaveBacktest = async (run: BacktestResult) => {
    setSavedBacktests((prev) => [
      {
        id: run.id,
        symbol: run.symbol,
        timeframe: run.timeframe,
        barsTested: run.barsTested,
        netPnl: run.netPnl,
        returnPct: run.returnPct,
        winRate: run.winRate,
        profitFactor: run.profitFactor,
        sharpeRatio: run.sharpeRatio,
        maxDrawdownPct: run.maxDrawdownPct,
        propRulePassed: run.propRulePassed,
        createdAtIso: run.createdAtIso,
      },
      ...prev,
    ]);
    if (user) {
      await saveBacktestDoc(user.uid, run).catch(() => {});
    }
  };

  const handleDeleteTrade = (id: string) => {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    if (user) {
      deleteTradeDoc(user.uid, id).catch(() => {});
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center text-sm text-slate-400">
        Loading workspace...
      </div>
    );
  }

  if (!user && !guestMode) {
    return <SignInGate onContinueGuest={() => setGuestMode(true)} />;
  }

  const sectionLabel = NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Live Desk';

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] flex overflow-x-clip">
      {/* Desktop Sidebar */}
      {!focusMode && (
        <aside className="hidden lg:flex lg:w-[244px] lg:shrink-0 flex-col border-r border-slate-800/80 bg-[#0D131F]">
        <div className="h-16 px-6 flex items-center border-b border-slate-800/80">
          <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap">
            Strata Desk
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#162032] text-white font-medium'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#111827]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom User Profile */}
        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src={user?.photoURL || TRADER_AVATAR_PATH}
                alt={user?.displayName || 'Trader profile'}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-8 h-8 rounded-full object-cover bg-slate-800 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-xs font-medium text-slate-300 shrink-0">
                {(user?.displayName || 'G')[0]}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">
                {user?.displayName || 'Guest Paper Desk'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {user ? 'Cloud synced' : 'Local session'}
              </div>
            </div>
          </div>

          {user ? (
            <button
              onClick={() => signOutUser()}
              className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs text-slate-400 hover:text-white border border-slate-800 rounded-lg hover:bg-[#161F30] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              onClick={() => signInWithGoogle()}
              className="w-full px-3 py-1.5 text-xs font-medium text-slate-950 bg-[#0EA5E9] hover:bg-[#38BDF8] rounded-lg transition-colors cursor-pointer"
            >
              Sign in to sync
            </button>
          )}
        </div>
      </aside>
      )}

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[82vw] bg-[#0D131F] border-r border-slate-800 flex flex-col max-h-full">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
              <span className="font-display text-base font-semibold text-white">Strata Desk</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg ${
                      active ? 'bg-[#162032] text-white font-medium' : 'text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800/80 space-y-3 shrink-0">
              <div className="flex items-center gap-3">
                {!avatarFailed ? (
                  <img
                    src={user?.photoURL || TRADER_AVATAR_PATH}
                    alt={user?.displayName || 'Trader profile'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-8 h-8 rounded-full object-cover bg-slate-800 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-xs font-medium text-slate-300 shrink-0">
                    {(user?.displayName || 'G')[0]}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {user?.displayName || 'Guest Paper Desk'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {user ? 'Cloud synced' : 'Local session'}
                  </div>
                </div>
              </div>
              {user ? (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    signOutUser();
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs text-slate-400 hover:text-white border border-slate-800 rounded-lg hover:bg-[#161F30] transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    signInWithGoogle();
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-950 bg-[#0EA5E9] hover:bg-[#38BDF8] rounded-lg transition-colors cursor-pointer"
                >
                  Sign in to sync
                </button>
              )}
            </div>
          </div>
          <button
            aria-label="Close drawer backdrop"
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar Contract */}
        <header className="h-14 sm:h-16 px-3 sm:px-6 lg:px-8 border-b border-slate-800/80 bg-[#0B0F17]/95 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-1.5 text-slate-400 hover:text-white shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap truncate min-w-0">
              <span className="text-slate-500 hidden sm:inline">Strata Desk</span>
              <span className="text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-white truncate">{sectionLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden md:inline font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
              {formatCurrency(totalEquity)} ·{' '}
              <span className={dailyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatCurrency(dailyPnl, true)}
              </span>
            </span>
            <AiBrainSwitcher
              providers={aiProviders}
              aiConfig={aiConfig}
              onUpdateAiConfig={handleUpdateAiConfig}
              onOpenBrainsTab={() => setSection('brains')}
            />
            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              title="Toggle fullscreen focus mode (Shift+F)"
              className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                focusMode
                  ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                  : 'border-slate-700/90 bg-[#111827] text-slate-300 hover:text-white hover:border-slate-600'
              }`}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{focusMode ? 'Exit focus' : 'Focus'}</span>
            </button>
            <button
              onClick={() => handleFlattenAll('Manual Flatten')}
              disabled={openPositions.length === 0}
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-medium rounded-lg border border-slate-700/90 bg-[#111827] text-slate-200 hover:border-red-500/50 hover:text-red-200 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Flatten</span>
              <span className="hidden sm:inline">Flatten all</span>
            </button>
          </div>
        </header>

        <main
          className={`flex-1 w-full mx-auto min-w-0 ${
            focusMode ? 'px-2.5 py-3 sm:p-4 max-w-none' : 'px-3 py-4 sm:p-6 lg:p-8 max-w-[1480px]'
          }`}
        >
          {workspaceLoading && (
            <div className="mb-4 text-xs text-slate-400">Syncing saved desk state...</div>
          )}

          {section === 'desk' && (
            <LiveDeskView
              instruments={allInstruments}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              timeframe={timeframe}
              onChangeTimeframe={setTimeframe}
              candles={candles}
              feedSource={feedSource}
              wsConnected={wsConnected}
              candlesLoading={candlesLoading}
              orderBook={orderBook}
              signal={liveSignal}
              params={activeVersion.params}
              activeVersion={activeVersion}
              riskConfig={riskConfig}
              openPositions={openPositions}
              trades={trades}
              agentRunning={agentRunning}
              onToggleAgent={() => setAgentRunning((prev) => !prev)}
              totalEquity={totalEquity}
              dailyPnl={dailyPnl}
              trailingDrawdownPct={trailingDrawdownPct}
              winRate={stats.winRate}
              profitFactor={stats.profitFactor}
              consecutiveLosses={stats.consecutiveLosses}
              onPlaceOrder={(side) => handlePlaceOrder(side, false)}
              onClosePosition={closePositionById}
              onFlattenAll={() => handleFlattenAll('Manual Flatten')}
              onRequestSignalReview={handleRequestSignalReview}
              signalReview={signalReview}
              signalReviewLoading={signalReviewLoading}
              signalReviewError={signalReviewError}
              scannerRows={scannerRows}
              overlays={chartOverlays}
              onToggleOverlay={handleToggleOverlay}
              onAddCustomTicker={handleAddCustomTicker}
              onRemoveCustomTicker={handleRemoveCustomTicker}
              alerts={alerts}
              onAddAlert={handleAddAlert}
              onToggleAlert={handleToggleAlert}
              onResetAlert={handleResetAlert}
              onDeleteAlert={handleDeleteAlert}
              onUpdatePositionLevels={handleUpdatePositionLevels}
              gann={gannAnalysis}
              patterns={detectedPatterns}
              customIndicators={customIndicators}
              candlesBySymbol={candlesBySymbol}
              recentTrades={wsRecentTrades}
              drawings={drawingsBySymbol[selectedSpec.symbol] ?? []}
              sessionStatus={activeSessionStatus}
              simPracticeMode={simPracticeMode}
              onToggleSimPractice={() => setSimPracticeMode((v) => !v)}
              onChangeDrawings={(next) =>
                setDrawingsBySymbol((prev) => {
                  const updated = { ...prev, [selectedSpec.symbol]: next };
                  persistDeskPrefs({
                    customSymbols,
                    chartOverlays,
                    alerts,
                    customIndicators,
                    drawingsBySymbol: updated,
                  });
                  return updated;
                })
              }
            />
          )}

          {section === 'quant' && (
            <QuantLabView
              spec={selectedSpec}
              timeframe={timeframe}
              candles={candles}
              trades={trades}
              equity={totalEquity}
              maxTrailingDrawdownPct={riskConfig.maxTrailingDrawdownPct}
              orderBook={orderBookDepth}
              orderBookLoading={orderBookLoading}
              onRefreshOrderBook={fetchOrderBookDepth}
              candlesBySymbol={candlesBySymbol}
              gann={gannAnalysis}
              patterns={detectedPatterns}
              scorecard={confluenceScorecard}
              aiConfig={aiConfig}
              aiVerdict={aiConfluenceVerdict}
              onAiVerdict={setAiConfluenceVerdict}
            />
          )}

          {section === 'gann' && (
            <GannStudioView
              spec={selectedSpec}
              candles={candles}
              params={activeVersion.params}
              trades={trades}
              openPositions={openPositions}
              overlays={chartOverlays}
              onToggleOverlay={handleToggleOverlay}
              gann={gannAnalysis}
              patterns={detectedPatterns}
              customIndicators={customIndicators}
              anchorIndex={gannAnchorIndex}
              anchorKind={gannAnchorKind}
              swingBars={gannSwingBars}
              onChangeAnchor={(nextIdx, kind) => {
                setGannAnchorIndex(nextIdx);
                if (kind) setGannAnchorKind(kind);
              }}
              onChangeSwingBars={setGannSwingBars}
            />
          )}

          {section === 'indicators' && (
            <IndicatorBuilderView
              candles={candles}
              symbol={selectedSpec.symbol}
              customIndicators={customIndicators}
              onSaveIndicators={handleSaveCustomIndicators}
              aiConfig={aiConfig}
            />
          )}

          {section === 'improve' && (
            <SelfImproveView
              activeVersion={activeVersion}
              versions={strategyVersions}
              reflections={reflections}
              riskConfig={riskConfig}
              tradesSinceLastAudit={tradesSinceLastAudit}
              runningAudit={runningAudit}
              auditError={auditError}
              onRunAudit={handleRunAudit}
              onApplyReflection={handleApplyReflection}
              onRollbackVersion={handleRollbackVersion}
              onUpdateRisk={handleUpdateRisk}
            />
          )}

          {section === 'brains' && (
            <AiBrainsView
              providers={aiProviders}
              aiConfig={aiConfig}
              loadingProviders={aiProvidersLoading}
              mcpStatus={mcpStatus}
              mcpLoading={mcpLoading}
              onRefreshMcp={fetchMcpStatus}
              onRefreshProviders={fetchAiProviders}
              onUpdateAiConfig={handleUpdateAiConfig}
              onTestProvider={handleTestAiProvider}
            />
          )}

          {section === 'brokers' && (
            <BrokersView
              brokers={brokers}
              onToggleConnect={(id) =>
                updateBroker(id, (b) => ({
                  ...b,
                  connected: !b.connected,
                  routingEnabled: !b.connected ? true : false,
                }))
              }
              onToggleRouting={(id) =>
                updateBroker(id, (b) => ({ ...b, routingEnabled: !b.routingEnabled }))
              }
              onToggleMode={(id) =>
                updateBroker(id, (b) => {
                  if (b.mode === 'paper') {
                    if (!b.liveSafetyUnlocked) {
                      showToast(
                        `Live mode locked for ${b.name}. Set ${b.id.toUpperCase()}_LIVE_ENABLED="true" in Settings > Secrets.`
                      );
                      return b;
                    }
                    return { ...b, mode: 'live' };
                  }
                  return { ...b, mode: 'paper' };
                })
              }
              onRefreshStatus={fetchBrokerStatus}
              onSyncAccount={handleSyncBrokerAccount}
            />
          )}

          {section === 'risk' && (
            <RiskGuardView
              riskConfig={riskConfig}
              totalEquity={totalEquity}
              dailyPnl={dailyPnl}
              trailingDrawdownPct={trailingDrawdownPct}
              consecutiveLosses={stats.consecutiveLosses}
              openPositions={openPositions}
              currentSpreadBps={orderBook.spreadBps}
              onUpdateRisk={handleUpdateRisk}
              onToggleKillSwitch={() => {
                if (!riskConfig.killSwitchActive) {
                  setAgentRunning(false);
                  handleUpdateRisk({ killSwitchActive: true });
                  handleFlattenAll('Risk Kill-Switch');
                } else {
                  handleUpdateRisk({ killSwitchActive: false });
                  setPeakTradingPnl(dailyPnl);
                  showToast('Kill-switch reset.');
                }
              }}
              onFlattenAll={() => handleFlattenAll('Manual Flatten')}
            />
          )}

          {section === 'backtester' && (
            <BacktesterView
              instruments={allInstruments}
              activeVersion={activeVersion}
              baselineVersion={baselineVersion}
              riskConfig={riskConfig}
              aiConfig={aiConfig}
              savedBacktests={savedBacktests}
              onSaveBacktest={handleSaveBacktest}
              onPromoteParams={(p, label, rationale, expectedImpact) =>
                promoteNewStrategyVersion(p, label, 'ai-backtest', 'Backtest Tuned', rationale, expectedImpact)
              }
              customIndicators={customIndicators}
            />
          )}

          {section === 'journal' && (
            <JournalView
              trades={trades}
              instruments={allInstruments}
              onDeleteTrade={handleDeleteTrade}
            />
          )}
        </main>
      </div>

      {/* Transient Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border border-slate-700 bg-[#161F30] text-xs font-medium text-white shadow-xl"
        >
          {toast}
        </div>
      )}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        instruments={allInstruments}
        onSelectSymbol={setSelectedSymbol}
        onNavigate={setSection}
      />
    </div>
  );
}
