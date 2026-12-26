import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BookOpen,
  FlaskConical,
  LogOut,
  Menu,
  Network,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import {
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
  saveBacktestDoc,
  saveBrokerStateDoc,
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
import { formatCurrency } from './lib/formatters';
import type {
  BacktestResult,
  BrokerProfile,
  Candle,
  FeedSource,
  NavSection,
  OpenPosition,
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
import { SelfImproveView } from './components/SelfImproveView';
import { BrokersView } from './components/BrokersView';
import { RiskGuardView } from './components/RiskGuardView';
import { BacktesterView } from './components/BacktesterView';
import { JournalView } from './components/JournalView';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'desk', label: 'Live Desk', icon: Activity },
  { id: 'improve', label: 'Self-Improve', icon: Sparkles },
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

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [guestMode, setGuestMode] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [section, setSection] = useState<NavSection>('desk');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('NQ1!');
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');

  const [brokers, setBrokers] = useState<BrokerProfile[]>(INITIAL_BROKERS);
  const [riskConfig, setRiskConfig] = useState<RiskConfig>(INITIAL_RISK_CONFIG);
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
  const [peakEquity, setPeakEquity] = useState(400370);

  const riskSaveTimerRef = useRef<number | null>(null);
  const lastPriceBySymbolRef = useRef<Record<string, number>>({});

  const activeVersion = useMemo(
    () => strategyVersions.find((v) => v.isActive) ?? strategyVersions[strategyVersions.length - 1],
    [strategyVersions]
  );
  const baselineVersion = useMemo(
    () => strategyVersions[0] ?? INITIAL_STRATEGY_VERSIONS[0],
    [strategyVersions]
  );
  const selectedSpec = useMemo(
    () => INSTRUMENTS.find((i) => i.symbol === selectedSymbol) ?? INSTRUMENTS[0],
    [selectedSymbol]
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
        brokers?: Record<string, { serverConfigured?: boolean }>;
      };
      if (json.brokers) {
        setBrokers((prev) =>
          prev.map((b) => ({
            ...b,
            serverConfigured: Boolean(json.brokers?.[b.id]?.serverConfigured),
          }))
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

  // Load Firestore workspace once authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    setWorkspaceLoading(true);
    loadUserWorkspace(user.uid)
      .then((ws) => {
        if (cancelled) return;
        if (ws.riskConfig) setRiskConfig(ws.riskConfig);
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
  const { connected: wsConnected, lastTick: wsTick } = useCryptoSocket(
    selectedSpec.symbol,
    isCryptoSelected
  );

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

  useEffect(() => {
    if (totalEquity > peakEquity) {
      setPeakEquity(totalEquity);
    }
  }, [totalEquity, peakEquity]);

  const trailingDrawdownPct = useMemo(() => {
    if (peakEquity <= 0) return 0;
    return Math.max(0, ((peakEquity - totalEquity) / peakEquity) * 100);
  }, [peakEquity, totalEquity]);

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
        const spec = INSTRUMENTS.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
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
    [recordClosedTrade]
  );

  const handleFlattenAll = useCallback(
    (reason: TradeRecord['exitReason'] = 'Manual Flatten') => {
      setOpenPositions((prev) => {
        for (const pos of prev) {
          const spec = INSTRUMENTS.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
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
      showToast(reason === 'Risk Kill-Switch' ? 'Kill-switch engaged — all positions flattened.' : 'All open positions flattened.');
    },
    [recordClosedTrade, showToast]
  );

  const handlePlaceOrder = useCallback(
    (side: 'long' | 'short', autoTriggered = false) => {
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

      const entryPrice = bar.close;
      const stopDist = Math.max(selectedSpec.tickSize * 6, bar.atr * activeVersion.params.atrStopMult);
      const targetDist = Math.max(selectedSpec.tickSize * 10, bar.atr * activeVersion.params.atrTargetMult);
      const riskDollars = Math.max(100, totalEquity * (riskConfig.riskPerTradePct / 100) * 0.25);
      const perUnitRisk = Math.max(selectedSpec.tickSize * selectedSpec.multiplier, stopDist * selectedSpec.multiplier);
      const rawQty = riskDollars / perUnitRisk;
      const qty =
        selectedSpec.assetClass === 'crypto'
          ? Math.max(0.01, Number(Math.min(1.5, rawQty).toFixed(3)))
          : Math.max(1, Math.min(selectedSpec.assetClass === 'futures' || selectedSpec.assetClass === 'prop' ? 3 : 80, Math.round(rawQty)));

      const pos: OpenPosition = {
        id: `pos-${Date.now()}-${Math.floor(Math.random() * 999)}`,
        symbol: selectedSpec.symbol,
        assetClass: selectedSpec.assetClass,
        brokerId: selectedSpec.brokerId,
        side,
        qty,
        entryPrice,
        currentPrice: entryPrice,
        stopPrice: Number((side === 'long' ? entryPrice - stopDist : entryPrice + stopDist).toFixed(selectedSpec.priceDecimals)),
        targetPrice: Number((side === 'long' ? entryPrice + targetDist : entryPrice - targetDist).toFixed(selectedSpec.priceDecimals)),
        unrealizedPnl: 0,
        rMultiple: 0,
        openedAt: Date.now(),
        openedAtIso: new Date().toISOString(),
        strategyVersion: activeVersion.version,
      };
      setOpenPositions((prev) => [pos, ...prev]);
      if (!autoTriggered) {
        showToast(`Opened ${side.toUpperCase()} ${qty} ${selectedSpec.symbol} (paper).`);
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
      // Only simulate candle stepping when live Coinbase WebSocket ticks aren't streaming the active pair
      if (!(wsConnected && selectedSpec.assetClass === 'crypto')) {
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
        const updated = prev
          .map((pos) => {
            const spec = INSTRUMENTS.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
            const marketPx =
              pos.symbol === selectedSpec.symbol && lastPriceBySymbolRef.current[pos.symbol]
                ? lastPriceBySymbolRef.current[pos.symbol]
                : Number(
                    (pos.currentPrice * (1 + (Math.random() - 0.495) * spec.volatility * 0.55)).toFixed(
                      spec.priceDecimals
                    )
                  );
            const rawPnl =
              pos.side === 'long'
                ? (marketPx - pos.entryPrice) * pos.qty * spec.multiplier
                : (pos.entryPrice - marketPx) * pos.qty * spec.multiplier;
            const riskDist = Math.abs(pos.entryPrice - pos.stopPrice) * pos.qty * spec.multiplier;
            const rMultiple = riskDist > 0 ? Number((rawPnl / riskDist).toFixed(2)) : 0;

            const nextPos: OpenPosition = {
              ...pos,
              currentPrice: marketPx,
              unrealizedPnl: Number(rawPnl.toFixed(2)),
              rMultiple,
            };

            if (pos.side === 'long') {
              if (marketPx <= pos.stopPrice) exits.push({ pos: nextPos, reason: 'Stop Loss' });
              else if (marketPx >= pos.targetPrice) exits.push({ pos: nextPos, reason: 'Target Hit' });
            } else {
              if (marketPx >= pos.stopPrice) exits.push({ pos: nextPos, reason: 'Stop Loss' });
              else if (marketPx <= pos.targetPrice) exits.push({ pos: nextPos, reason: 'Target Hit' });
            }
            return nextPos;
          })
          .filter((p) => !exits.some((e) => e.pos.id === p.id));

        if (exits.length > 0) {
          for (const { pos, reason } of exits) {
            const spec = INSTRUMENTS.find((i) => i.symbol === pos.symbol) ?? INSTRUMENTS[0];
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
  }, [selectedSpec, activeVersion.params, liveAnchors, wsConnected, recordClosedTrade]);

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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuditError(data.error || 'Gemini reflection audit failed.');
        return;
      }

      // Run mandatory 60/40 walk-forward backtest gate before promoting any AI mutation
      const gateResult = runWalkForwardGate({
        spec: selectedSpec,
        timeframe,
        feedSource: wsConnected && selectedSpec.assetClass === 'crypto' ? 'live-ws' : feedSource,
        currentParams: activeVersion.params,
        proposedParams: data.proposedParams,
        startingCapital: Math.max(25000, Math.round(totalEquity / 4)),
        riskPerTradePct: riskConfig.riskPerTradePct,
        slippageBps: Math.max(0.8, stats.avgSlippageBps),
        propMaxDailyLossPct: riskConfig.maxDailyLossPct,
        propMaxTrailingDDPct: riskConfig.maxTrailingDrawdownPct,
        externalCandles: candles,
      });

      const autoPromote = Boolean(riskConfig.autoImproveEnabled && gateResult.passed);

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
        gatePassed: gateResult.passed,
        gateSummary: gateResult.summary,
        gateResult,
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
      } else if (!gateResult.passed) {
        showToast('Walk-forward gate blocked AI mutation — current strategy kept active.');
      } else {
        showToast('Walk-forward gate passed. Ready to promote in Self-Improve.');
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
    <div className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] flex">
      {/* Desktop Sidebar */}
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

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0D131F] border-r border-slate-800 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-semibold text-white">Strata Desk</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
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
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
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
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-800/80 bg-[#0B0F17]/95 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-slate-400 hover:text-white"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap truncate">
              <span className="text-slate-500 hidden sm:inline">Strata Desk</span>
              <span className="text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-white truncate">{sectionLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
              {formatCurrency(totalEquity)} ·{' '}
              <span className={dailyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatCurrency(dailyPnl, true)}
              </span>
            </span>
            <button
              onClick={() => handleFlattenAll('Manual Flatten')}
              disabled={openPositions.length === 0}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700/90 bg-[#111827] text-slate-200 hover:border-red-500/50 hover:text-red-200 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Flatten all
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1480px] w-full mx-auto">
          {workspaceLoading && (
            <div className="mb-4 text-xs text-slate-400">Syncing saved desk state...</div>
          )}

          {section === 'desk' && (
            <LiveDeskView
              instruments={INSTRUMENTS}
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
                updateBroker(id, (b) => ({
                  ...b,
                  mode: b.mode === 'paper' && b.serverConfigured ? 'live' : 'paper',
                }))
              }
              onRefreshStatus={fetchBrokerStatus}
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
                  setPeakEquity(totalEquity);
                  showToast('Kill-switch reset.');
                }
              }}
              onFlattenAll={() => handleFlattenAll('Manual Flatten')}
            />
          )}

          {section === 'backtester' && (
            <BacktesterView
              instruments={INSTRUMENTS}
              activeVersion={activeVersion}
              baselineVersion={baselineVersion}
              riskConfig={riskConfig}
              savedBacktests={savedBacktests}
              onSaveBacktest={handleSaveBacktest}
              onPromoteParams={(p, label, rationale, expectedImpact) =>
                promoteNewStrategyVersion(p, label, 'ai-backtest', 'Backtest Tuned', rationale, expectedImpact)
              }
            />
          )}

          {section === 'journal' && (
            <JournalView
              trades={trades}
              instruments={INSTRUMENTS}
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
    </div>
  );
}
