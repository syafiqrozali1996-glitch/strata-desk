import { useMemo, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  PATTERN_CATALOG,
  PATTERN_FAMILIES,
  type ExtendedPatternHit,
  type PatternFamily,
} from '../lib/patternCatalog';

interface PatternsPopoverProps {
  open: boolean;
  onClose: () => void;
  hits: ExtendedPatternHit[];
  onExplainPattern?: (hit: ExtendedPatternHit) => void;
  onSelectPattern?: (hit: ExtendedPatternHit) => void;
}

export function PatternsPopover({
  open,
  onClose,
  hits,
  onExplainPattern,
  onSelectPattern,
}: PatternsPopoverProps) {
  const [family, setFamily] = useState<'All' | PatternFamily>('All');
  const [activeOnly, setActiveOnly] = useState(false);
  const [minConf, setMinConf] = useState(60);

  const visible = useMemo(
    () =>
      hits.filter((h) => {
        if (family !== 'All' && h.family !== family) return false;
        if (activeOnly && !h.active) return false;
        if (h.confidence < minConf) return false;
        return true;
      }),
    [hits, family, activeOnly, minConf]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] sm:max-h-[82vh] bg-[#0E1522] border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Pattern Scanner ({hits.length} detected / {PATTERN_CATALOG.length} catalog)
            </h3>
            <p className="text-[11px] text-slate-400">
              Classical, Harmonic, Candlestick, SMC/Liquidity, Wyckoff/Elliott &amp; Divergences.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-white cursor-pointer"
            aria-label="Close pattern scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3.5 sm:px-5 py-3 border-b border-slate-800 bg-[#0B0F17]/70 space-y-2.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            {(['All', ...PATTERN_FAMILIES] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFamily(f)}
                className={`px-2.5 py-1 text-[11px] rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  family === f
                    ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                    : 'border-slate-800 bg-[#080C12] text-slate-400 hover:text-slate-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => setActiveOnly(e.target.checked)}
                className="accent-[#0EA5E9]"
              />
              <span>Active setups only (last 12 bars)</span>
            </label>
            <label className="flex items-center gap-2">
              <span>Min confidence</span>
              <input
                type="range"
                min={50}
                max={90}
                step={5}
                value={minConf}
                onChange={(e) => setMinConf(Number(e.target.value))}
                className="accent-[#0EA5E9]"
              />
              <span className="font-mono text-white w-8">{minConf}%</span>
            </label>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
          {visible.length === 0 ? (
            <div className="p-8 text-xs text-slate-500 text-center">
              No patterns meet your current filter criteria on this chart window.
            </div>
          ) : (
            visible.map((hit) => (
              <div
                key={hit.id}
                onClick={() => onSelectPattern?.(hit)}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-800/40 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-white">{hit.name}</span>
                    <span
                      className={`font-mono text-[10px] font-semibold uppercase ${
                        hit.bias === 'bullish'
                          ? 'text-emerald-400'
                          : hit.bias === 'bearish'
                            ? 'text-red-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {hit.bias}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">{hit.family}</span>
                    {hit.active && (
                      <span className="text-[10px] font-mono text-amber-300">ACTIVE</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {hit.description}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs text-white tabular-nums">
                    {hit.confidence}%
                  </span>
                  {onExplainPattern && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onExplainPattern(hit);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] rounded border border-slate-700 bg-[#161F30] text-[#38BDF8] hover:border-[#0EA5E9] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>AI</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
