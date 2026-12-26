import { useMemo } from 'react';
import type { Candle, CryptoTradePrint, InstrumentSpec } from '../types/trading';
import { buildFootprintBars } from '../lib/orderflowEngine';
import { formatPrice } from '../lib/formatters';

interface FootprintPanelProps {
  spec: InstrumentSpec;
  candles: Candle[];
  recentTrades?: CryptoTradePrint[];
}

export function FootprintPanel({ spec, candles, recentTrades = [] }: FootprintPanelProps) {
  const bars = useMemo(
    () => buildFootprintBars(candles, recentTrades, spec.priceDecimals, 6, 7),
    [candles, recentTrades, spec.priceDecimals]
  );

  const hasLiveTicks = bars.some((b) => b.source === 'live-ticks');

  return (
    <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-xs font-semibold text-white">
            Footprint Cluster Matrix · {spec.symbol}
          </h4>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Bid × Ask volume ladder per price bucket with imbalance highlighting &amp; POC box
          </p>
        </div>
        <span
          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
            hasLiveTicks
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          }`}
        >
          {hasLiveTicks ? 'Live WS Ticks' : 'Proxy Profile'}
        </span>
      </div>

      <div className="p-3 overflow-x-auto">
        <div className="grid grid-cols-7 gap-2 min-w-[680px]">
          {bars.map((bar) => {
            const bull = bar.close >= bar.open;
            const maxLvlVol = Math.max(
              1e-9,
              ...bar.levels.map((l) => l.bidVol + l.askVol)
            );
            return (
              <div
                key={bar.time}
                className="rounded-lg border border-slate-800/90 bg-[#080C12] p-1.5 font-mono tabular-nums text-[9.5px]"
              >
                <div className="flex items-center justify-between text-[9px] text-slate-400 pb-1 mb-1 border-b border-slate-800/80">
                  <span>{bar.label.slice(-5)}</span>
                  <span className={bull ? 'text-emerald-400' : 'text-rose-400'}>
                    Δ{bar.netDelta >= 0 ? '+' : ''}
                    {bar.netDelta >= 1000 ? `${(bar.netDelta / 1000).toFixed(1)}k` : bar.netDelta}
                  </span>
                </div>

                <div className="space-y-0.5">
                  {bar.levels.map((lvl) => {
                    const isPoc = lvl.price === bar.pocPrice;
                    const intensity = Math.min(0.45, ((lvl.bidVol + lvl.askVol) / maxLvlVol) * 0.45);
                    const bg =
                      lvl.delta >= 0
                        ? `rgba(14, 203, 129, ${intensity.toFixed(2)})`
                        : `rgba(246, 70, 93, ${intensity.toFixed(2)})`;
                    return (
                      <div
                        key={lvl.price}
                        style={{ backgroundColor: bg }}
                        className={`flex items-center justify-between px-1 py-0.5 rounded-[2px] ${
                          isPoc ? 'ring-1 ring-amber-400/80' : ''
                        }`}
                      >
                        <span className={lvl.imbalance === 'sell' ? 'text-rose-300 font-bold' : 'text-slate-300'}>
                          {lvl.bidVol >= 1000 ? `${(lvl.bidVol / 1000).toFixed(1)}k` : lvl.bidVol}
                        </span>
                        <span className="text-[8.5px] text-slate-500">
                          {formatPrice(lvl.price, spec.priceDecimals)}
                        </span>
                        <span className={lvl.imbalance === 'buy' ? 'text-emerald-300 font-bold' : 'text-slate-300'}>
                          {lvl.askVol >= 1000 ? `${(lvl.askVol / 1000).toFixed(1)}k` : lvl.askVol}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
