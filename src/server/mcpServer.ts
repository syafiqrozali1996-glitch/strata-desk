import crypto from 'crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { INITIAL_STRATEGY_PARAMS, INSTRUMENTS } from '../lib/constants.js';
import { computeQuantRegime } from '../lib/quantMath.js';
import { computeGannAnalysis } from '../lib/gannEngine.js';
import { detectAllPatterns } from '../lib/patternEngine.js';
import type { Candle, McpStatusInfo, McpToolInfo } from '../types/trading';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export const MCP_TOOLS: McpToolInfo[] = [
  {
    name: 'get_market_quotes',
    description: 'Fetch live crypto spot quotes (Coinbase) plus latest prices synced from the active Strata Desk session.',
    readOnly: true,
    parameters: ['symbols?'],
  },
  {
    name: 'get_market_candles',
    description: 'Retrieve real intraday OHLCV candles for crypto (Coinbase/Binance) or equities, futures, and FX (Yahoo Finance).',
    readOnly: true,
    parameters: ['symbol', 'timeframe?', 'limit?'],
  },
  {
    name: 'get_order_book',
    description: 'Fetch live Level-2 order book bids, asks, spread (bps), and depth imbalance for crypto pairs or the synced desk symbol.',
    readOnly: true,
    parameters: ['symbol?'],
  },
  {
    name: 'get_strategy_parameters',
    description: 'Inspect the active strategy version, bounded scalping parameters, risk guard limits, and live-mode hold status.',
    readOnly: true,
    parameters: [],
  },
  {
    name: 'get_mtf_scanner',
    description: 'Read 5m/15m multi-timeframe trend confirmation signals and RSI values across tracked instruments from the desk scanner.',
    readOnly: true,
    parameters: ['onlyConfirmed?'],
  },
  {
    name: 'get_desk_status',
    description: 'Check broker configuration flags (no secrets), AI readiness, paper position count, and live broker safety hold status.',
    readOnly: true,
    parameters: [],
  },
  {
    name: 'get_custom_indicators',
    description: 'List saved read-only custom indicator formulas, placements, scanner flags, and active confluence summary from the desk session.',
    readOnly: true,
    parameters: [],
  },
  {
    name: 'get_quant_regime',
    description: 'Compute live Hurst exponent, rolling Z-score, OU half-life, Kalman velocity, Shannon entropy, variance ratio, FDI, and FFT dominant cycle for a symbol.',
    readOnly: true,
    parameters: ['symbol', 'timeframe?'],
  },
  {
    name: 'get_gann_levels',
    description: 'Compute W.D. Gann ATR-scaled 1x1 fan angles, Square of Nine S/R degrees, time-price box, and swing pivots for a symbol.',
    readOnly: true,
    parameters: ['symbol', 'timeframe?'],
  },
  {
    name: 'get_detected_patterns',
    description: 'Run automated chart, harmonic, candlestick, and SMC FVG/Order Block detection on live OHLCV bars for a symbol.',
    readOnly: true,
    parameters: ['symbol', 'timeframe?'],
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'strata://strategy/active',
    name: 'Active Strategy Parameters',
    description: 'Current versioned scalping parameters and risk limits.',
    mimeType: 'application/json',
  },
  {
    uri: 'strata://market/instruments',
    name: 'Tracked Instruments',
    description: 'Specifications for stocks, crypto, futures, and prop instruments supported by Strata Desk.',
    mimeType: 'application/json',
  },
  {
    uri: 'strata://desk/status',
    name: 'Desk Status & Safety Locks',
    description: 'Read-only summary of broker readiness, AI brain availability, and live-mode hold status.',
    mimeType: 'application/json',
  },
];

const ORDER_BOOK_LEVEL_SCHEMA = z.object({
  price: z.number().finite(),
  size: z.number().finite().nonnegative(),
  total: z.number().finite().nonnegative(),
});

const STRATEGY_PARAMS_SCHEMA = z.object({
  emaFast: z.number().min(3).max(50),
  emaSlow: z.number().min(10).max(200),
  rsiPeriod: z.number().min(5).max(30),
  rsiOversold: z.number().min(10).max(45),
  rsiOverbought: z.number().min(55).max(90),
  atrStopMult: z.number().min(0.5).max(5),
  atrTargetMult: z.number().min(0.8).max(8),
  volumeImbalanceMin: z.number().min(1.0).max(4.0),
  maxSpreadBps: z.number().min(0.5).max(40),
  cooldownBars: z.number().min(0).max(25),
});

export const MCP_SYNC_SCHEMA = z.object({
  selectedSymbol: z.string().trim().min(1).max(24),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']),
  feedSource: z.string().max(32),
  strategyVersion: z.number().int().min(1).max(10000),
  strategyLabel: z.string().max(120),
  strategyRegime: z.string().max(80),
  params: STRATEGY_PARAMS_SCHEMA,
  riskSummary: z.object({
    maxDailyLossPct: z.number(),
    maxTrailingDrawdownPct: z.number(),
    riskPerTradePct: z.number(),
    maxOpenPositions: z.number(),
    maxSpreadBps: z.number(),
    killSwitchActive: z.boolean(),
    autoBreakevenAt1R: z.boolean().optional(),
    atrTrailingEnabled: z.boolean().optional(),
    partialTakeProfitAt15R: z.boolean().optional(),
  }),
  openPositionsCount: z.number().int().min(0).max(200),
  dailyPnl: z.number().finite(),
  totalEquity: z.number().finite().nonnegative(),
  orderBook: z
    .object({
      symbol: z.string().max(24),
      spreadBps: z.number().finite().nonnegative(),
      bids: z.array(ORDER_BOOK_LEVEL_SCHEMA).max(20),
      asks: z.array(ORDER_BOOK_LEVEL_SCHEMA).max(20),
    })
    .optional(),
  scannerRows: z
    .array(
      z.object({
        symbol: z.string().max(24),
        price: z.number().finite(),
        direction: z.enum(['long', 'short', 'neutral']),
        mtfAlignment: z.string().max(32),
        mtfConfirmed: z.boolean(),
        tf5mTrend: z.string().max(16),
        tf5mRsi: z.number().finite(),
        tf15mTrend: z.string().max(16),
        tf15mRsi: z.number().finite(),
        volumeImbalance: z.number().finite(),
      })
    )
    .max(30)
    .optional(),
  customIndicators: z
    .array(
      z.object({
        id: z.string().max(64),
        name: z.string().max(80),
        shortCode: z.string().max(16),
        expression: z.string().max(320),
        placement: z.enum(['overlay', 'subpane']),
        enabled: z.boolean(),
        showInScanner: z.boolean().optional(),
        entryRule: z.string().max(200).optional(),
        exitRule: z.string().max(200).optional(),
      })
    )
    .max(25)
    .optional(),
  confluenceSummary: z
    .object({
      symbol: z.string().max(24),
      totalScore: z.number().finite(),
      bias: z.string().max(32),
      traps: z.array(z.string().max(220)).max(6),
    })
    .optional(),
});

type DeskSnapshot = z.infer<typeof MCP_SYNC_SCHEMA> & { syncedAtIso: string };

let latestSnapshot: DeskSnapshot | null = null;

export function updateMcpDeskSnapshot(payload: z.infer<typeof MCP_SYNC_SCHEMA>): void {
  latestSnapshot = {
    ...payload,
    syncedAtIso: new Date().toISOString(),
  };
}

export function isMcpTokenConfigured(): boolean {
  const tok = process.env.STRATA_MCP_TOKEN?.trim();
  return Boolean(tok && tok.length >= 12);
}

export function getMcpStatus(): McpStatusInfo {
  const configured = isMcpTokenConfigured();
  return {
    enabled: configured,
    endpointPath: '/api/mcp',
    protocolVersion: MCP_PROTOCOL_VERSION,
    tokenConfigured: configured,
    authRequired: true,
    mode: 'read-only-paper',
    liveBrokerHold: true,
    lastSyncedAt: latestSnapshot?.syncedAtIso ?? null,
    syncedSymbol: latestSnapshot?.selectedSymbol ?? null,
    syncedStrategyVersion: latestSnapshot?.strategyVersion ?? null,
    tools: MCP_TOOLS,
  };
}

function timingSafeTokenMatch(expected: string, candidate: string): boolean {
  const a = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const b = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function verifyMcpAuth(req: Request, res: Response): boolean {
  const expected = process.env.STRATA_MCP_TOKEN?.trim();
  if (!expected || expected.length < 12) {
    res.status(503).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32001,
        message: 'MCP endpoint is disabled until STRATA_MCP_TOKEN (12+ chars) is set in Settings > Secrets.',
      },
    });
    return false;
  }
  const provided = extractBearerToken(req);
  if (!provided || !timingSafeTokenMatch(expected, provided)) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="Strata Desk MCP"');
    res.status(401).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32002,
        message: 'Unauthorized. Provide Authorization: Bearer <STRATA_MCP_TOKEN>.',
      },
    });
    return false;
  }
  return true;
}

export async function fetchCoinbaseOrderBook(pair: string): Promise<{
  symbol: string;
  source: 'live-coinbase-l2';
  spreadBps: number;
  bids: { price: number; size: number; total: number }[];
  asks: { price: number; size: number; total: number }[];
} | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://api.exchange.coinbase.com/products/${pair}/book?level=2`, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'StrataDesk-MCP/1.0' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      bids?: Array<[string, string, number]>;
      asks?: Array<[string, string, number]>;
    };
    const rawBids = (json.bids || []).slice(0, 10);
    const rawAsks = (json.asks || []).slice(0, 10);
    if (rawBids.length === 0 || rawAsks.length === 0) return null;

    let bidTotal = 0;
    const bids = rawBids.map(([p, s]) => {
      const price = Number(p);
      const size = Number(s);
      bidTotal += size;
      return { price, size: Number(size.toFixed(4)), total: Number(bidTotal.toFixed(4)) };
    });

    let askTotal = 0;
    const asks = rawAsks.map(([p, s]) => {
      const price = Number(p);
      const size = Number(s);
      askTotal += size;
      return { price, size: Number(size.toFixed(4)), total: Number(askTotal.toFixed(4)) };
    });

    const bestBid = bids[0].price;
    const bestAsk = asks[0].price;
    const mid = (bestBid + bestAsk) / 2;
    const spreadBps = mid > 0 ? Number((((bestAsk - bestBid) / mid) * 10000).toFixed(2)) : 0;

    return { symbol: pair, source: 'live-coinbase-l2', spreadBps, bids, asks };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export interface McpRuntimeDeps {
  getQuotes: () => Promise<{ timestamp: number; liveCryptoFeed: boolean; quotes: Record<string, number> }>;
  getCandles: (symbol: string, timeframe: '1m' | '5m' | '15m' | '1h' | '4h' | '1d', limit: number) => Promise<{
    symbol: string;
    timeframe: '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
    source: string;
    candles: Array<{
      time: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      buyRatio: number;
    }>;
  }>;
  getBrokerFlags: () => Record<string, { serverConfigured: boolean; liveSafetyUnlocked: boolean; executionSupported: boolean }>;
  getAiReadyCount: () => { ready: number; total: number };
}

function buildStrategyResponse() {
  return {
    liveBrokerHold: true,
    mode: 'read-only-paper',
    source: latestSnapshot ? 'desk-synced' : 'default-baseline',
    syncedAtIso: latestSnapshot?.syncedAtIso ?? null,
    selectedSymbol: latestSnapshot?.selectedSymbol ?? 'NQ1!',
    timeframe: latestSnapshot?.timeframe ?? '1m',
    feedSource: latestSnapshot?.feedSource ?? 'simulated',
    strategyVersion: latestSnapshot?.strategyVersion ?? 1,
    strategyLabel: latestSnapshot?.strategyLabel ?? 'Momentum Micro-Pullback v1',
    strategyRegime: latestSnapshot?.strategyRegime ?? 'Balanced Intraday',
    params: latestSnapshot?.params ?? INITIAL_STRATEGY_PARAMS,
    riskSummary: latestSnapshot?.riskSummary ?? {
      maxDailyLossPct: 2.5,
      maxTrailingDrawdownPct: 6.0,
      riskPerTradePct: 0.45,
      maxOpenPositions: 4,
      maxSpreadBps: 9.0,
      killSwitchActive: false,
      autoBreakevenAt1R: true,
      atrTrailingEnabled: true,
      partialTakeProfitAt15R: true,
    },
  };
}

function buildDeskStatusResponse(deps: McpRuntimeDeps) {
  const ai = deps.getAiReadyCount();
  return {
    app: 'Strata Desk',
    mcpProtocolVersion: MCP_PROTOCOL_VERSION,
    mode: 'read-only-paper',
    liveBrokerHold: true,
    lastSyncedAt: latestSnapshot?.syncedAtIso ?? null,
    activeSymbol: latestSnapshot?.selectedSymbol ?? null,
    timeframe: latestSnapshot?.timeframe ?? null,
    openPositionsCount: latestSnapshot?.openPositionsCount ?? 0,
    totalEquity: latestSnapshot?.totalEquity ?? null,
    dailyPnl: latestSnapshot?.dailyPnl ?? null,
    aiBrains: ai,
    brokers: deps.getBrokerFlags(),
  };
}

async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  deps: McpRuntimeDeps
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  if (name === 'get_market_quotes') {
    const live = await deps.getQuotes();
    const filterRaw = Array.isArray(args.symbols)
      ? args.symbols.filter((s): s is string => typeof s === 'string').map((s) => s.toUpperCase())
      : null;
    const merged: Record<string, { price: number; source: string }> = {};
    for (const row of latestSnapshot?.scannerRows ?? []) {
      merged[row.symbol.toUpperCase()] = { price: row.price, source: 'desk-synced' };
    }
    for (const [sym, price] of Object.entries(live.quotes)) {
      merged[sym.toUpperCase()] = { price, source: 'live-coinbase' };
    }
    const output = filterRaw
      ? Object.fromEntries(Object.entries(merged).filter(([k]) => filterRaw.includes(k)))
      : merged;
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              timestamp: live.timestamp,
              liveCryptoFeed: live.liveCryptoFeed,
              quotes: output,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'get_market_candles') {
    const parsed = z
      .object({
        symbol: z.string().trim().min(1).max(24),
        timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('5m'),
        limit: z.coerce.number().int().min(10).max(250).default(80),
      })
      .safeParse(args);
    if (!parsed.success) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Invalid arguments. Expected { symbol: string, timeframe?: "1m"|"5m"|"15m"|"1h"|"4h"|"1d", limit?: 10..250 }.' }],
      };
    }
    const result = await deps.getCandles(
      parsed.data.symbol.toUpperCase(),
      parsed.data.timeframe,
      parsed.data.limit
    );
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  }

  if (name === 'get_order_book') {
    const rawSym = typeof args.symbol === 'string' && args.symbol.trim()
      ? args.symbol.trim().toUpperCase()
      : latestSnapshot?.selectedSymbol || 'BTC-USD';

    if (/^[A-Z0-9]{2,10}-USD$/.test(rawSym)) {
      const liveBook = await fetchCoinbaseOrderBook(rawSym);
      if (liveBook) {
        return { content: [{ type: 'text', text: JSON.stringify(liveBook, null, 2) }] };
      }
    }

    if (latestSnapshot?.orderBook && latestSnapshot.orderBook.symbol.toUpperCase() === rawSym) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                ...latestSnapshot.orderBook,
                source: 'desk-synced',
                syncedAtIso: latestSnapshot.syncedAtIso,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `No live Level-2 order book available for ${rawSym}. Use BTC-USD, ETH-USD, SOL-USD, or open ${rawSym} on Live Desk to sync its book.`,
        },
      ],
    };
  }

  if (name === 'get_strategy_parameters') {
    return {
      content: [{ type: 'text', text: JSON.stringify(buildStrategyResponse(), null, 2) }],
    };
  }

  if (name === 'get_mtf_scanner') {
    const onlyConfirmed = Boolean(args.onlyConfirmed);
    const rows = (latestSnapshot?.scannerRows ?? []).filter((r) =>
      onlyConfirmed ? r.mtfConfirmed : true
    );
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              syncedAtIso: latestSnapshot?.syncedAtIso ?? null,
              count: rows.length,
              onlyConfirmed,
              rows,
              note: rows.length === 0 && !latestSnapshot
                ? 'Open Strata Desk in your browser to stream live multi-timeframe scanner rows.'
                : undefined,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'get_desk_status') {
    return {
      content: [{ type: 'text', text: JSON.stringify(buildDeskStatusResponse(deps), null, 2) }],
    };
  }

  if (name === 'get_custom_indicators') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              syncedAtIso: latestSnapshot?.syncedAtIso ?? null,
              count: latestSnapshot?.customIndicators?.length ?? 0,
              customIndicators: latestSnapshot?.customIndicators ?? [],
              confluenceSummary: latestSnapshot?.confluenceSummary ?? null,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (
    name === 'get_quant_regime' ||
    name === 'get_gann_levels' ||
    name === 'get_detected_patterns'
  ) {
    const parsed = z
      .object({
        symbol: z.string().trim().min(1).max(24).default(latestSnapshot?.selectedSymbol ?? 'BTC-USD'),
        timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('15m'),
      })
      .safeParse(args);
    if (!parsed.success) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Invalid arguments. Expected { symbol?: string, timeframe?: "1m"|"5m"|"15m"|"1h"|"4h"|"1d" }.' }],
      };
    }
    const rawRes = await deps.getCandles(parsed.data.symbol.toUpperCase(), parsed.data.timeframe, 140);
    const candles: Candle[] = rawRes.candles.map((c) => ({
      time: c.time,
      label: new Date(c.time).toISOString().slice(11, 16),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      buyRatio: c.buyRatio,
      emaFast: c.close,
      emaSlow: c.close,
      rsi: 50,
      atr: Math.max(1e-5, c.high - c.low),
    }));
    if (candles.length < 25) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Not enough live bars available for ${parsed.data.symbol}.` }],
      };
    }
    if (name === 'get_quant_regime') {
      const regime = computeQuantRegime(candles, [], parsed.data.timeframe, 6);
      return {
        content: [{ type: 'text', text: JSON.stringify({ symbol: rawRes.symbol, timeframe: rawRes.timeframe, source: rawRes.source, regime }, null, 2) }],
      };
    }
    if (name === 'get_gann_levels') {
      const gann = computeGannAnalysis(candles);
      return {
        content: [{ type: 'text', text: JSON.stringify({ symbol: rawRes.symbol, timeframe: rawRes.timeframe, source: rawRes.source, gann }, null, 2) }],
      };
    }
    const patterns = detectAllPatterns(candles);
    return {
      content: [{ type: 'text', text: JSON.stringify({ symbol: rawRes.symbol, timeframe: rawRes.timeframe, source: rawRes.source, count: patterns.length, patterns }, null, 2) }],
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Unknown MCP tool: ${name}` }],
  };
}

const JSON_RPC_SCHEMA = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(120),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function handleMcpRequest(
  req: Request,
  res: Response,
  deps: McpRuntimeDeps
): Promise<void> {
  if (!verifyMcpAuth(req, res)) return;

  if (req.method === 'GET') {
    res.status(200).json({
      server: 'strata-desk-mcp',
      protocolVersion: MCP_PROTOCOL_VERSION,
      mode: 'read-only-paper',
      liveBrokerHold: true,
      tools: MCP_TOOLS.map((t) => t.name),
    });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Method not allowed. Use POST for JSON-RPC 2.0 MCP calls.' },
    });
    return;
  }

  const parsed = JSON_RPC_SCHEMA.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request envelope.' },
    });
    return;
  }

  const { id = null, method, params = {} } = parsed.data;

  // Notifications require no response body (202 Accepted per MCP Streamable HTTP)
  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    res.status(202).end();
    return;
  }

  if (method === 'ping') {
    res.json({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'initialize') {
    res.json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        serverInfo: {
          name: 'strata-desk',
          version: '1.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        instructions:
          'Read-only MCP export for Strata Desk. Live broker order execution is on hold. Query quotes, candles, L2 order books, MTF scanner signals, and active strategy parameters.',
      },
    });
    return;
  }

  if (method === 'tools/list') {
    res.json({
      jsonrpc: '2.0',
      id,
      result: {
        tools: [
          {
            name: 'get_market_quotes',
            description: MCP_TOOLS[0].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbols: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Optional list of symbols to filter (e.g. ["BTC-USD", "NQ1!"]).',
                },
              },
            },
          },
          {
            name: 'get_market_candles',
            description: MCP_TOOLS[1].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbol: { type: 'string', description: 'Instrument symbol such as BTC-USD, NVDA, NQ1!, ES1!.' },
                timeframe: { type: 'string', enum: ['1m', '5m', '15m', '1h', '4h', '1d'], default: '5m' },
                limit: { type: 'number', minimum: 10, maximum: 250, default: 80 },
              },
              required: ['symbol'],
            },
          },
          {
            name: 'get_order_book',
            description: MCP_TOOLS[2].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbol: { type: 'string', description: 'Symbol (live Coinbase L2 for BTC-USD, ETH-USD, SOL-USD).' },
              },
            },
          },
          {
            name: 'get_strategy_parameters',
            description: MCP_TOOLS[3].description,
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'get_mtf_scanner',
            description: MCP_TOOLS[4].description,
            inputSchema: {
              type: 'object',
              properties: {
                onlyConfirmed: { type: 'boolean', default: false },
              },
            },
          },
          {
            name: 'get_desk_status',
            description: MCP_TOOLS[5].description,
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'get_custom_indicators',
            description: MCP_TOOLS[6].description,
            inputSchema: { type: 'object', properties: {} },
          },
          {
            name: 'get_quant_regime',
            description: MCP_TOOLS[7].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbol: { type: 'string' },
                timeframe: { type: 'string', enum: ['1m', '5m', '15m', '1h', '4h', '1d'], default: '15m' },
              },
            },
          },
          {
            name: 'get_gann_levels',
            description: MCP_TOOLS[8].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbol: { type: 'string' },
                timeframe: { type: 'string', enum: ['1m', '5m', '15m', '1h', '4h', '1d'], default: '15m' },
              },
            },
          },
          {
            name: 'get_detected_patterns',
            description: MCP_TOOLS[9].description,
            inputSchema: {
              type: 'object',
              properties: {
                symbol: { type: 'string' },
                timeframe: { type: 'string', enum: ['1m', '5m', '15m', '1h', '4h', '1d'], default: '15m' },
              },
            },
          },
        ],
      },
    });
    return;
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const toolArgs =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    try {
      const toolResult = await executeMcpTool(toolName, toolArgs, deps);
      res.json({ jsonrpc: '2.0', id, result: toolResult });
    } catch (err) {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: err instanceof Error ? err.message : 'Tool execution error.' }],
        },
      });
    }
    return;
  }

  if (method === 'resources/list') {
    res.json({
      jsonrpc: '2.0',
      id,
      result: { resources: MCP_RESOURCES },
    });
    return;
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    if (uri === 'strata://strategy/active') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(buildStrategyResponse(), null, 2) }],
        },
      });
      return;
    }
    if (uri === 'strata://market/instruments') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(INSTRUMENTS, null, 2) }],
        },
      });
      return;
    }
    if (uri === 'strata://desk/status') {
      res.json({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(buildDeskStatusResponse(deps), null, 2) }],
        },
      });
      return;
    }
    res.status(404).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32002, message: `Resource not found: ${uri}` },
    });
    return;
  }

  res.status(404).json({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}
