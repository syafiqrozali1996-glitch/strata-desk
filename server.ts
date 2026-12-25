import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client initialized server-side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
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

const REFLECT_REQUEST_SCHEMA = z.object({
  symbol: z.string().min(1).max(24),
  assetClass: z.enum(['stocks', 'crypto', 'futures', 'prop']),
  currentParams: STRATEGY_PARAMS_SCHEMA,
  recentTrades: z
    .array(
      z.object({
        symbol: z.string(),
        side: z.enum(['long', 'short']),
        pnl: z.number(),
        rMultiple: z.number(),
        slippageBps: z.number(),
        holdSeconds: z.number(),
        exitReason: z.string(),
      })
    )
    .max(80),
  metrics: z.object({
    winRate: z.number(),
    profitFactor: z.number(),
    dailyPnl: z.number(),
    dailyLossLimit: z.number(),
    trailingDrawdownPct: z.number(),
    maxTrailingDrawdownPct: z.number(),
    avgSlippageBps: z.number(),
    consecutiveLosses: z.number(),
  }),
});

const OPTIMIZE_REQUEST_SCHEMA = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.enum(['1m', '5m', '15m']),
  assetClass: z.enum(['stocks', 'crypto', 'futures', 'prop']),
  currentParams: STRATEGY_PARAMS_SCHEMA,
  backtestSummary: z.object({
    netPnl: z.number(),
    returnPct: z.number(),
    totalTrades: z.number(),
    winRate: z.number(),
    profitFactor: z.number(),
    sharpeRatio: z.number(),
    maxDrawdownPct: z.number(),
    expectancy: z.number(),
    avgWin: z.number(),
    avgLoss: z.number(),
    maxConsecutiveLosses: z.number(),
    propRulePassed: z.boolean(),
  }),
});

const SIGNAL_REQUEST_SCHEMA = z.object({
  symbol: z.string().min(1).max(24),
  assetClass: z.enum(['stocks', 'crypto', 'futures', 'prop']),
  price: z.number(),
  emaFast: z.number(),
  emaSlow: z.number(),
  rsi: z.number(),
  atr: z.number(),
  spreadBps: z.number(),
  volumeImbalance: z.number(),
  signalDirection: z.enum(['long', 'short', 'neutral']),
  params: STRATEGY_PARAMS_SCHEMA,
});

function extractGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403') || raw.includes('400')) {
    return {
      status: 400,
      message: 'Please check your GEMINI_API_KEY in the Settings > Secrets panel.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit reached for the Gemini API key. Retry shortly or upgrade your key quota.',
    };
  }
  return {
    status: 500,
    message: raw || 'Upstream Gemini request failed.',
  };
}

function clampParams(
  candidate: Partial<z.infer<typeof STRATEGY_PARAMS_SCHEMA>>,
  fallback: z.infer<typeof STRATEGY_PARAMS_SCHEMA>
) {
  const emaFast = Math.round(Math.min(40, Math.max(3, candidate.emaFast ?? fallback.emaFast)));
  const emaSlow = Math.round(Math.min(180, Math.max(emaFast + 4, candidate.emaSlow ?? fallback.emaSlow)));
  const rsiPeriod = Math.round(Math.min(28, Math.max(5, candidate.rsiPeriod ?? fallback.rsiPeriod)));
  const rsiOversold = Math.round(Math.min(44, Math.max(12, candidate.rsiOversold ?? fallback.rsiOversold)));
  const rsiOverbought = Math.round(Math.min(88, Math.max(56, candidate.rsiOverbought ?? fallback.rsiOverbought)));
  const atrStopMult = Number(Math.min(4.5, Math.max(0.6, candidate.atrStopMult ?? fallback.atrStopMult)).toFixed(2));
  const atrTargetMult = Number(Math.min(7.5, Math.max(atrStopMult * 1.1, candidate.atrTargetMult ?? fallback.atrTargetMult)).toFixed(2));
  const volumeImbalanceMin = Number(Math.min(3.5, Math.max(1.05, candidate.volumeImbalanceMin ?? fallback.volumeImbalanceMin)).toFixed(2));
  const maxSpreadBps = Number(Math.min(35, Math.max(0.8, candidate.maxSpreadBps ?? fallback.maxSpreadBps)).toFixed(1));
  const cooldownBars = Math.round(Math.min(20, Math.max(0, candidate.cooldownBars ?? fallback.cooldownBars)));
  return {
    emaFast,
    emaSlow,
    rsiPeriod,
    rsiOversold,
    rsiOverbought,
    atrStopMult,
    atrTargetMult,
    volumeImbalanceMin,
    maxSpreadBps,
    cooldownBars,
  };
}

async function fetchCoinbaseSpot(pair: string): Promise<number | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { amount?: string } };
    const value = Number(json?.data?.amount);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

interface RawCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyRatio: number;
}

async function fetchCoinbaseCandles(pair: string, granularity: number, limit: number): Promise<RawCandle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3800);
  try {
    const res = await fetch(
      `https://api.exchange.coinbase.com/products/${pair}/candles?granularity=${granularity}`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'StrataDesk/1.0',
        },
      }
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    // Coinbase returns [time_sec, low, high, open, close, volume] newest first
    const ordered = rows
      .filter((r) => Array.isArray(r) && r.length >= 6)
      .slice(0, limit)
      .reverse();
    return ordered.map((r) => {
      const open = Number(r[3]);
      const close = Number(r[4]);
      const high = Math.max(Number(r[2]), open, close);
      const low = Math.min(Number(r[1]), open, close);
      const range = Math.max(1e-9, high - low);
      const bodyBias = (close - low) / range;
      const buyRatio = Number(Math.min(0.86, Math.max(0.14, 0.3 + bodyBias * 0.4)).toFixed(2));
      return {
        time: Number(r[0]) * 1000,
        open,
        high,
        low,
        close,
        volume: Math.max(1, Number(r[5])),
        buyRatio,
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchBinanceCandles(
  binanceSymbol: string,
  timeframe: '1m' | '5m' | '15m',
  limit: number
): Promise<RawCandle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3800);
  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${binanceSymbol}&interval=${timeframe}&limit=${limit}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<Array<string | number>>;
    if (!Array.isArray(rows) || rows.length === 0) return [];
    return rows.map((r) => {
      const open = Number(r[1]);
      const high = Number(r[2]);
      const low = Number(r[3]);
      const close = Number(r[4]);
      const vol = Math.max(1, Number(r[5]));
      const takerBuy = Number(r[9] || vol * 0.5);
      const buyRatio = Number(Math.min(0.88, Math.max(0.12, takerBuy / vol)).toFixed(2));
      return {
        time: Number(r[0]),
        open,
        high,
        low,
        close,
        volume: vol,
        buyRatio,
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchYahooCandles(
  ticker: string,
  timeframe: '1m' | '5m' | '15m',
  limit: number
): Promise<RawCandle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4200);
  try {
    const range = timeframe === '1m' ? '1d' : timeframe === '5m' ? '5d' : '1mo';
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${timeframe}&range=${range}&includePrePost=false`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0',
      },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const result = json?.chart?.result?.[0];
    const ts = result?.timestamp;
    const q = result?.indicators?.quote?.[0];
    if (!Array.isArray(ts) || !q) return [];

    const parsed: RawCandle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i] ?? 0;
      if (o == null || h == null || l == null || c == null) continue;
      if (!Number.isFinite(o) || !Number.isFinite(c) || c <= 0) continue;
      const high = Math.max(h, o, c);
      const low = Math.min(l, o, c);
      const rangeVal = Math.max(1e-9, high - low);
      const buyRatio = Number(Math.min(0.86, Math.max(0.14, 0.3 + ((c - low) / rangeVal) * 0.4)).toFixed(2));
      parsed.push({
        time: ts[i] * 1000,
        open: Number(o),
        high,
        low,
        close: Number(c),
        volume: Math.max(1, Number(v)),
        buyRatio,
      });
    }
    return parsed.slice(-limit);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Multi-broker server environment status (no secrets returned)
  app.get('/api/brokers/status', (_req: Request, res: Response) => {
    const alpacaConfigured = Boolean(process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY);
    const binanceConfigured = Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
    const ibkrConfigured = Boolean(process.env.IBKR_GATEWAY_URL);
    const tradovateConfigured = Boolean(process.env.TRADOVATE_CLIENT_ID && process.env.TRADOVATE_SECRET);
    const propConfigured = Boolean(process.env.PROP_FIRM_API_TOKEN);

    res.json({
      geminiReady: Boolean(process.env.GEMINI_API_KEY),
      brokers: {
        alpaca: { serverConfigured: alpacaConfigured },
        ibkr: { serverConfigured: ibkrConfigured },
        binance: { serverConfigured: binanceConfigured },
        coinbase: { serverConfigured: true, publicFeed: true },
        tradovate: { serverConfigured: tradovateConfigured },
        rithmic: { serverConfigured: tradovateConfigured },
        ftmo: { serverConfigured: propConfigured },
        topstep: { serverConfigured: propConfigured },
        apex: { serverConfigured: propConfigured },
      },
    });
  });

  // Real crypto spot quotes from Coinbase public API, graceful null for unreachable feeds
  app.get('/api/market/quotes', async (_req: Request, res: Response) => {
    const [btc, eth, sol] = await Promise.all([
      fetchCoinbaseSpot('BTC-USD'),
      fetchCoinbaseSpot('ETH-USD'),
      fetchCoinbaseSpot('SOL-USD'),
    ]);
    const liveCrypto = Boolean(btc || eth || sol);
    res.json({
      timestamp: Date.now(),
      liveCryptoFeed: liveCrypto,
      quotes: {
        ...(btc ? { 'BTC-USD': btc } : {}),
        ...(eth ? { 'ETH-USD': eth } : {}),
        ...(sol ? { 'SOL-USD': sol } : {}),
      },
    });
  });

  // Real intraday OHLCV candles for crypto (Coinbase/Binance) and equities/futures/FX (Yahoo Finance)
  app.get('/api/market/candles', async (req: Request, res: Response) => {
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    const timeframeRaw = String(req.query.timeframe || '5m');
    const timeframe = timeframeRaw === '1m' || timeframeRaw === '15m' ? timeframeRaw : '5m';
    const limit = Math.min(400, Math.max(40, Number(req.query.limit || 160)));

    if (!symbol) {
      res.status(400).json({ error: 'Missing symbol query parameter.' });
      return;
    }

    const coinbaseMap: Record<string, string> = {
      'BTC-USD': 'BTC-USD',
      'ETH-USD': 'ETH-USD',
      'SOL-USD': 'SOL-USD',
    };
    const binanceMap: Record<string, string> = {
      'BTC-USD': 'BTCUSDT',
      'ETH-USD': 'ETHUSDT',
      'SOL-USD': 'SOLUSDT',
    };
    const yahooMap: Record<string, string> = {
      NVDA: 'NVDA',
      SPY: 'SPY',
      TSLA: 'TSLA',
      'NQ1!': 'NQ=F',
      'ES1!': 'ES=F',
      'GC1!': 'GC=F',
      'MNQ1!': 'MNQ=F',
      EURUSD: 'EURUSD=X',
    };

    try {
      // 1) Crypto: try Coinbase Exchange public candles, then Binance klines
      if (coinbaseMap[symbol]) {
        const gran = timeframe === '1m' ? 60 : timeframe === '5m' ? 300 : 900;
        const cbCandles = await fetchCoinbaseCandles(coinbaseMap[symbol], gran, limit);
        if (cbCandles.length >= 25) {
          res.json({ symbol, timeframe, source: 'live-coinbase', candles: cbCandles });
          return;
        }
        const bnCandles = await fetchBinanceCandles(binanceMap[symbol], timeframe, limit);
        if (bnCandles.length >= 25) {
          res.json({ symbol, timeframe, source: 'live-binance', candles: bnCandles });
          return;
        }
      }

      // 2) Equities / Futures / Prop FX: Yahoo Finance public chart API
      const yTicker = yahooMap[symbol];
      if (yTicker) {
        const yCandles = await fetchYahooCandles(yTicker, timeframe, limit);
        if (yCandles.length >= 25) {
          res.json({ symbol, timeframe, source: 'live-yahoo', candles: yCandles });
          return;
        }
      }

      res.json({ symbol, timeframe, source: 'simulated', candles: [] });
    } catch {
      res.json({ symbol, timeframe, source: 'simulated', candles: [] });
    }
  });

  // AI Self-Improvement Reflection Engine
  app.post('/api/agent/reflect', async (req: Request, res: Response) => {
    const parsed = REFLECT_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid reflection request payload.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    const { symbol, assetClass, currentParams, recentTrades, metrics } = parsed.data;
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an institutional quantitative scalping strategist. Analyze closed trade telemetry and current risk headroom, diagnose structural failure modes (slippage, stop placement, overtrading, whipsaw regime), and propose bounded parameter mutations. Keep prose sharp, concrete, and concise with zero fluff. Never exceed safe intraday risk constraints.',
        input: JSON.stringify({
          task: 'Post-trade self-improvement audit',
          symbol,
          assetClass,
          currentParams,
          metrics,
          recentTrades: recentTrades.slice(0, 35),
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              regime: {
                type: 'string',
                description: 'Concise market regime label such as Trending, Mean-Reverting, High-Volatility Chop, or Compression.',
              },
              diagnosis: {
                type: 'string',
                description: '2-3 sentence root-cause diagnosis referencing actual numbers from the trades and metrics.',
              },
              keyFindings: {
                type: 'array',
                items: { type: 'string' },
                description: '3 concise actionable observations from the recent trade window.',
              },
              riskAdjustment: {
                type: 'string',
                description: 'One concrete risk guardrail recommendation tailored to the current drawdown headroom.',
              },
              proposedParams: {
                type: 'object',
                properties: {
                  emaFast: { type: 'number' },
                  emaSlow: { type: 'number' },
                  rsiPeriod: { type: 'number' },
                  rsiOversold: { type: 'number' },
                  rsiOverbought: { type: 'number' },
                  atrStopMult: { type: 'number' },
                  atrTargetMult: { type: 'number' },
                  volumeImbalanceMin: { type: 'number' },
                  maxSpreadBps: { type: 'number' },
                  cooldownBars: { type: 'number' },
                },
                required: [
                  'emaFast',
                  'emaSlow',
                  'rsiPeriod',
                  'rsiOversold',
                  'rsiOverbought',
                  'atrStopMult',
                  'atrTargetMult',
                  'volumeImbalanceMin',
                  'maxSpreadBps',
                  'cooldownBars',
                ],
              },
              expectedImpact: {
                type: 'string',
                description: 'Short quantitative expectation for win rate, payoff ratio, or drawdown reduction.',
              },
              confidence: {
                type: 'number',
                description: 'Confidence from 0.1 to 0.95 reflecting sample size and clarity.',
              },
            },
            required: [
              'regime',
              'diagnosis',
              'keyFindings',
              'riskAdjustment',
              'proposedParams',
              'expectedImpact',
              'confidence',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty reflection response.' });
        return;
      }

      const data = JSON.parse(rawText) as {
        regime: string;
        diagnosis: string;
        keyFindings: string[];
        riskAdjustment: string;
        proposedParams: z.infer<typeof STRATEGY_PARAMS_SCHEMA>;
        expectedImpact: string;
        confidence: number;
      };

      res.json({
        regime: data.regime,
        diagnosis: data.diagnosis,
        keyFindings: (data.keyFindings || []).slice(0, 5),
        riskAdjustment: data.riskAdjustment,
        proposedParams: clampParams(data.proposedParams, currentParams),
        expectedImpact: data.expectedImpact,
        confidence: Math.min(0.95, Math.max(0.1, Number(data.confidence || 0.65))),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // AI Backtest Optimizer
  app.post('/api/agent/optimize', async (req: Request, res: Response) => {
    const parsed = OPTIMIZE_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid optimization request payload.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    const { symbol, timeframe, assetClass, currentParams, backtestSummary } = parsed.data;
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a systematic futures, equity, and crypto scalping researcher. Given backtest metrics and current strategy parameters, propose the next parameter iteration designed to improve risk-adjusted expectancy (Sharpe, profit factor, drawdown control) without overfitting. Be concise and quantitative.',
        input: JSON.stringify({
          symbol,
          timeframe,
          assetClass,
          currentParams,
          backtestSummary,
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              rationale: { type: 'string' },
              expectedImpact: { type: 'string' },
              warnings: { type: 'array', items: { type: 'string' } },
              proposedParams: {
                type: 'object',
                properties: {
                  emaFast: { type: 'number' },
                  emaSlow: { type: 'number' },
                  rsiPeriod: { type: 'number' },
                  rsiOversold: { type: 'number' },
                  rsiOverbought: { type: 'number' },
                  atrStopMult: { type: 'number' },
                  atrTargetMult: { type: 'number' },
                  volumeImbalanceMin: { type: 'number' },
                  maxSpreadBps: { type: 'number' },
                  cooldownBars: { type: 'number' },
                },
                required: [
                  'emaFast',
                  'emaSlow',
                  'rsiPeriod',
                  'rsiOversold',
                  'rsiOverbought',
                  'atrStopMult',
                  'atrTargetMult',
                  'volumeImbalanceMin',
                  'maxSpreadBps',
                  'cooldownBars',
                ],
              },
            },
            required: ['rationale', 'expectedImpact', 'warnings', 'proposedParams'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty optimization response.' });
        return;
      }
      const data = JSON.parse(rawText) as {
        rationale: string;
        expectedImpact: string;
        warnings: string[];
        proposedParams: z.infer<typeof STRATEGY_PARAMS_SCHEMA>;
      };

      res.json({
        rationale: data.rationale,
        expectedImpact: data.expectedImpact,
        warnings: (data.warnings || []).slice(0, 4),
        proposedParams: clampParams(data.proposedParams, currentParams),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // On-demand signal commentary
  app.post('/api/agent/signal', async (req: Request, res: Response) => {
    const parsed = SIGNAL_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signal request payload.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction:
          'You are a terse execution trader reviewing a live scalping snapshot. Return a crisp verdict on whether to take the setup or stand aside, referencing spread, ATR, RSI, EMA trend, and order-flow imbalance.',
        input: JSON.stringify(parsed.data),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              stance: { type: 'string', enum: ['Execute Long', 'Execute Short', 'Stand Aside'] },
              summary: { type: 'string' },
              invalidationNote: { type: 'string' },
            },
            required: ['stance', 'summary', 'invalidationNote'],
          },
        },
      });
      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty signal review.' });
        return;
      }
      res.json(JSON.parse(rawText));
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  return app;
}

async function start() {
  const app = createApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Strata Desk server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
