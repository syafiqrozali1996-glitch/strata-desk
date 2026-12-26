export type AssetClass = 'stocks' | 'crypto' | 'futures' | 'prop';

export type NavSection =
  | 'desk'
  | 'quant'
  | 'gann'
  | 'indicators'
  | 'improve'
  | 'brains'
  | 'brokers'
  | 'risk'
  | 'backtester'
  | 'journal';

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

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

export type MarketRegion =
  | 'us_cme'
  | 'crypto'
  | 'malaysia'
  | 'korea'
  | 'china'
  | 'jp_hk_sg'
  | 'apac_other';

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
  isCustom?: boolean;
  region?: MarketRegion;
  exchange?: string;
  currency?: string;
  feedHint?: 'live-ws' | 'live-yahoo' | 'tv-webhook' | 'byo-l2' | 'proxy';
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
  liveSafetyUnlocked?: boolean;
  executionSupported?: boolean;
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
  autoBreakevenAt1R?: boolean;
  atrTrailingEnabled?: boolean;
  partialTakeProfitAt15R?: boolean;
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
  initialRiskDist?: number;
  unrealizedPnl: number;
  rMultiple: number;
  openedAt: number;
  openedAtIso: string;
  strategyVersion: number;
  breakevenMoved?: boolean;
  trailingActive?: boolean;
  scaledOut?: boolean;
  externalOrderId?: string;
  executionVenue?: 'local-sim' | 'alpaca-paper' | 'alpaca-live' | 'binance-testnet' | 'binance-live';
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
  exitReason:
    | 'Target Hit'
    | 'Stop Loss'
    | 'Trailing Stop'
    | 'Breakeven Stop'
    | 'Partial Scale-Out'
    | 'Manual Flatten'
    | 'Risk Kill-Switch'
    | 'Reversal'
    | 'End of Test';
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
  candlesUsed?: Candle[];
  ambiguousBarsCount?: number;
  openAtEndClosed?: boolean;
  actualMaxRiskDollars?: number;
  feedSource?: FeedSource;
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
  consensusStatus?: AiConsensusStatus;
  agreementRatio?: AiAgreementRatio;
  dissentSummary?: string;
  providerSummary?: string;
  votes?: AiVoteRecord[];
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
  consensusStatus?: AiConsensusStatus;
  agreementRatio?: AiAgreementRatio;
  dissentSummary?: string;
  providerSummary?: string;
  votes?: AiVoteRecord[];
  createdAtIso: string;
}

export type AiProviderId =
  | 'free-quant'
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'qwen'
  | 'xai'
  | 'groq'
  | 'mistral'
  | 'custom';

export type AiProtocol = 'builtin-free' | 'gemini' | 'anthropic' | 'openai-compatible';

export type AiMode = 'single' | 'consensus';

export type AiQuorumRule = 'majority' | 'unanimous' | 'min_two';

export type AiTieBreaker = 'stand_aside' | 'primary';

export type AiConsensusStatus = 'aligned' | 'split' | 'quorum_not_met' | 'single';

export type AiVoteStatus = 'ok' | 'error' | 'timeout' | 'unconfigured';

export interface AiProviderDescriptor {
  id: AiProviderId;
  name: string;
  vendor: string;
  protocol: AiProtocol;
  secretEnvVars: string[];
  urlEnvVar?: string;
  defaultModel: string;
  suggestedModels: string[];
  freeModels?: string[];
  configured: boolean;
  isFree?: boolean;
  requiresKey?: boolean;
  supportsDiscovery?: boolean;
  tierNote?: string;
  requiresUrl?: boolean;
  urlConfigured?: boolean;
  urlIssue?: string | null;
  note: string;
}

export interface AiModelDiscoveryResult {
  ok: boolean;
  providerId: AiProviderId;
  models: string[];
  freeModels: string[];
  source: string;
  error?: string;
}

export interface AiBrainConfig {
  mode: AiMode;
  primaryProviderId: AiProviderId;
  enabledPanelIds: AiProviderId[];
  modelOverrides: Partial<Record<AiProviderId, string>>;
  quorumRule: AiQuorumRule;
  timeoutMs: number;
  tieBreaker: AiTieBreaker;
}

export interface AiProviderTestResult {
  ok: boolean;
  providerId: AiProviderId;
  modelId: string;
  latencyMs: number;
  note?: string;
  error?: string;
}

export interface AiAgreementRatio {
  aligned: number;
  responded: number;
  requested: number;
}

export interface AiVoteRecord {
  providerId: AiProviderId;
  providerName: string;
  modelId: string;
  status: AiVoteStatus;
  latencyMs: number;
  stance?: string;
  summary: string;
  detail?: string;
  errorMessage?: string;
  confidence?: number;
  proposedParams?: StrategyParams;
  warnings?: string[];
}

export interface OptimizeRecommendation {
  rationale: string;
  expectedImpact: string;
  warnings: string[];
  proposedParams: StrategyParams;
  consensusStatus?: AiConsensusStatus;
  agreementRatio?: AiAgreementRatio;
  dissentSummary?: string;
  providerSummary?: string;
  votes?: AiVoteRecord[];
}

export interface McpToolInfo {
  name: string;
  description: string;
  readOnly: boolean;
  parameters: string[];
}

export interface McpStatusInfo {
  enabled: boolean;
  endpointPath: string;
  protocolVersion: string;
  tokenConfigured: boolean;
  authRequired: boolean;
  mode: 'read-only-paper';
  liveBrokerHold: boolean;
  lastSyncedAt: string | null;
  syncedSymbol: string | null;
  syncedStrategyVersion: number | null;
  tools: McpToolInfo[];
}

export interface ChartOverlays {
  vwap: boolean;
  volume: boolean;
  sessionHL: boolean;
  bollinger: boolean;
  supportResistance: boolean;
  anchoredVwap?: boolean;
  keltner?: boolean;
  linReg?: boolean;
  hma?: boolean;
  donchian?: boolean;
  pivots?: boolean;
  supertrend?: boolean;
  ichimoku?: boolean;
  macd?: boolean;
  cvd?: boolean;
  adx?: boolean;
  gannFan?: boolean;
  gannSq9?: boolean;
  gannBox?: boolean;
  gannSwing?: boolean;
  patterns?: boolean;
  smc?: boolean;
}

export type AlertRuleKind = 'price-above' | 'price-below' | 'mtf-bull' | 'mtf-bear';

export interface DeskAlertRule {
  id: string;
  symbol: string;
  kind: AlertRuleKind;
  targetPrice?: number;
  enabled: boolean;
  soundEnabled: boolean;
  triggeredAtIso?: string;
  createdAtIso: string;
}

export interface CustomIndicatorDef {
  id: string;
  name: string;
  shortCode: string;
  expression: string;
  placement: 'overlay' | 'subpane';
  color: string;
  enabled: boolean;
  showInScanner?: boolean;
  entryRule?: string;
  exitRule?: string;
  description?: string;
  createdAtIso: string;
}

export interface DeskPrefs {
  customSymbols: InstrumentSpec[];
  chartOverlays: ChartOverlays;
  alerts: DeskAlertRule[];
  customIndicators?: CustomIndicatorDef[];
  drawingsBySymbol?: Record<string, ChartDrawing[]>;
}

export interface OrderBookDepthSnapshot {
  symbol: string;
  source: 'live-coinbase-l2' | 'simulated-l2';
  depthTier: 'L2' | 'Simulated L2';
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  spreadBps: number;
  midPrice: number;
  microprice: number;
  imbalanceRatio: number;
  bidWallPrice: number | null;
  askWallPrice: number | null;
  note: string;
  timestampMs: number;
}

export interface QuantRegimeMetrics {
  hurst: number;
  hurstRegime: 'Trending' | 'Random Walk' | 'Mean-Reverting';
  zScore: number;
  ouHalfLifeBars: number | null;
  kalmanPrice: number;
  kalmanVelocity: number;
  shannonEntropy: number;
  efficiencyRatio: number;
  varianceRatio: number;
  fractalDimension: number;
  realizedVolAnnualPct: number;
  volConePct20: number;
  volConePct60: number;
  volConePct120: number;
  fftDominantPeriod: number;
  fftConfidence: number;
  kellyFullPct: number;
  kellyHalfPct: number;
  kellyQuarterPct: number;
  riskOfRuinPct: number;
}

export interface GannAngleLine {
  label: string;
  ratio: number;
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
}

export interface GannSq9Level {
  degree: number;
  price: number;
  kind: 'support' | 'resistance';
}

export interface GannSwingPoint {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

export interface GannAnalysis {
  anchorIndex: number;
  anchorPrice: number;
  anchorKind: 'high' | 'low';
  unitSlopePerBar: number;
  fanLines: GannAngleLine[];
  sq9Levels: GannSq9Level[];
  box: {
    startIndex: number;
    endIndex: number;
    lowPrice: number;
    highPrice: number;
  };
  timeCycles: Array<{ offsetBars: number; targetIndex: number; label: string }>;
  swingPoints: GannSwingPoint[];
}

export interface DetectedPattern {
  id: string;
  category: 'chart' | 'harmonic' | 'candlestick' | 'smc';
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  startIndex: number;
  endIndex: number;
  triggerPrice?: number;
  invalidationPrice?: number;
  targetPrice?: number;
  zoneLow?: number;
  zoneHigh?: number;
  points?: Array<{ index: number; price: number; label?: string }>;
  detail: string;
}

export interface ConfluencePillarScore {
  pillar: 'Indicators & Orderflow' | 'Quant & Math' | 'Gann Geometry' | 'Patterns & SMC';
  score: number;
  weight: number;
  summary: string;
}

export interface ConfluenceScorecard {
  symbol: string;
  totalScore: number;
  bias: 'Strong Bull' | 'Bull Lean' | 'Neutral' | 'Bear Lean' | 'Strong Bear';
  pillars: ConfluencePillarScore[];
  traps: string[];
  updatedAtIso: string;
}

export interface ConfluenceAiVerdict {
  stance: 'Execute Long' | 'Execute Short' | 'Stand Aside';
  summary: string;
  trapWarning: string;
  consensusStatus?: AiConsensusStatus;
  agreementRatio?: AiAgreementRatio;
  dissentSummary?: string;
  providerSummary?: string;
  votes?: AiVoteRecord[];
  createdAtIso: string;
}

export interface CryptoTradePrint {
  id: string;
  symbol: string;
  price: number;
  size: number;
  side: 'buy' | 'sell';
  timeMs: number;
}

export type ChartDrawingTool =
  | 'cursor'
  | 'dot'
  | 'arrow-cursor'
  | 'eraser'
  | 'trendline'
  | 'ray'
  | 'info-line'
  | 'extended-line'
  | 'trend-angle'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'cross-line'
  | 'regression-trend'
  | 'parallel-channel'
  | 'disjoint-channel'
  | 'flat-channel'
  | 'pitchfork'
  | 'schiff-fork'
  | 'mod-schiff-fork'
  | 'fib'
  | 'fib-ext'
  | 'fib-channel'
  | 'fib-timezone'
  | 'fib-fan'
  | 'gann-box-draw'
  | 'gann-fan-draw'
  | 'gann-sq-draw'
  | 'xabcd'
  | 'cypher-draw'
  | 'hs-draw'
  | 'abcd-draw'
  | 'elliott-impulse'
  | 'elliott-abc'
  | 'rr-long'
  | 'rr-short'
  | 'price-range'
  | 'date-range'
  | 'date-price-range'
  | 'bars-pattern'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'arc'
  | 'brush'
  | 'highlighter'
  | 'text-note'
  | 'callout'
  | 'price-label'
  | 'anchored-note'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-marker'
  | 'flag-mark';

export interface ChartDrawingPoint {
  timeMs: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  symbol: string;
  tool: Exclude<ChartDrawingTool, 'cursor' | 'dot'>;
  points: ChartDrawingPoint[];
  /** Optional explicit SL/TP prices for Risk/Reward measurement boxes */
  stopPrice?: number;
  targetPrice?: number;
  color?: string;
  strokeWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  fillOpacity?: number;
  locked?: boolean;
  hidden?: boolean;
  label?: string;
  text?: string;
  createdAtIso: string;
}

export interface DataHubConnectorStatus {
  id: string;
  name: string;
  category: 'crypto-l2-free' | 'byo-l2' | 'futures-broker' | 'webhook';
  tier: 'Free Public' | 'BYO Subscription' | 'Webhook';
  depthLevel: 'L2/L3' | 'L2' | 'L1 + Alerts';
  markets: string;
  secretEnvVars: string[];
  configured: boolean;
  requiresKey: boolean;
  note: string;
}

export interface TradingViewWebhookEvent {
  id: string;
  symbol: string;
  action: 'buy' | 'sell' | 'flat' | 'alert';
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  timeframe?: string;
  strategy?: string;
  message?: string;
  receivedAtIso: string;
}

