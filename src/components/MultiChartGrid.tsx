import { useMemo } from 'react';
import type {
  Candle,
  ChartOverlays,
  InstrumentSpec,
  StrategyParams,
  Timeframe,
} from '../types/trading';
import { generateSeededCandles } from '../lib/marketEngine';
import { CandlestickChart } from './CandlestickChart';
import { formatPrice } from '../lib/formatters';

interface MultiChartGridProps {
  layout: '1x2' | '2x2';
  instruments: InstrumentSpec[];
  paneSymbols: string[];
  onChangePaneSymbol: (paneIndex: number, symbol: string) => void;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  params: StrategyParams;
  overlays: ChartOverlays;
  activeCandles: Candle[];
  candlesBySymbol: Record<string, Candle[]>;
}

export function MultiChartGrid({
  layout,
  instruments,
  paneSymbols,
  onChangePaneSymbol,
  selectedSymbol,
  onSelectSymbol,
  timeframe,
  params,
  overlays,
  activeCandles,
  candlesBySymbol,
}: MultiChartGridProps) {
  const paneCount = layout === '1x2' ? 2 : 4;
  const resolvedSymbols = useMemo(
    () =>
      Array.from({ length: paneCount }, (_, i) => {
        const sym = paneSymbols[i];
        if (sym && instruments.some((ins) => ins.symbol === sym)) return sym;
        return instruments[i % instruments.length]?.symbol ?? selectedSymbol;
      }),
    [paneCount, paneSymbols, instruments, selectedSymbol]
  );

  const paneCandles = useMemo(
    () =>
      resolvedSymbols.map((sym) => {
        if (sym === selectedSymbol && activeCandles.length > 0) return activeCandles;
        const cached = candlesBySymbol[sym];
        if (cached && cached.length >= 20) return cached;
        const spec = instruments.find((i) => i.symbol === sym) ?? instruments[0];
        return generateSeededCandles(spec, 140, timeframe, params, undefined, `split-${sym}`);
      }),
    [resolvedSymbols, selectedSymbol, activeCandles, candlesBySymbol, instruments, timeframe, params]
  );

  const chartH = layout === '1x2' ? 360 : 250;

  return (
    <div
      className={`grid gap-3 ${
        layout === '1x2' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'
      }`}
    >
      {resolvedSymbols.map((sym, idx) => {
        const spec = instruments.find((i) => i.symbol === sym) ?? instruments[0];
        const bars = paneCandles[idx];
        const last = bars[bars.length - 1];
        const isSelected = sym === selectedSymbol;
        const isLiveCached = sym === selectedSymbol || (candlesBySymbol[sym]?.length ?? 0) >= 20;

        return (
          <div
            key={`pane-${idx}`}
            onClick={() => onSelectSymbol(sym)}
            className={`rounded-xl border bg-[#0B0F17] p-2.5 transition-colors ${
              isSelected ? 'border-[#0EA5E9]/60' : 'border-slate-800/80 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2 pb-2 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  value={sym}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onChangePaneSymbol(idx, e.target.value)}
                  className="px-2 py-1 rounded border border-slate-700 bg-[#111827] text-xs font-mono font-semibold text-white cursor-pointer"
                >
                  {instruments.map((ins) => (
                    <option key={ins.symbol} value={ins.symbol}>
                      {ins.symbol}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] font-mono tabular-nums text-slate-300">
                  {last ? formatPrice(last.close, spec.priceDecimals) : '—'}
                </span>
              </div>
              <span className={`text-[10px] font-mono ${isLiveCached ? 'text-emerald-400' : 'text-slate-500'}`}>
                {timeframe} · {isLiveCached ? 'Synced' : 'Seeded'}
              </span>
            </div>

            <CandlestickChart
              candles={bars}
              spec={spec}
              params={params}
              trades={[]}
              openPositions={[]}
              height={chartH}
              overlays={{
                vwap: overlays.vwap,
                volume: overlays.volume,
                sessionHL: false,
                bollinger: overlays.bollinger,
                supportResistance: false,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
