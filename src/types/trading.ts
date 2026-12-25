export type AssetClass = 'stocks' | 'crypto' | 'futures' | 'prop';

export type NavSection =
  | 'desk'
  | 'improve'
  | 'brokers'
  | 'risk'
  | 'backtester'
  | 'journal';

export type Timeframe = '1m' | '5m' | '15m';

export interface StrategyParams {
  emaFast: number;
  emaSlow: number;
  rsiPeriod: number;
  rsiOversold: number;
  rsiOverbought: number;
  atrStopMult: number;
  atrTargetMult: number;
  volumeImbalanceMin: number;
  maxSpreadBps: number;
  cooldownBars: number;
}

export interface StrategyVersion {
  id: string;
  version: number;
  label: string;
  source: 'baseline' | 'ai-reflection' | 'ai-backtest' | 'manual';
  params: StrategyParams;
  regime: string;
  rationale: string;
  expectedImpact: string;
  winRateAtCreation: number;
  profitFactorAtCreation: number;
  createdAtIso: string;
  isActive: boolean;
}

export interface InstrumentSpec {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  brokerId: string;
  basePrice: number;
  tickSize: number;
  multiplier: number;
  commissionPerUnit: number;
  typicalSpreadBps: number;
  volatility: number;
  priceDecimals: number;
  unitLabel: string;
}

export interface Candle {
  time: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyRatio: number;
  emaFast: number;
  emaSlow: number;
  rsi: number;
  atr: number;
}

export interface BrokerProfile {
  id: string;
  name: string;
  assetClass: AssetClass;
  venue: string;
  mode: 'paper' | 'live';
  connected: boolean;
  serverConfigured: boolean;
  accountLabel: string;
  equity: number;
  maxLeverage: number;
  routingEnabled: boolean;
  latencyNote: string;
  propRules?: {
    profitTargetPct: number;
    dailyLossLimitPct: number;
    maxTrailingDrawdownPct: number;
    consistencyCapPct: number;
    minTradingDays: number;
    currentTradingDays: number;
    highestDaySharePct: number;
    newsLockoutEnabled: boolean;
  };
}

export interface RiskConfig {
  maxDailyLossPct: number;
  maxTrailingDrawdownPct: number;
  riskPerTradePct: number;
  maxOpenPositions: number;
  maxSpreadBps: number;
  maxConsecutiveLosses: number;
  newsBlackoutGuard: boolean;
  propConsistencyGuard: boolean;
  autoImproveEnabled: boolean;
  autoImproveIntervalTrades: number;
  killSwitchActive: boolean;
}

export interface OpenPosition {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  brokerId: string;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  currentPrice: number;
  stopPrice: number;
  targetPrice: number;
  unrealizedPnl: number;
  rMultiple: number;
  openedAt: number;
  openedAtIso: string;
  strategyVersion: number;
}

export interface TradeRecord {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  brokerId: string;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  rMultiple: number;
  fees: number;
  slippageBps: number;
  holdSeconds: number;
  exitReason: 'Target Hit' | 'Stop Loss' | 'Trailing Stop' | 'Manual Flatten' | 'Risk Kill-Switch' | 'Reversal';
  strategyVersion: number;
  closedAtIso: string;
}

export interface BacktestResult {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  timeframe: Timeframe;
  barsTested: number;
  startingCapital: number;
  endingCapital: number;
  netPnl: number;
  returnPct: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  profitFactor: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  maxConsecutiveLosses: number;
  totalFees: number;
  propRulePassed: boolean;
  propViolationReason: string | null;
  params: StrategyParams;
  equityCurve: { index: number; label: string; equity: number; drawdownPct: number }[];
  trades: TradeRecord[];
  createdAtIso: string;
}

export interface ReflectionReport {
  id: string;
  symbol: string;
  assetClass: AssetClass;
  regime: string;
  diagnosis: string;
  keyFindings: string[];
  riskAdjustment: string;
  proposedParams: StrategyParams;
  baseParams: StrategyParams;
  expectedImpact: string;
  confidence: number;
  applied: boolean;
  gatePassed?: boolean;
  gateSummary?: string;
  gateResult?: WalkForwardGateResult;
  createdAtIso: string;
}

export type FeedSource = 'live-ws' | 'live-coinbase' | 'live-binance' | 'live-yahoo' | 'simulated';

export interface WalkForwardWindowMetrics {
  trades: number;
  winRate: number;
  profitFactor: number;
  returnPct: number;
  expectancy: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  propRulePassed: boolean;
}

export interface WalkForwardCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface WalkForwardGateResult {
  passed: boolean;
  decision: 'Auto-Promoted' | 'Blocked by Gate';
  symbol: string;
  timeframe: Timeframe;
  feedSource: FeedSource;
  barsInSample: number;
  barsOutOfSample: number;
  inSampleCurrent: WalkForwardWindowMetrics;
  inSampleProposed: WalkForwardWindowMetrics;
  outOfSampleCurrent: WalkForwardWindowMetrics;
  outOfSampleProposed: WalkForwardWindowMetrics;
  checks: WalkForwardCheck[];
  summary: string;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
}

export interface SignalReview {
  stance: 'Execute Long' | 'Execute Short' | 'Stand Aside';
  summary: string;
  invalidationNote: string;
  symbol: string;
  createdAtIso: string;
}
