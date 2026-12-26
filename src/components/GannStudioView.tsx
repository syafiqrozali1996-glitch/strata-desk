import { useState } from 'react';
import { Compass, RotateCcw, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  Candle,
  ChartOverlays,
  CustomIndicatorDef,
  DetectedPattern,
  GannAnalysis,
  InstrumentSpec,
  OpenPosition,
  StrategyParams,
  TradeRecord,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';
import { formatPrice } from '../lib/formatters';

interface GannStudioViewProps {
  spec: InstrumentSpec;
  candles: Candle[];
  params: StrategyParams;
  trades: TradeRecord[];
  openPositions: OpenPosition[];
  overlays: ChartOverlays;
  onToggleOverlay: (key: keyof ChartOverlays) => void;
  gann: GannAnalysis | null;
  patterns: DetectedPattern[];
  customIndicators: CustomIndicatorDef[];
  anchorIndex: number | null;
  anchorKind: 'auto' | 'high' | 'low';
  swingBars: 2 | 3;
  onChangeAnchor: (nextIndex: number | null, kind?: 'auto' | 'high' | 'low') => void;
  onChangeSwingBars: (bars: 2 | 3) => void;
}

export function GannStudioView({
  spec,
  candles,
  params,
  trades,
  openPositions,
  overlays,
  onToggleOverlay,
  gann,
  patterns,
  customIndicators,
  anchorIndex,
  anchorKind,
  swingBars,
  onChangeAnchor,
  onChangeSwingBars,
}: GannStudioViewProps) {
  const [patternFilter, setPatternFilter] = useState<'all' | 'chart' | 'harmonic' | 'candlestick' | 'smc'>('all');

  const filteredPatterns = patterns.filter((p) =>
    patternFilter === 'all' ? true : p.category === patternFilter
  );

  const gannOverlays: ChartOverlays = {
    ...overlays,
    gannFan: overlays.gannFan ?? true,
    gannSq9: overlays.gannSq9 ?? true,
    gannBox: overlays.gannBox ?? true,
    gannSwing: overlays.gannSwing ?? true,
    patterns: overlays.patterns ?? true,
    smc: overlays.smc ?? true,
  };

  return (
    <div className="space-y-4">
      {/* Header & controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-slate-800/80 rounded-xl px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Gann Studio & Pattern Radar · <span className="font-mono text-sky-300">{spec.symbol}</span>
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            ATR-locked 1x1 Gann Fan, Square of Nine degree bands, Time-Price Box, Swing Chart, and automated Chart/Harmonic/SMC detection.
            Click any candle on the chart to re-anchor the Gann origin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg overflow-hidden border border-slate-800 text-[11px] font-mono">
            {([2, 3] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => onChangeSwingBars(b)}
                className={`px-2.5 py-1 ${
                  swingBars === b ? 'bg-sky-500/20 text-sky-300' : 'bg-[#0B0F17] text-slate-400 hover:text-white'
                }`}
              >
                {b}-Bar Swing
              </button>
            ))}
          </div>
          <div className="flex rounded-lg overflow-hidden border border-slate-800 text-[11px]">
            {(['auto', 'low', 'high'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onChangeAnchor(null, k)}
                className={`px-2.5 py-1 capitalize ${
                  anchorKind === k && anchorIndex === null
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-[#0B0F17] text-slate-400 hover:text-white'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          {anchorIndex !== null && (
            <button
              type="button"
              onClick={() => onChangeAnchor(null, 'auto')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Anchor
            </button>
          )}
        </div>
      </div>

      {/* Main chart card */}
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['gannFan', 'Gann Fan'],
                ['gannSq9', 'Square of 9'],
                ['gannBox', 'Gann Box'],
                ['gannSwing', 'Swing Chart'],
                ['patterns', 'Patterns'],
                ['smc', 'SMC (FVG/OB)'],
              ] as Array<[keyof ChartOverlays, string]>
            ).map(([key, label]) => {
              const active = Boolean(gannOverlays[key]);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggleOverlay(key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition ${
                    active
                      ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                      : 'border-slate-800 bg-[#0B0F17] text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {gann && (
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Anchor: <span className="text-sky-300 uppercase">{gann.anchorKind}</span> @{' '}
              <span className="text-white">{formatPrice(gann.anchorPrice, spec.priceDecimals)}</span> · 1x1 slope:{' '}
              <span className="text-amber-300">{gann.unitSlopePerBar}/bar</span>
            </div>
          )}
        </div>

        <CandlestickChart
          candles={candles}
          spec={spec}
          params={params}
          trades={trades}
          openPositions={openPositions}
          height={420}
          overlays={gannOverlays}
          gannAnalysis={gann}
          patterns={patterns}
          customIndicators={customIndicators}
          onBarClick={(globalIdx) => onChangeAnchor(globalIdx, 'auto')}
        />
      </div>

      {/* Bottom 2-column grid: Square of Nine + Time Cycles | Detected Patterns */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Square of 9 Degree Table + Time Cycles */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-4">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Square of Nine Degree Levels
            </h3>
            {gann && gann.sq9Levels.length > 0 ? (
              <div className="max-h-60 overflow-y-auto space-y-1 font-mono tabular-nums text-xs pr-1">
                {[...gann.sq9Levels].reverse().map((lvl) => (
                  <div
                    key={lvl.degree}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0B0F17] border border-slate-800/70"
                  >
                    <span className="text-slate-400">{lvl.degree > 0 ? `+${lvl.degree}°` : `${lvl.degree}°`}</span>
                    <span className="text-slate-100">{formatPrice(lvl.price, spec.priceDecimals)}</span>
                    <span
                      className={`text-[10px] font-sans uppercase ${
                        lvl.kind === 'resistance' ? 'text-red-400' : 'text-emerald-400'
                      }`}
                    >
                      {lvl.kind}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500 py-4">Not enough bars to compute Square of 9 levels.</div>
            )}
          </div>

          <div className="border-t border-slate-800/80 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Gann Time Cycle Markers
            </h3>
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-xs">
              {(gann?.timeCycles ?? []).map((tc) => {
                const remaining = tc.targetIndex - (candles.length - 1);
                return (
                  <div key={tc.label} className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2">
                    <div className="text-sky-300 font-semibold">{tc.label} bars</div>
                    <div className="text-[10px] font-sans text-slate-500">
                      {remaining > 0 ? `In ${remaining} bars` : remaining === 0 ? 'Turn bar NOW' : `${Math.abs(remaining)} bars ago`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Detected Patterns List */}
        <div className="xl:col-span-2 bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Detected Patterns & Structure ({filteredPatterns.length})
              </h3>
            </div>
            <div className="flex flex-wrap gap-1">
              {(['all', 'chart', 'harmonic', 'candlestick', 'smc'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setPatternFilter(cat)}
                  className={`px-2 py-0.5 rounded text-[10px] uppercase font-medium border ${
                    patternFilter === cat
                      ? 'border-violet-500/50 bg-violet-500/15 text-violet-300'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filteredPatterns.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
              {filteredPatterns.map((p) => (
                <div
                  key={p.id}
                  className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {p.bias === 'bullish' ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : p.bias === 'bearish' ? (
                        <TrendingDown className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      ) : (
                        <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-white truncate">{p.name}</span>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 shrink-0">
                      {p.confidence}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{p.detail}</div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono tabular-nums pt-0.5">
                    {p.triggerPrice !== undefined && (
                      <span className="text-sky-300">
                        Trig {formatPrice(p.triggerPrice, spec.priceDecimals)}
                      </span>
                    )}
                    {p.invalidationPrice !== undefined && (
                      <span className="text-red-400">
                        Inv {formatPrice(p.invalidationPrice, spec.priceDecimals)}
                      </span>
                    )}
                    {p.targetPrice !== undefined && (
                      <span className="text-emerald-400">
                        Tgt {formatPrice(p.targetPrice, spec.priceDecimals)}
                      </span>
                    )}
                    <span className="text-slate-500 uppercase font-sans">{p.category}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-10 text-center">
              No patterns matched in the current category. Switch filter to All or wait for new swing structures.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
