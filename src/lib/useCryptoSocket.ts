import { useEffect, useRef, useState } from 'react';
import type { CryptoTradePrint } from '../types/trading';

export interface CryptoTick {
  symbol: string;
  price: number;
  side: 'buy' | 'sell';
  size: number;
  timeMs: number;
}

const COINBASE_PAIR_RE = /^[A-Z0-9]{2,10}-USD$/;
const MAX_RECENT_TRADES = 60;

export function useCryptoSocket(symbol: string, enabled: boolean) {
  const [connected, setConnected] = useState(false);
  const [lastTick, setLastTick] = useState<CryptoTick | null>(null);
  const [recentTrades, setRecentTrades] = useState<CryptoTradePrint[]>([]);
  const retryRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const lastEmitRef = useRef(0);
  const lastTapeFlushRef = useRef(0);
  const pendingTapeRef = useRef<CryptoTradePrint[]>([]);

  useEffect(() => {
    const upper = symbol.trim().toUpperCase();
    setRecentTrades([]);
    pendingTapeRef.current = [];

    if (!enabled || !COINBASE_PAIR_RE.test(upper)) {
      setConnected(false);
      return;
    }

    let closedByCleanup = false;
    let ws: WebSocket | null = null;
    let tapeFlushTimer: number | null = null;

    const flushTape = () => {
      if (closedByCleanup || pendingTapeRef.current.length === 0) return;
      const incoming = pendingTapeRef.current;
      pendingTapeRef.current = [];
      lastTapeFlushRef.current = Date.now();
      setRecentTrades((prev) => [...incoming.reverse(), ...prev].slice(0, MAX_RECENT_TRADES));
    };

    const connect = () => {
      if (closedByCleanup) return;
      try {
        ws = new WebSocket('wss://ws-feed.exchange.coinbase.com');
      } catch {
        setConnected(false);
        return;
      }

      ws.onopen = () => {
        if (closedByCleanup) {
          ws?.close();
          return;
        }
        attemptRef.current = 0;
        setConnected(true);
        ws?.send(
          JSON.stringify({
            type: 'subscribe',
            product_ids: [upper],
            channels: ['ticker'],
          })
        );
      };

      ws.onmessage = (event) => {
        const now = Date.now();
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            product_id?: string;
            price?: string;
            side?: string;
            last_size?: string;
            trade_id?: number;
            time?: string;
          };
          if (msg.type === 'ticker' && msg.product_id === upper && msg.price) {
            const price = Number(msg.price);
            if (!Number.isFinite(price) || price <= 0) return;
            const timeMs = msg.time ? Date.parse(msg.time) : now;
            const size = Number(msg.last_size || 0) || 0;
            const side: 'buy' | 'sell' = msg.side === 'sell' ? 'sell' : 'buy';
            const print: CryptoTradePrint = {
              id: msg.trade_id ? `${upper}-${msg.trade_id}` : `${upper}-${timeMs}-${Math.random().toString(36).slice(2, 6)}`,
              symbol: upper,
              price,
              size,
              side,
              timeMs: Number.isFinite(timeMs) ? timeMs : now,
            };

            if (size > 0) {
              pendingTapeRef.current.push(print);
              if (pendingTapeRef.current.length > MAX_RECENT_TRADES) {
                pendingTapeRef.current = pendingTapeRef.current.slice(-MAX_RECENT_TRADES);
              }
              if (now - lastTapeFlushRef.current >= 320) {
                flushTape();
              } else if (tapeFlushTimer === null) {
                tapeFlushTimer = window.setTimeout(() => {
                  tapeFlushTimer = null;
                  flushTape();
                }, 320);
              }
            }

            if (now - lastEmitRef.current >= 400) {
              lastEmitRef.current = now;
              setLastTick({
                symbol: upper,
                price,
                side,
                size,
                timeMs: print.timeMs,
              });
            }
          }
        } catch {
          // Ignore malformed ticker packets
        }
      };

      ws.onerror = () => {
        setConnected(false);
      };

      ws.onclose = () => {
        setConnected(false);
        if (!closedByCleanup && attemptRef.current < 4) {
          const delay = Math.min(15000, 1500 * 2 ** attemptRef.current);
          attemptRef.current += 1;
          retryRef.current = window.setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (retryRef.current) {
        window.clearTimeout(retryRef.current);
        retryRef.current = null;
      }
      if (tapeFlushTimer !== null) {
        window.clearTimeout(tapeFlushTimer);
        tapeFlushTimer = null;
      }
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      setConnected(false);
    };
  }, [symbol, enabled]);

  return { connected, lastTick, recentTrades };
}
