import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  AI_BRAIN_CONFIG_SCHEMA,
  AI_PROVIDER_IDS,
  discoverProviderModels,
  generateIndicatorFormula,
  getProviderDescriptors,
  runConfluenceConsensus,
  runOptimizeConsensus,
  runReflectionConsensus,
  runSignalConsensus,
  testProviderConnection,
} from './src/server/aiGateway.js';
import {
  fetchCoinbaseOrderBook,
  getMcpStatus,
  handleMcpRequest,
  MCP_SYNC_SCHEMA,
  updateMcpDeskSnapshot,
} from './src/server/mcpServer.js';
import { analyzeOrderBookMetrics } from './src/lib/advancedIndicators.js';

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
  aiConfig: AI_BRAIN_CONFIG_SCHEMA.optional(),
});

const OPTIMIZE_REQUEST_SCHEMA = z.object({
  symbol: z.string().min(1).max(24),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']),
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
  aiConfig: AI_BRAIN_CONFIG_SCHEMA.optional(),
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
  aiConfig: AI_BRAIN_CONFIG_SCHEMA.optional(),
});

const AI_TEST_REQUEST_SCHEMA = z.object({
  providerId: z.enum(AI_PROVIDER_IDS),
  modelId: z.string().trim().min(1).max(120).optional(),
});

const INDICATOR_FORMULA_REQUEST_SCHEMA = z.object({
  prompt: z.string().trim().min(4).max(500),
  aiConfig: AI_BRAIN_CONFIG_SCHEMA.optional(),
});

const CONFLUENCE_REQUEST_SCHEMA = z.object({
  symbol: z.string().trim().min(1).max(24),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']),
  price: z.number().finite(),
  scorecard: z.record(z.string(), z.unknown()),
  quant: z.record(z.string(), z.unknown()),
  orderBook: z.record(z.string(), z.unknown()).nullable().optional(),
  gannSummary: z.record(z.string(), z.unknown()).nullable().optional(),
  patterns: z.array(z.record(z.string(), z.unknown())).max(15),
  aiConfig: AI_BRAIN_CONFIG_SCHEMA.optional(),
});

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

function aggregateRawCandles(rows: RawCandle[], bucketMs: number): RawCandle[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  const buckets = new Map<number, RawCandle[]>();
  for (const r of sorted) {
    const key = Math.floor(r.time / bucketMs) * bucketMs;
    const arr = buckets.get(key);
    if (arr) arr.push(r);
    else buckets.set(key, [r]);
  }
  const out: RawCandle[] = [];
  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  for (const key of keys) {
    const group = buckets.get(key)!;
    const open = group[0].open;
    const close = group[group.length - 1].close;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;
    let buyVol = 0;
    for (const g of group) {
      if (g.high > high) high = g.high;
      if (g.low < low) low = g.low;
      volume += g.volume;
      buyVol += g.buyRatio * g.volume;
    }
    const buyRatio = volume > 0 ? Number(Math.min(0.88, Math.max(0.12, buyVol / volume)).toFixed(2)) : 0.5;
    out.push({
      time: key,
      open,
      high,
      low,
      close,
      volume: Math.max(1, volume),
      buyRatio,
    });
  }
  return out;
}

type SupportedTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

async function fetchCoinbaseCandles(pair: string, granularity: number, limit: number): Promise<RawCandle[]> {
  const maxChunks = Math.min(4, Math.ceil(limit / 300));
  const byTime = new Map<number, RawCandle>();
  let endMs: number | null = null;

  for (let chunk = 0; chunk < maxChunks; chunk++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3800);
    try {
      let url = `https://api.exchange.coinbase.com/products/${pair}/candles?granularity=${granularity}`;
      if (endMs !== null) {
        const startMs = endMs - 300 * granularity * 1000;
        url += `&start=${encodeURIComponent(new Date(startMs).toISOString())}&end=${encodeURIComponent(new Date(endMs).toISOString())}`;
      }
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'StrataDesk/1.0',
        },
      });
      if (!res.ok) break;
      const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
      if (!Array.isArray(rows) || rows.length === 0) break;

      let oldestSec = Infinity;
      for (const r of rows) {
        if (!Array.isArray(r) || r.length < 6) continue;
        const sec = Number(r[0]);
        if (sec < oldestSec) oldestSec = sec;
        const open = Number(r[3]);
        const close = Number(r[4]);
        const high = Math.max(Number(r[2]), open, close);
        const low = Math.min(Number(r[1]), open, close);
        const range = Math.max(1e-9, high - low);
        const bodyBias = (close - low) / range;
        const buyRatio = Number(Math.min(0.86, Math.max(0.14, 0.3 + bodyBias * 0.4)).toFixed(2));
        byTime.set(sec * 1000, {
          time: sec * 1000,
          open,
          high,
          low,
          close,
          volume: Math.max(1, Number(r[5])),
          buyRatio,
        });
      }

      if (!Number.isFinite(oldestSec) || byTime.size >= limit || rows.length < 250) break;
      endMs = (oldestSec - granularity) * 1000;
    } catch {
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  return Array.from(byTime.values())
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

async function fetchBinanceCandles(
  binanceSymbol: string,
  timeframe: SupportedTimeframe,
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
  timeframe: SupportedTimeframe,
  limit: number
): Promise<RawCandle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4200);
  try {
    const interval =
      timeframe === '1h' || timeframe === '4h'
        ? '60m'
        : timeframe === '1d'
          ? '1d'
          : timeframe;
    const range =
      timeframe === '1m'
        ? limit > 380
          ? '5d'
          : '1d'
        : timeframe === '5m'
          ? limit > 380
            ? '1mo'
            : '5d'
          : timeframe === '15m'
            ? limit > 500
              ? '60d'
              : '1mo'
            : timeframe === '1h'
              ? limit > 450
                ? '1y'
                : '3mo'
              : timeframe === '4h'
                ? limit > 350
                  ? '2y'
                  : '1y'
                : limit > 380
                  ? '5y'
                  : '2y';
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}&includePrePost=false`;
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
    const finalRows =
      timeframe === '4h' ? aggregateRawCandles(parsed, 4 * 60 * 60 * 1000) : parsed;
    return finalRows.slice(-limit);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function binanceSign(queryString: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(queryString).digest('hex');
}

function toBinanceFuturesSymbol(sym: string): string | null {
  const s = sym.toUpperCase();
  if (s === 'BTC-USD' || s === 'BTCUSDT') return 'BTCUSDT';
  if (s === 'ETH-USD' || s === 'ETHUSDT') return 'ETHUSDT';
  if (s === 'SOL-USD' || s === 'SOLUSDT') return 'SOLUSDT';
  return null;
}

const ORDER_REQUEST_SCHEMA = z.object({
  symbol: z.string().min(1).max(24),
  side: z.enum(['long', 'short']),
  qty: z.number().positive().max(100000),
  mode: z.enum(['paper', 'live']).default('paper'),
  confirmLive: z.boolean().optional(),
  stopPrice: z.number().positive().optional(),
  targetPrice: z.number().positive().optional(),
});

function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Multi-broker server environment status (no secrets returned)
  app.get('/api/brokers/status', (_req: Request, res: Response) => {
    const alpacaConfigured = Boolean(process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY);
    const alpacaLiveEnabled = process.env.ALPACA_LIVE_ENABLED === 'true';
    const binanceConfigured = Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
    const binanceLiveEnabled = process.env.BINANCE_LIVE_ENABLED === 'true';
    const ibkrConfigured = Boolean(process.env.IBKR_GATEWAY_URL);
    const tradovateConfigured = Boolean(process.env.TRADOVATE_CLIENT_ID && process.env.TRADOVATE_SECRET);
    const propConfigured = Boolean(process.env.PROP_FIRM_API_TOKEN);

    res.json({
      geminiReady: Boolean(process.env.GEMINI_API_KEY),
      brokers: {
        alpaca: {
          serverConfigured: alpacaConfigured,
          liveSafetyUnlocked: alpacaConfigured && alpacaLiveEnabled,
          executionSupported: true,
        },
        ibkr: { serverConfigured: ibkrConfigured, liveSafetyUnlocked: false, executionSupported: false },
        binance: {
          serverConfigured: binanceConfigured,
          liveSafetyUnlocked: binanceConfigured && binanceLiveEnabled,
          executionSupported: true,
        },
        coinbase: { serverConfigured: true, publicFeed: true, liveSafetyUnlocked: false, executionSupported: false },
        tradovate: { serverConfigured: tradovateConfigured, liveSafetyUnlocked: false, executionSupported: false },
        rithmic: { serverConfigured: tradovateConfigured, liveSafetyUnlocked: false, executionSupported: false },
        ftmo: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
        topstep: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
        apex: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
      },
    });
  });

  // Live/Paper account & open positions sync for Alpaca and Binance Futures Testnet/Live
  app.get('/api/brokers/:brokerId/account', async (req: Request, res: Response) => {
    const brokerId = String(req.params.brokerId || '').toLowerCase();
    const requestedMode = req.query.mode === 'live' ? 'live' : 'paper';

    if (brokerId === 'alpaca') {
      const key = process.env.ALPACA_API_KEY;
      const secret = process.env.ALPACA_SECRET_KEY;
      if (!key || !secret) {
        res.status(400).json({ error: 'ALPACA_API_KEY and ALPACA_SECRET_KEY are not configured in Secrets.' });
        return;
      }
      if (requestedMode === 'live' && process.env.ALPACA_LIVE_ENABLED !== 'true') {
        res.status(403).json({ error: 'Live trading is locked. Set ALPACA_LIVE_ENABLED="true" in Secrets to unlock.' });
        return;
      }
      const base = requestedMode === 'live' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
      const headers = {
        'APCA-API-KEY-ID': key,
        'APCA-API-SECRET-KEY': secret,
        Accept: 'application/json',
      };
      try {
        const [accRes, posRes] = await Promise.all([
          fetch(`${base}/v2/account`, { headers }),
          fetch(`${base}/v2/positions`, { headers }),
        ]);
        const acc = (await accRes.json()) as { equity?: string; buying_power?: string; cash?: string; status?: string; message?: string };
        if (!accRes.ok) {
          res.status(accRes.status).json({ error: acc?.message || 'Alpaca account sync failed.' });
          return;
        }
        const positions = posRes.ok ? ((await posRes.json()) as Array<Record<string, unknown>>) : [];
        res.json({
          brokerId: 'alpaca',
          mode: requestedMode,
          equity: Number(acc.equity || 0),
          buyingPower: Number(acc.buying_power || 0),
          cash: Number(acc.cash || 0),
          status: acc.status || 'ACTIVE',
          openPositionsCount: Array.isArray(positions) ? positions.length : 0,
          positions: Array.isArray(positions)
            ? positions.slice(0, 20).map((p) => ({
                symbol: String(p.symbol || ''),
                qty: Number(p.qty || 0),
                side: Number(p.qty || 0) >= 0 ? 'long' : 'short',
                entryPrice: Number(p.avg_entry_price || 0),
                currentPrice: Number(p.current_price || 0),
                unrealizedPnl: Number(p.unrealized_pl || 0),
              }))
            : [],
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Alpaca API.' });
      }
      return;
    }

    if (brokerId === 'binance') {
      const key = process.env.BINANCE_API_KEY;
      const secret = process.env.BINANCE_API_SECRET;
      if (!key || !secret) {
        res.status(400).json({ error: 'BINANCE_API_KEY and BINANCE_API_SECRET are not configured in Secrets.' });
        return;
      }
      if (requestedMode === 'live' && process.env.BINANCE_LIVE_ENABLED !== 'true') {
        res.status(403).json({ error: 'Live trading is locked. Set BINANCE_LIVE_ENABLED="true" in Secrets to unlock.' });
        return;
      }
      const base = requestedMode === 'live' ? 'https://fapi.binance.com' : 'https://testnet.binancefuture.com';
      const qs = `timestamp=${Date.now()}&recvWindow=5000`;
      const sig = binanceSign(qs, secret);
      try {
        const accRes = await fetch(`${base}/fapi/v2/account?${qs}&signature=${sig}`, {
          headers: { 'X-MBX-APIKEY': key, Accept: 'application/json' },
        });
        const acc = (await accRes.json()) as {
          totalWalletBalance?: string;
          availableBalance?: string;
          totalUnrealizedProfit?: string;
          positions?: Array<{ symbol: string; positionAmt: string; entryPrice: string; unrealizedProfit: string }>;
          msg?: string;
        };
        if (!accRes.ok) {
          res.status(accRes.status).json({ error: acc?.msg || 'Binance Futures account sync failed.' });
          return;
        }
        const openPos = (acc.positions || []).filter((p) => Math.abs(Number(p.positionAmt || 0)) > 0);
        res.json({
          brokerId: 'binance',
          mode: requestedMode,
          equity: Number(acc.totalWalletBalance || 0) + Number(acc.totalUnrealizedProfit || 0),
          buyingPower: Number(acc.availableBalance || 0),
          cash: Number(acc.availableBalance || 0),
          status: 'ACTIVE',
          openPositionsCount: openPos.length,
          positions: openPos.slice(0, 20).map((p) => ({
            symbol: p.symbol,
            qty: Math.abs(Number(p.positionAmt)),
            side: Number(p.positionAmt) >= 0 ? 'long' : 'short',
            entryPrice: Number(p.entryPrice || 0),
            currentPrice: Number(p.entryPrice || 0),
            unrealizedPnl: Number(p.unrealizedProfit || 0),
          })),
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Binance Futures API.' });
      }
      return;
    }

    res.status(400).json({ error: `Account sync is not yet enabled for ${brokerId}.` });
  });

  // Real Paper/Testnet or Live order submission (Live strictly gated by env switch + confirmLive)
  app.post('/api/brokers/:brokerId/order', async (req: Request, res: Response) => {
    const brokerId = String(req.params.brokerId || '').toLowerCase();
    const parsed = ORDER_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order payload.' });
      return;
    }
    const { symbol, side, qty, mode, confirmLive, stopPrice, targetPrice } = parsed.data;

    if (brokerId === 'alpaca') {
      const key = process.env.ALPACA_API_KEY;
      const secret = process.env.ALPACA_SECRET_KEY;
      if (!key || !secret) {
        res.status(400).json({ error: 'Alpaca credentials are not configured in Settings > Secrets.' });
        return;
      }
      if (mode === 'live' && (process.env.ALPACA_LIVE_ENABLED !== 'true' || !confirmLive)) {
        res.status(403).json({
          error: 'Live Alpaca execution blocked by safety switch. Set ALPACA_LIVE_ENABLED="true" and confirm live routing.',
        });
        return;
      }
      const base = mode === 'live' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
      const orderBody: Record<string, unknown> = {
        symbol: symbol.toUpperCase(),
        qty: String(Math.max(1, Math.round(qty))),
        side: side === 'long' ? 'buy' : 'sell',
        type: 'market',
        time_in_force: 'day',
      };
      if (stopPrice && targetPrice) {
        orderBody.order_class = 'bracket';
        orderBody.take_profit = { limit_price: Number(targetPrice.toFixed(2)) };
        orderBody.stop_loss = { stop_price: Number(stopPrice.toFixed(2)) };
      }

      try {
        const resp = await fetch(`${base}/v2/orders`, {
          method: 'POST',
          headers: {
            'APCA-API-KEY-ID': key,
            'APCA-API-SECRET-KEY': secret,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(orderBody),
        });
        const data = (await resp.json()) as { id?: string; status?: string; filled_avg_price?: string; message?: string };
        if (!resp.ok) {
          res.status(resp.status).json({ error: data?.message || 'Alpaca rejected order.' });
          return;
        }
        res.json({
          routed: true,
          brokerId: 'alpaca',
          mode,
          orderId: data.id || '',
          status: data.status || 'accepted',
          filledAvgPrice: data.filled_avg_price ? Number(data.filled_avg_price) : null,
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Alpaca orders endpoint.' });
      }
      return;
    }

    if (brokerId === 'binance') {
      const key = process.env.BINANCE_API_KEY;
      const secret = process.env.BINANCE_API_SECRET;
      if (!key || !secret) {
        res.status(400).json({ error: 'Binance credentials are not configured in Settings > Secrets.' });
        return;
      }
      if (mode === 'live' && (process.env.BINANCE_LIVE_ENABLED !== 'true' || !confirmLive)) {
        res.status(403).json({
          error: 'Live Binance execution blocked by safety switch. Set BINANCE_LIVE_ENABLED="true" and confirm live routing.',
        });
        return;
      }
      const futuresSymbol = toBinanceFuturesSymbol(symbol);
      if (!futuresSymbol) {
        res.status(400).json({ error: `Unsupported Binance Futures symbol: ${symbol}` });
        return;
      }
      const base = mode === 'live' ? 'https://fapi.binance.com' : 'https://testnet.binancefuture.com';
      const formattedQty = futuresSymbol === 'BTCUSDT' ? Math.max(0.001, Number(qty.toFixed(3))) : Math.max(0.01, Number(qty.toFixed(2)));
      const params = new URLSearchParams({
        symbol: futuresSymbol,
        side: side === 'long' ? 'BUY' : 'SELL',
        type: 'MARKET',
        quantity: String(formattedQty),
        timestamp: String(Date.now()),
        recvWindow: '5000',
      });
      params.set('signature', binanceSign(params.toString(), secret));

      try {
        const resp = await fetch(`${base}/fapi/v1/order`, {
          method: 'POST',
          headers: {
            'X-MBX-APIKEY': key,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        });
        const data = (await resp.json()) as { orderId?: number; status?: string; avgPrice?: string; msg?: string };
        if (!resp.ok) {
          res.status(resp.status).json({ error: data?.msg || 'Binance Futures rejected order.' });
          return;
        }
        res.json({
          routed: true,
          brokerId: 'binance',
          mode,
          orderId: String(data.orderId || ''),
          status: data.status || 'NEW',
          filledAvgPrice: data.avgPrice ? Number(data.avgPrice) : null,
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Binance Futures order endpoint.' });
      }
      return;
    }

    res.status(400).json({ error: `Direct API order execution is only enabled for alpaca and binance.` });
  });

  // Broker-side emergency flatten
  app.post('/api/brokers/:brokerId/flatten', async (req: Request, res: Response) => {
    const brokerId = String(req.params.brokerId || '').toLowerCase();
    const mode = req.body?.mode === 'live' ? 'live' : 'paper';

    if (brokerId === 'alpaca') {
      const key = process.env.ALPACA_API_KEY;
      const secret = process.env.ALPACA_SECRET_KEY;
      if (!key || !secret) {
        res.status(400).json({ error: 'Alpaca credentials not configured.' });
        return;
      }
      if (mode === 'live' && process.env.ALPACA_LIVE_ENABLED !== 'true') {
        res.status(403).json({ error: 'Live flatten blocked by safety switch.' });
        return;
      }
      const base = mode === 'live' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
      try {
        const resp = await fetch(`${base}/v2/positions?cancel_orders=true`, {
          method: 'DELETE',
          headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret },
        });
        if (!resp.ok && resp.status !== 207) {
          res.status(resp.status).json({ error: 'Failed to flatten Alpaca positions.' });
          return;
        }
        res.json({ flattened: true, brokerId: 'alpaca', mode });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to flatten Alpaca positions.' });
      }
      return;
    }

    if (brokerId === 'binance') {
      const key = process.env.BINANCE_API_KEY;
      const secret = process.env.BINANCE_API_SECRET;
      if (!key || !secret) {
        res.status(400).json({ error: 'Binance credentials not configured.' });
        return;
      }
      if (mode === 'live' && process.env.BINANCE_LIVE_ENABLED !== 'true') {
        res.status(403).json({ error: 'Live flatten blocked by safety switch.' });
        return;
      }
      const base = mode === 'live' ? 'https://fapi.binance.com' : 'https://testnet.binancefuture.com';
      try {
        const qs = `timestamp=${Date.now()}&recvWindow=5000`;
        const accRes = await fetch(`${base}/fapi/v2/account?${qs}&signature=${binanceSign(qs, secret)}`, {
          headers: { 'X-MBX-APIKEY': key },
        });
        const acc = (await accRes.json()) as { positions?: Array<{ symbol: string; positionAmt: string }> };
        const openPos = (acc.positions || []).filter((p) => Math.abs(Number(p.positionAmt || 0)) > 0);
        let closed = 0;
        for (const p of openPos) {
          const amt = Number(p.positionAmt);
          const closeParams = new URLSearchParams({
            symbol: p.symbol,
            side: amt > 0 ? 'SELL' : 'BUY',
            type: 'MARKET',
            reduceOnly: 'true',
            quantity: String(Math.abs(amt)),
            timestamp: String(Date.now()),
            recvWindow: '5000',
          });
          closeParams.set('signature', binanceSign(closeParams.toString(), secret));
          const cRes = await fetch(`${base}/fapi/v1/order`, {
            method: 'POST',
            headers: { 'X-MBX-APIKEY': key, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: closeParams.toString(),
          });
          if (cRes.ok) closed += 1;
        }
        res.json({ flattened: true, brokerId: 'binance', mode, closedCount: closed });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to flatten Binance positions.' });
      }
      return;
    }

    res.status(400).json({ error: `Broker flatten not supported for ${brokerId}.` });
  });

  const getBrokerStatusFlags = () => {
    const alpacaConfigured = Boolean(process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY);
    const alpacaLiveEnabled = process.env.ALPACA_LIVE_ENABLED === 'true';
    const binanceConfigured = Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
    const binanceLiveEnabled = process.env.BINANCE_LIVE_ENABLED === 'true';
    const ibkrConfigured = Boolean(process.env.IBKR_GATEWAY_URL);
    const tradovateConfigured = Boolean(process.env.TRADOVATE_CLIENT_ID && process.env.TRADOVATE_SECRET);
    const propConfigured = Boolean(process.env.PROP_FIRM_API_TOKEN);
    return {
      alpaca: {
        serverConfigured: alpacaConfigured,
        liveSafetyUnlocked: alpacaConfigured && alpacaLiveEnabled,
        executionSupported: true,
      },
      ibkr: { serverConfigured: ibkrConfigured, liveSafetyUnlocked: false, executionSupported: false },
      binance: {
        serverConfigured: binanceConfigured,
        liveSafetyUnlocked: binanceConfigured && binanceLiveEnabled,
        executionSupported: true,
      },
      coinbase: { serverConfigured: true, publicFeed: true, liveSafetyUnlocked: false, executionSupported: false },
      tradovate: { serverConfigured: tradovateConfigured, liveSafetyUnlocked: false, executionSupported: false },
      rithmic: { serverConfigured: tradovateConfigured, liveSafetyUnlocked: false, executionSupported: false },
      ftmo: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
      topstep: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
      apex: { serverConfigured: propConfigured, liveSafetyUnlocked: false, executionSupported: false },
    };
  };

  const getMarketQuotesPayload = async () => {
    const [btc, eth, sol] = await Promise.all([
      fetchCoinbaseSpot('BTC-USD'),
      fetchCoinbaseSpot('ETH-USD'),
      fetchCoinbaseSpot('SOL-USD'),
    ]);
    const liveCrypto = Boolean(btc || eth || sol);
    return {
      timestamp: Date.now(),
      liveCryptoFeed: liveCrypto,
      quotes: {
        ...(btc ? { 'BTC-USD': btc } : {}),
        ...(eth ? { 'ETH-USD': eth } : {}),
        ...(sol ? { 'SOL-USD': sol } : {}),
      } as Record<string, number>,
    };
  };

  const getMarketCandlesPayload = async (
    symbol: string,
    timeframe: SupportedTimeframe,
    limit: number
  ) => {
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
      // 1) Known or custom crypto pairs (e.g. BTC-USD, DOGE-USD, XRP-USD, AVAX-USDT)
      const upper = symbol.toUpperCase();
      const cbPair = coinbaseMap[upper] || (/^[A-Z0-9]{2,10}-USD$/.test(upper) ? upper : null);
      const bnPair =
        binanceMap[upper] ||
        (/^[A-Z0-9]{2,10}-USD$/.test(upper)
          ? `${upper.replace(/-USD$/, '')}USDT`
          : /^[A-Z0-9]{2,10}USDT$/.test(upper)
            ? upper
            : null);

      if (cbPair) {
        if (timeframe === '4h') {
          const cb1h = await fetchCoinbaseCandles(cbPair, 3600, Math.min(1200, limit * 4));
          const cb4h = aggregateRawCandles(cb1h, 4 * 60 * 60 * 1000).slice(-limit);
          if (cb4h.length >= 25) {
            return { symbol: upper, timeframe, source: 'live-coinbase', candles: cb4h };
          }
        } else {
          const gran =
            timeframe === '1m'
              ? 60
              : timeframe === '5m'
                ? 300
                : timeframe === '15m'
                  ? 900
                  : timeframe === '1h'
                    ? 3600
                    : 86400;
          const cbCandles = await fetchCoinbaseCandles(cbPair, gran, limit);
          if (cbCandles.length >= 25) {
            return { symbol: upper, timeframe, source: 'live-coinbase', candles: cbCandles };
          }
        }
      }
      if (bnPair) {
        const bnCandles = await fetchBinanceCandles(bnPair, timeframe, limit);
        if (bnCandles.length >= 25) {
          return { symbol: upper, timeframe, source: 'live-binance', candles: bnCandles };
        }
      }

      // 2) Equities, ETFs, Futures, FX (built-in map or any valid Yahoo ticker like AAPL, AMD, CL=F, GBPUSD=X)
      const yTicker = yahooMap[upper] || (/^[A-Z0-9.=^/-]{1,18}$/.test(upper) ? upper : null);
      if (yTicker) {
        const yCandles = await fetchYahooCandles(yTicker, timeframe, limit);
        if (yCandles.length >= 25) {
          return { symbol: upper, timeframe, source: 'live-yahoo', candles: yCandles };
        }
      }

      return { symbol: upper, timeframe, source: 'simulated', candles: [] as RawCandle[] };
    } catch {
      return { symbol, timeframe, source: 'simulated', candles: [] as RawCandle[] };
    }
  };

  // Validate and look up any custom stock, ETF, crypto, futures, or FX ticker against real feeds
  app.get('/api/market/lookup', async (req: Request, res: Response) => {
    const raw = String(req.query.symbol || '').trim().toUpperCase();
    if (!raw || !/^[A-Z0-9.=^/-]{1,18}$/.test(raw)) {
      res.status(400).json({ found: false, error: 'Enter a valid ticker symbol (e.g. AAPL, AMD, DOGE-USD, CL=F).' });
      return;
    }

    const result = await getMarketCandlesPayload(raw, '5m', 60);
    if (result.candles.length >= 10) {
      const last = result.candles[result.candles.length - 1];
      const isCrypto =
        result.source === 'live-coinbase' ||
        result.source === 'live-binance' ||
        raw.endsWith('-USD') ||
        raw.endsWith('USDT');
      const isFx = raw.includes('=X') || /^[A-Z]{6}$/.test(raw);
      const isFutures = raw.includes('=F') || raw.endsWith('1!');
      const assetClass = isCrypto ? 'crypto' : isFutures ? 'futures' : isFx ? 'prop' : 'stocks';
      const priceDecimals = last.close < 2 ? 5 : last.close < 20 ? 3 : 2;
      res.json({
        found: true,
        symbol: raw,
        name: `${raw} (${isCrypto ? 'Crypto' : isFutures ? 'Futures' : isFx ? 'FX' : 'Equity'})`,
        assetClass,
        lastPrice: last.close,
        source: result.source,
        priceDecimals,
      });
      return;
    }

    res.status(404).json({
      found: false,
      symbol: raw,
      error: `No live market bars found for "${raw}". Try symbols like AAPL, MSFT, QQQ, DOGE-USD, or CL=F.`,
    });
  });

  // Real crypto spot quotes from Coinbase public API, graceful null for unreachable feeds
  app.get('/api/market/quotes', async (_req: Request, res: Response) => {
    const payload = await getMarketQuotesPayload();
    res.json(payload);
  });

  // Real intraday OHLCV candles for crypto (Coinbase/Binance) and equities/futures/FX (Yahoo Finance)
  app.get('/api/market/candles', async (req: Request, res: Response) => {
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    const timeframeRaw = String(req.query.timeframe || '5m');
    const timeframe: SupportedTimeframe =
      timeframeRaw === '1m' ||
      timeframeRaw === '5m' ||
      timeframeRaw === '15m' ||
      timeframeRaw === '1h' ||
      timeframeRaw === '4h' ||
      timeframeRaw === '1d'
        ? timeframeRaw
        : '5m';
    const limit = Math.min(1000, Math.max(40, Number(req.query.limit || 160)));

    if (!symbol) {
      res.status(400).json({ error: 'Missing symbol query parameter.' });
      return;
    }

    const payload = await getMarketCandlesPayload(symbol, timeframe, limit);
    res.json(payload);
  });

  // Batched real watchlist candles (capped to 10 symbols, 80 bars max per symbol)
  app.get('/api/market/watchlist-candles', async (req: Request, res: Response) => {
    const rawSymbols = String(req.query.symbols || '').trim();
    const timeframeRaw = String(req.query.timeframe || '15m');
    const timeframe: SupportedTimeframe =
      timeframeRaw === '1m' ||
      timeframeRaw === '5m' ||
      timeframeRaw === '15m' ||
      timeframeRaw === '1h' ||
      timeframeRaw === '4h' ||
      timeframeRaw === '1d'
        ? timeframeRaw
        : '15m';
    const limit = Math.min(120, Math.max(30, Number(req.query.limit || 60)));

    const symbols = rawSymbols
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^[A-Z0-9.=^/-]{1,18}$/.test(s))
      .slice(0, 10);

    if (symbols.length === 0) {
      res.status(400).json({ error: 'Provide ?symbols=BTC-USD,NVDA,...' });
      return;
    }

    const entries = await Promise.all(
      symbols.map(async (sym) => {
        const resCandles = await getMarketCandlesPayload(sym, timeframe, limit);
        return [sym, resCandles] as const;
      })
    );

    const bySymbol = Object.fromEntries(entries);
    res.json({
      timeframe,
      count: symbols.length,
      timestamp: Date.now(),
      data: bySymbol,
    });
  });

  // One-click AI Watchlist Confluence Scorecard ranking
  app.post('/api/ai/watchlist-scorecard', async (req: Request, res: Response) => {
    const schema = z.object({
      timeframe: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('5m'),
      rows: z
        .array(
          z.object({
            symbol: z.string().min(1).max(24),
            price: z.number().finite(),
            direction: z.enum(['long', 'short', 'neutral']),
            mtfAlignment: z.string().max(32),
            mtfConfirmed: z.boolean(),
            volumeImbalance: z.number().finite(),
            spreadBps: z.number().finite(),
            rsi: z.number().finite(),
          })
        )
        .min(1)
        .max(25),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid watchlist scorecard payload.' });
      return;
    }

    const scored = parsed.data.rows.map((r) => {
      let score = 50;
      if (r.mtfConfirmed) score += 22;
      if (r.mtfAlignment === 'bull-aligned' || r.mtfAlignment === 'bear-aligned') score += 12;
      if (r.direction !== 'neutral') score += 8;
      if (r.volumeImbalance >= 1.3) score += 8;
      if (r.spreadBps > 12) score -= 12;
      if (r.direction === 'long' && r.rsi > 72) score -= 10;
      if (r.direction === 'short' && r.rsi < 28) score -= 10;
      score = Math.max(5, Math.min(98, Math.round(score)));
      return {
        ...r,
        score,
        verdict:
          score >= 78 ? 'Prime Setup' : score >= 62 ? 'Watch Closely' : score >= 45 ? 'Neutral' : 'Avoid / Chop',
      };
    });
    scored.sort((a, b) => b.score - a.score);

    const top = scored.slice(0, 3);
    let aiNote = `Top ranked setup: ${top[0].symbol} (${top[0].score}/100, ${top[0].verdict}). Focus on MTF-confirmed names with tight spreads.`;
    if (process.env.GEMINI_API_KEY) {
      try {
        const promptLines = scored
          .slice(0, 8)
          .map(
            (r) =>
              `${r.symbol}: dir=${r.direction}, mtf=${r.mtfAlignment}, confirmed=${r.mtfConfirmed}, rsi=${r.rsi.toFixed(1)}, imb=${r.volumeImbalance.toFixed(2)}x, spread=${r.spreadBps.toFixed(1)}bps, score=${r.score}`
          )
          .join('\n');
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          store: false,
          input: `Give a crisp 2-sentence institutional watchlist triage on ${parsed.data.timeframe} timeframe highlighting the top 1-2 setups and any trap to avoid:\n${promptLines}`,
        });
        if (interaction.output_text && interaction.output_text.trim()) {
          aiNote = interaction.output_text.trim();
        }
      } catch {
        // Fallback to deterministic summary when Gemini is unavailable
      }
    }

    res.json({
      timeframe: parsed.data.timeframe,
      generatedAtIso: new Date().toISOString(),
      summary: aiNote,
      rankings: scored,
    });
  });

  // Live Level-2 Order Book for crypto (Coinbase), honest simulated L2 for equities/futures/FX
  app.get('/api/market/orderbook', async (req: Request, res: Response) => {
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    const fallbackPrice = Number(req.query.price || 0);
    if (!symbol) {
      res.status(400).json({ error: 'Missing symbol query parameter.' });
      return;
    }

    if (/^[A-Z0-9]{2,10}-USD$/.test(symbol)) {
      const base = symbol.replace(/-USD$/, '');
      const bnPair = `${base}USDT`;

      // 1) Coinbase Exchange L2 (Free public)
      const liveBook = await fetchCoinbaseOrderBook(symbol);
      if (liveBook && liveBook.bids.length > 0 && liveBook.asks.length > 0) {
        const asksDesc = [...liveBook.asks].sort((a, b) => b.price - a.price);
        const metrics = analyzeOrderBookMetrics(liveBook.bids, asksDesc, fallbackPrice || liveBook.bids[0].price);
        res.json({
          symbol,
          source: 'live-coinbase-l2',
          depthTier: 'L2',
          bids: liveBook.bids,
          asks: asksDesc,
          ...metrics,
          note: 'Live Coinbase Exchange Level-2 depth snapshot.',
          timestampMs: Date.now(),
        });
        return;
      }

      // 2) Binance Spot/Futures L2 (Free public)
      try {
        const bnRes = await fetch(`https://api.binance.com/api/v3/depth?symbol=${bnPair}&limit=10`);
        if (bnRes.ok) {
          const bn = (await bnRes.json()) as { bids?: [string, string][]; asks?: [string, string][] };
          if (bn.bids?.length && bn.asks?.length) {
            let bt = 0;
            const bids = bn.bids.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              bt += sz;
              return { price: Number(p), size: sz, total: Number(bt.toFixed(4)) };
            });
            let at = 0;
            const asksAsc = bn.asks.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              at += sz;
              return { price: Number(p), size: sz, total: Number(at.toFixed(4)) };
            });
            const asksDesc = asksAsc.reverse();
            const metrics = analyzeOrderBookMetrics(bids, asksDesc, fallbackPrice || bids[0].price);
            res.json({
              symbol,
              source: 'live-binance-l2',
              depthTier: 'L2',
              bids,
              asks: asksDesc,
              ...metrics,
              note: 'Live Binance public Level-2 depth snapshot.',
              timestampMs: Date.now(),
            });
            return;
          }
        }
      } catch {
        // try next venue
      }

      // 3) Bybit Linear Perp L2 (Free public)
      try {
        const bbRes = await fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${bnPair}&limit=10`);
        if (bbRes.ok) {
          const bb = (await bbRes.json()) as { result?: { b?: [string, string][]; a?: [string, string][] } };
          if (bb.result?.b?.length && bb.result?.a?.length) {
            let bt = 0;
            const bids = bb.result.b.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              bt += sz;
              return { price: Number(p), size: sz, total: Number(bt.toFixed(4)) };
            });
            let at = 0;
            const asksAsc = bb.result.a.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              at += sz;
              return { price: Number(p), size: sz, total: Number(at.toFixed(4)) };
            });
            const asksDesc = asksAsc.reverse();
            const metrics = analyzeOrderBookMetrics(bids, asksDesc, fallbackPrice || bids[0].price);
            res.json({
              symbol,
              source: 'live-bybit-l2',
              depthTier: 'L2',
              bids,
              asks: asksDesc,
              ...metrics,
              note: 'Live Bybit public Level-2 perpetual book.',
              timestampMs: Date.now(),
            });
            return;
          }
        }
      } catch {
        // try next venue
      }

      // 4) OKX L2 (Free public)
      try {
        const okxRes = await fetch(`https://www.okx.com/api/v5/market/books?instId=${base}-USDT&sz=10`);
        if (okxRes.ok) {
          const okx = (await okxRes.json()) as { data?: Array<{ bids?: string[][]; asks?: string[][] }> };
          const book = okx.data?.[0];
          if (book?.bids?.length && book?.asks?.length) {
            let bt = 0;
            const bids = book.bids.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              bt += sz;
              return { price: Number(p), size: sz, total: Number(bt.toFixed(4)) };
            });
            let at = 0;
            const asksAsc = book.asks.slice(0, 10).map(([p, q]) => {
              const sz = Number(q);
              at += sz;
              return { price: Number(p), size: sz, total: Number(at.toFixed(4)) };
            });
            const asksDesc = asksAsc.reverse();
            const metrics = analyzeOrderBookMetrics(bids, asksDesc, fallbackPrice || bids[0].price);
            res.json({
              symbol,
              source: 'live-okx-l2',
              depthTier: 'L2',
              bids,
              asks: asksDesc,
              ...metrics,
              note: 'Live OKX public Level-2 orderbook.',
              timestampMs: Date.now(),
            });
            return;
          }
        }
      } catch {
        // try next venue
      }

      // 5) Hyperliquid L1 On-Chain Orderbook (Free public)
      try {
        const hlRes = await fetch('https://api.hyperliquid.xyz/info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'l2Book', coin: base }),
        });
        if (hlRes.ok) {
          const hl = (await hlRes.json()) as { levels?: Array<Array<{ px: string; sz: string }>> };
          const rawBids = hl.levels?.[0] || [];
          const rawAsks = hl.levels?.[1] || [];
          if (rawBids.length && rawAsks.length) {
            let bt = 0;
            const bids = rawBids.slice(0, 10).map((lv) => {
              const sz = Number(lv.sz);
              bt += sz;
              return { price: Number(lv.px), size: sz, total: Number(bt.toFixed(4)) };
            });
            let at = 0;
            const asksAsc = rawAsks.slice(0, 10).map((lv) => {
              const sz = Number(lv.sz);
              at += sz;
              return { price: Number(lv.px), size: sz, total: Number(at.toFixed(4)) };
            });
            const asksDesc = asksAsc.reverse();
            const metrics = analyzeOrderBookMetrics(bids, asksDesc, fallbackPrice || bids[0].price);
            res.json({
              symbol,
              source: 'live-hyperliquid-l2',
              depthTier: 'L2',
              bids,
              asks: asksDesc,
              ...metrics,
              note: 'Live Hyperliquid on-chain Level-2 orderbook.',
              timestampMs: Date.now(),
            });
            return;
          }
        }
      } catch {
        // fall through to honest simulated fallback
      }
    }

    // Honest simulated L2 fallback when exchange depth is unavailable (stocks/futures/FX)
    let mid = Number.isFinite(fallbackPrice) && fallbackPrice > 0 ? fallbackPrice : 0;
    if (mid <= 0) {
      const cRes = await getMarketCandlesPayload(symbol, '5m', 30);
      mid = cRes.candles[cRes.candles.length - 1]?.close ?? 100;
    }
    const tick = mid < 2 ? 0.0002 : mid < 20 ? 0.01 : mid < 500 ? 0.05 : 0.25;
    const seed = Array.from(symbol).reduce((s, ch) => s + ch.charCodeAt(0), 0) + Math.floor(Date.now() / 5000);
    const prng = (i: number) => Math.abs(Math.sin(seed * 0.13 + i * 1.7));

    const bids: { price: number; size: number; total: number }[] = [];
    const asksAsc: { price: number; size: number; total: number }[] = [];
    let bt = 0;
    let at = 0;
    for (let i = 0; i < 10; i++) {
      const bSz = Number((12 + prng(i + 1) * 48 + (i === 3 ? 65 : 0)).toFixed(2));
      bt += bSz;
      bids.push({ price: Number((mid - tick * (i + 1)).toFixed(mid < 2 ? 5 : 2)), size: bSz, total: Number(bt.toFixed(2)) });

      const aSz = Number((12 + prng(i + 21) * 48 + (i === 4 ? 62 : 0)).toFixed(2));
      at += aSz;
      asksAsc.push({ price: Number((mid + tick * (i + 1)).toFixed(mid < 2 ? 5 : 2)), size: aSz, total: Number(at.toFixed(2)) });
    }
    const asksDesc = [...asksAsc].reverse();
    const metrics = analyzeOrderBookMetrics(bids, asksDesc, mid);

    res.json({
      symbol,
      source: 'simulated-l2',
      depthTier: 'Simulated L2',
      bids,
      asks: asksDesc,
      spreadBps: metrics.spreadBps,
      midPrice: metrics.midPrice,
      microprice: metrics.microprice,
      imbalanceRatio: metrics.imbalanceRatio,
      bidWallPrice: metrics.bidWallPrice,
      askWallPrice: metrics.askWallPrice,
      note: 'Simulated L2 ladder anchored to latest price (free exchange L2 feed is crypto-only).',
      timestampMs: Date.now(),
    });
  });

  // BYO Level 2 Data Hub & Free Exchange Feed Status (never returns secret values)
  const tvWebhookEvents: Array<{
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
  }> = [];

  app.get('/api/data-hub/status', (_req: Request, res: Response) => {
    const has = (k: string) => Boolean(process.env[k]?.trim());
    const connectors = [
      { id: 'coinbase', name: 'Coinbase Exchange', category: 'crypto-l2-free', tier: 'Free Public', depthLevel: 'L2/L3', markets: 'Crypto Spot', secretEnvVars: [], configured: true, requiresKey: false, note: 'Active public WS + REST L2 orderbook and live trade tape.' },
      { id: 'binance', name: 'Binance', category: 'crypto-l2-free', tier: 'Free Public', depthLevel: 'L2/L3', markets: 'Crypto Spot & Perps', secretEnvVars: [], configured: true, requiresKey: false, note: 'Public L2 depth fallback & candle feed.' },
      { id: 'bybit', name: 'Bybit', category: 'crypto-l2-free', tier: 'Free Public', depthLevel: 'L2', markets: 'Linear Perps', secretEnvVars: [], configured: true, requiresKey: false, note: 'Public L2 orderbook fallback for crypto.' },
      { id: 'okx', name: 'OKX', category: 'crypto-l2-free', tier: 'Free Public', depthLevel: 'L2', markets: 'Spot & Swap', secretEnvVars: [], configured: true, requiresKey: false, note: 'Public L2 orderbook fallback for crypto.' },
      { id: 'hyperliquid', name: 'Hyperliquid L1', category: 'crypto-l2-free', tier: 'Free Public', depthLevel: 'L2', markets: 'On-Chain Perps', secretEnvVars: [], configured: true, requiresKey: false, note: 'Public on-chain L2 orderbook feed.' },
      { id: 'databento', name: 'Databento', category: 'byo-l2', tier: 'BYO Subscription', depthLevel: 'L2/L3', markets: 'CME Futures / Equities (MBO/MBP-10)', secretEnvVars: ['DATABENTO_API_KEY'], configured: has('DATABENTO_API_KEY'), requiresKey: true, note: 'Add key in Settings → Secrets to unlock institutional MBO/MBP-10 L2.' },
      { id: 'polygon', name: 'Polygon.io', category: 'byo-l2', tier: 'BYO Subscription', depthLevel: 'L2', markets: 'US Stocks / Options / FX', secretEnvVars: ['POLYGON_API_KEY'], configured: has('POLYGON_API_KEY'), requiresKey: true, note: 'SIP quotes, trades, and historical tick bars.' },
      { id: 'tradovate', name: 'Tradovate', category: 'futures-broker', tier: 'BYO Subscription', depthLevel: 'L2', markets: 'CME / COMEX / NYMEX', secretEnvVars: ['TRADOVATE_USER', 'TRADOVATE_PASSWORD', 'TRADOVATE_APP_ID'], configured: has('TRADOVATE_USER') && has('TRADOVATE_PASSWORD'), requiresKey: true, note: 'Futures sim/live adapter (stays paper unless LIVE enabled).' },
      { id: 'rithmic', name: 'Rithmic', category: 'futures-broker', tier: 'BYO Subscription', depthLevel: 'L2/L3', markets: 'CME Futures Level II', secretEnvVars: ['RITHMIC_USER', 'RITHMIC_PASSWORD', 'RITHMIC_URL'], configured: has('RITHMIC_USER') && has('RITHMIC_URL'), requiresKey: true, note: 'Low-latency futures L2 & prop evaluation feed.' },
      { id: 'ibkr', name: 'Interactive Brokers TWS', category: 'futures-broker', tier: 'BYO Subscription', depthLevel: 'L2', markets: 'Global Equities, FCPO, KRX, JPX, HKEX', secretEnvVars: ['IBKR_GATEWAY_URL'], configured: has('IBKR_GATEWAY_URL'), requiresKey: true, note: 'Client Portal Gateway for Asian & global markets.' },
      { id: 'projectx', name: 'ProjectX / TopstepX', category: 'futures-broker', tier: 'BYO Subscription', depthLevel: 'L2', markets: 'CME Prop Combine Accounts', secretEnvVars: ['PROJECTX_API_KEY'], configured: has('PROJECTX_API_KEY'), requiresKey: true, note: 'Prop-firm execution gateway adapter.' },
      { id: 'tradingview', name: 'TradingView Webhook', category: 'webhook', tier: 'Webhook', depthLevel: 'L1 + Alerts', markets: 'Any TV Symbol (incl. FCPO, DCE, KOSPI)', secretEnvVars: ['TRADINGVIEW_WEBHOOK_SECRET'], configured: has('TRADINGVIEW_WEBHOOK_SECRET'), requiresKey: false, note: 'Receive live Pine Strategy alerts & prices for Asian futures.' },
    ];
    res.json({
      connectors,
      webhookConfigured: has('TRADINGVIEW_WEBHOOK_SECRET'),
      webhookPath: '/api/webhooks/tradingview',
      recentWebhooksCount: tvWebhookEvents.length,
    });
  });

  app.post('/api/webhooks/tradingview', (req: Request, res: Response) => {
    const secret = process.env.TRADINGVIEW_WEBHOOK_SECRET?.trim();
    const schema = z.object({
      secret: z.string().optional(),
      symbol: z.string().trim().min(1).max(32),
      action: z.enum(['buy', 'sell', 'flat', 'alert']).default('alert'),
      price: z.coerce.number().finite().optional(),
      stopLoss: z.coerce.number().finite().optional(),
      takeProfit: z.coerce.number().finite().optional(),
      timeframe: z.string().max(12).optional(),
      strategy: z.string().max(80).optional(),
      message: z.string().max(280).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid TradingView webhook JSON payload.' });
      return;
    }
    const headerSecret = String(req.headers['x-webhook-secret'] || '').trim();
    if (secret && parsed.data.secret !== secret && headerSecret !== secret) {
      res.status(401).json({ error: 'Invalid webhook secret.' });
      return;
    }
    const event = {
      id: `tv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol: parsed.data.symbol.toUpperCase(),
      action: parsed.data.action,
      price: parsed.data.price,
      stopLoss: parsed.data.stopLoss,
      takeProfit: parsed.data.takeProfit,
      timeframe: parsed.data.timeframe,
      strategy: parsed.data.strategy,
      message: parsed.data.message,
      receivedAtIso: new Date().toISOString(),
    };
    tvWebhookEvents.unshift(event);
    if (tvWebhookEvents.length > 50) tvWebhookEvents.length = 50;
    res.json({ ok: true, event });
  });

  app.get('/api/webhooks/tradingview/recent', (_req: Request, res: Response) => {
    res.json({ events: tvWebhookEvents.slice(0, 20) });
  });

  // MCP server status (no secrets returned)
  app.get('/api/mcp/status', (_req: Request, res: Response) => {
    res.json(getMcpStatus());
  });

  // Sync non-secret desk telemetry for MCP read-only queries
  app.post('/api/mcp/sync', (req: Request, res: Response) => {
    const parsed = MCP_SYNC_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid MCP sync payload.' });
      return;
    }
    updateMcpDeskSnapshot(parsed.data);
    res.json({ ok: true, syncedAt: new Date().toISOString() });
  });

  // Token-protected MCP (Model Context Protocol) Streamable HTTP JSON-RPC 2.0 endpoint
  app.all('/api/mcp', async (req: Request, res: Response) => {
    await handleMcpRequest(req, res, {
      getQuotes: getMarketQuotesPayload,
      getCandles: getMarketCandlesPayload,
      getBrokerFlags: getBrokerStatusFlags,
      getAiReadyCount: () => {
        const list = getProviderDescriptors();
        return { ready: list.filter((p) => p.configured).length, total: list.length };
      },
    });
  });

  // Multi-AI provider registry (never returns API keys or secret fragments)
  app.get('/api/ai/providers', (_req: Request, res: Response) => {
    const providers = getProviderDescriptors();
    res.json({
      providers,
      readyCount: providers.filter((p) => p.configured).length,
      liveBrokerHold: true,
    });
  });

  // Live connectivity ping for a specific AI provider and model
  app.post('/api/ai/test', async (req: Request, res: Response) => {
    const parsed = AI_TEST_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid provider test request.' });
      return;
    }
    const result = await testProviderConnection(
      parsed.data.providerId,
      parsed.data.modelId,
      ai
    );
    res.status(result.ok ? 200 : 502).json(result);
  });

  // Live model discovery for providers (works keyless for OpenRouter public catalog)
  app.post('/api/ai/discover-models', async (req: Request, res: Response) => {
    const schema = z.object({ providerId: z.enum(AI_PROVIDER_IDS) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid providerId for model discovery.' });
      return;
    }
    const result = await discoverProviderModels(parsed.data.providerId);
    res.status(result.ok ? 200 : 502).json(result);
  });

  // Multi-AI Self-Improvement Reflection Engine (consensus voting)
  app.post('/api/agent/reflect', async (req: Request, res: Response) => {
    const parsed = REFLECT_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid reflection request payload.' });
      return;
    }
    const { symbol, assetClass, currentParams, recentTrades, metrics, aiConfig } = parsed.data;
    const outcome = await runReflectionConsensus(
      { symbol, assetClass, currentParams, recentTrades, metrics },
      aiConfig,
      ai
    );
    if ('error' in outcome) {
      res.status(outcome.errorStatus || 502).json({
        error: outcome.error,
        votes: outcome.votes,
      });
      return;
    }
    res.json(outcome.data);
  });

  // Multi-AI Backtest Optimizer (consensus voting)
  app.post('/api/agent/optimize', async (req: Request, res: Response) => {
    const parsed = OPTIMIZE_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid optimization request payload.' });
      return;
    }
    const { symbol, timeframe, assetClass, currentParams, backtestSummary, aiConfig } = parsed.data;
    const outcome = await runOptimizeConsensus(
      { symbol, timeframe, assetClass, currentParams, backtestSummary },
      aiConfig,
      ai
    );
    if ('error' in outcome) {
      res.status(outcome.errorStatus || 502).json({
        error: outcome.error,
        votes: outcome.votes,
      });
      return;
    }
    res.json(outcome.data);
  });

  // Multi-AI on-demand signal verdict (consensus voting)
  app.post('/api/agent/signal', async (req: Request, res: Response) => {
    const parsed = SIGNAL_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid signal request payload.' });
      return;
    }
    const { aiConfig, ...snapshot } = parsed.data;
    const outcome = await runSignalConsensus(snapshot, aiConfig, ai);
    if ('error' in outcome) {
      res.status(outcome.errorStatus || 502).json({
        error: outcome.error,
        votes: outcome.votes,
      });
      return;
    }
    res.json(outcome.data);
  });

  // AI natural-language to safe custom indicator formula
  app.post('/api/ai/indicator-formula', async (req: Request, res: Response) => {
    const parsed = INDICATOR_FORMULA_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a clear indicator prompt (4-500 characters).' });
      return;
    }
    const outcome = await generateIndicatorFormula(parsed.data.prompt, parsed.data.aiConfig, ai);
    if ('error' in outcome) {
      res.status(outcome.errorStatus || 502).json({ error: outcome.error });
      return;
    }
    res.json(outcome.data);
  });

  // Multi-AI consensus verdict over Quant, Gann, Patterns/SMC, and Orderflow confluence
  app.post('/api/ai/confluence', async (req: Request, res: Response) => {
    const parsed = CONFLUENCE_REQUEST_SCHEMA.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid confluence verdict request payload.' });
      return;
    }
    const { aiConfig, ...payload } = parsed.data;
    const outcome = await runConfluenceConsensus(payload, aiConfig, ai);
    if ('error' in outcome) {
      res.status(outcome.errorStatus || 502).json({ error: outcome.error, votes: outcome.votes });
      return;
    }
    res.json(outcome.data);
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
