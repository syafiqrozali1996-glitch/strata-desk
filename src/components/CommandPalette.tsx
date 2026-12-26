import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { InstrumentSpec, NavSection } from '../types/trading';
import { REGION_LABELS } from '../lib/constants';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  instruments: InstrumentSpec[];
  onSelectSymbol: (symbol: string) => void;
  onNavigate: (section: NavSection) => void;
  onOpenIndicators?: () => void;
}

const NAV_ACTIONS: Array<{ id: NavSection; label: string; hint: string }> = [
  { id: 'desk', label: 'Live Desk', hint: 'Superchart, depth & order ticket' },
  { id: 'quant', label: 'Quant Lab', hint: 'Regime, Hurst, entropy & confluence' },
  { id: 'gann', label: 'Gann Studio', hint: 'Square of 9, fans & time cycles' },
  { id: 'indicators', label: 'Indicator Builder', hint: 'Custom formula scripts' },
  { id: 'improve', label: 'Self-Improve', hint: 'AI reflection & walk-forward gate' },
  { id: 'brains', label: 'AI Brains', hint: 'Strata Quant Engine & multi-LLM' },
  { id: 'brokers', label: 'Brokers & Data Hub', hint: 'Prop firms, L2 feeds & TradingView webhook' },
  { id: 'risk', label: 'Risk Guard', hint: 'Prop drawdown rules & kill switch' },
  { id: 'backtester', label: 'Backtester & Leaderboard', hint: '44 strategies, $100+, Monte Carlo' },
  { id: 'journal', label: 'Journal', hint: 'Trade history & analytics' },
];

export function CommandPalette({
  open,
  onClose,
  instruments,
  onSelectSymbol,
  onNavigate,
  onOpenIndicators,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const filteredSymbols = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return instruments.slice(0, 14);
    return instruments
      .filter(
        (i) =>
          i.symbol.toLowerCase().includes(q) ||
          i.name.toLowerCase().includes(q) ||
          (i.exchange ?? '').toLowerCase().includes(q) ||
          (i.region ? REGION_LABELS[i.region].toLowerCase().includes(q) : false)
      )
      .slice(0, 16);
  }, [instruments, query]);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_ACTIONS.slice(0, 6);
    return NAV_ACTIONS.filter(
      (n) => n.label.toLowerCase().includes(q) || n.hint.toLowerCase().includes(q)
    );
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-10 sm:pt-20 px-2.5 sm:px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#0E1522] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbol (FCPO, Samsung, MNQ, BTC), region, or workspace..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-white cursor-pointer"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-3">
          {onOpenIndicators && (!query || 'indicators fx study'.includes(query.toLowerCase())) && (
            <button
              type="button"
              onClick={() => {
                onOpenIndicators();
                onClose();
              }}
              className="w-full px-3 py-2 rounded-lg text-left text-xs bg-[#0EA5E9]/10 border border-[#0EA5E9]/30 text-[#38BDF8] hover:bg-[#0EA5E9]/20 cursor-pointer flex items-center justify-between"
            >
              <span className="font-semibold">Open Indicators Library (fx · 68 studies)</span>
              <span className="font-mono text-[10px]">fx</span>
            </button>
          )}

          <div>
            <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Markets ({filteredSymbols.length})
            </div>
            <div className="space-y-0.5">
              {filteredSymbols.map((inst) => (
                <button
                  key={inst.symbol}
                  type="button"
                  onClick={() => {
                    onSelectSymbol(inst.symbol);
                    onNavigate('desk');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2 hover:bg-slate-800/70 cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-white">{inst.symbol}</span>
                    <span className="text-xs text-slate-400 ml-2 truncate">{inst.name}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                    {inst.exchange || inst.assetClass}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {filteredNav.length > 0 && (
            <div>
              <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Navigation
              </div>
              <div className="space-y-0.5">
                {filteredNav.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onClose();
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2 hover:bg-slate-800/70 cursor-pointer"
                  >
                    <span className="text-xs font-medium text-slate-200 shrink-0">{item.label}</span>
                    <span className="text-[11px] text-slate-500 hidden sm:inline truncate">{item.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
