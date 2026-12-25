import { useEffect, useRef, useState } from 'react';

export interface CryptoTick {
  symbol: string;
  price: number;
  side: 'buy' | 'sell';
  size: number;
  timeMs: number;
}

const SUPPORTED_PAIRS = new Set(['BTC-USD', 'ETH-USD', 'SOL-USD']);

export function useCryptoSocket(symbol: string, enabled: boolean) {
  const [connected, setConnected] = useState(false);
  const [lastTick, setLastTick] = useState<CryptoTick | null>(null);
  const retryRef = useRef<number | null>(null);
  const attemptRef = useRef(0);

  useEffect(() => {
    if (!enabled || !SUPPORTED_PAIRS.has(symbol)) {
      setConnected(false);
      return;
    }

    let closedByCleanup = false;
    let ws: WebSocket | null = null;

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
            product_ids: [symbol],
            channels: ['ticker'],
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            product_id?: string;
            price?: string;
            side?: string;
            last_size?: string;
            time?: string;
          };
          if (msg.type === 'ticker' && msg.product_id === symbol && msg.price) {
            const price = Number(msg.price);
            if (!Number.isFinite(price) || price <= 0) return;
            const timeMs = msg.time ? Date.parse(msg.time) : Date.now();
            setLastTick({
              symbol,
              price,
              side: msg.side === 'sell' ? 'sell' : 'buy',
              size: Number(msg.last_size || 0) || 0,
              timeMs: Number.isFinite(timeMs) ? timeMs : Date.now(),
            });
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
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      setConnected(false);
    };
  }, [symbol, enabled]);

  return { connected, lastTick };
}
