import { useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Search, Star, Trash2, X } from 'lucide-react';
import {
  INDICATOR_CATALOG,
  INDICATOR_META_MAP,
  type ActiveIndicatorInstance,
  type IndicatorCategory,
} from '../lib/indicatorRegistry';

interface IndicatorsModalProps {
  open: boolean;
  onClose: () => void;
  activeInstances: ActiveIndicatorInstance[];
  favorites: string[];
  onToggleFavorite: (id: string) => void;
  onAddInstance: (id: string) => void;
  onRemoveInstance: (instanceId: string) => void;
  onToggleVisible: (instanceId: string) => void;
  onUpdateParam: (instanceId: string, key: string, value: number) => void;
}

const CATEGORIES: Array<'All' | 'Favorites' | 'Active' | IndicatorCategory> = [
  'All',
  'Favorites',
  'Active',
  'Trend & MAs',
  'Momentum',
  'Volatility',
  'Volume & Structure',
];

export function IndicatorsModal({
  open,
  onClose,
  activeInstances,
  favorites,
  onToggleFavorite,
  onAddInstance,
  onRemoveInstance,
  onToggleVisible,
  onUpdateParam,
}: IndicatorsModalProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDICATOR_CATALOG.filter((m) => {
      if (category === 'Favorites' && !favorites.includes(m.id)) return false;
      if (category === 'Active' && !activeInstances.some((i) => i.id === m.id)) return false;
      if (
        category !== 'All' &&
        category !== 'Favorites' &&
        category !== 'Active' &&
        m.category !== category
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.shortName.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
  }, [query, category, favorites, activeInstances]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] sm:max-h-[82vh] bg-[#0E1522] border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Indicators &amp; Studies ({INDICATOR_CATALOG.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Add multiple instances with custom lengths. Star favorites for quick access.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-white cursor-pointer"
            aria-label="Close indicators modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3.5 sm:px-5 py-3 border-b border-slate-800/80 space-y-2.5 bg-[#0B0F17]/70">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search RSI, Hull MA, Supertrend, VRVP, Fisher, Klinger, Squeeze..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#080C12] border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-[#0EA5E9]"
            />
          </div>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-[11px] rounded border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  category === cat
                    ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                    : 'border-slate-800 bg-[#080C12] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat === 'Active' ? `Active (${activeInstances.length})` : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-800/80">
          <div className="md:col-span-7 overflow-y-auto divide-y divide-slate-800/60 max-h-[50vh]">
            {filtered.map((meta) => {
              const fav = favorites.includes(meta.id);
              const count = activeInstances.filter((i) => i.id === meta.id).length;
              return (
                <div
                  key={meta.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(meta.id)}
                      className="text-slate-500 hover:text-amber-400 cursor-pointer shrink-0"
                      aria-label={`Favorite ${meta.name}`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${fav ? 'fill-amber-400 text-amber-400' : ''}`}
                      />
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate flex items-center gap-2">
                        <span>{meta.name}</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {meta.placement === 'overlay' ? 'overlay' : 'pane'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{meta.description}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddInstance(meta.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-700 bg-[#161F30] text-slate-200 hover:border-[#0EA5E9] hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{count > 0 ? `Add (${count})` : 'Add'}</span>
                  </button>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="p-6 text-xs text-slate-500 text-center">
                No indicators match &ldquo;{query}&rdquo;.
              </div>
            )}
          </div>

          <div className="md:col-span-5 p-3.5 space-y-2.5 overflow-y-auto max-h-[50vh] bg-[#0B0F17]/50">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Active on Chart ({activeInstances.length})
            </div>
            {activeInstances.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">
                Click <strong>Add</strong> on any indicator to overlay it or add a synchronized oscillator sub-pane.
              </div>
            ) : (
              activeInstances.map((inst) => {
                const meta = INDICATOR_META_MAP[inst.id];
                if (!meta) return null;
                return (
                  <div
                    key={inst.instanceId}
                    className="p-2.5 rounded-lg border border-slate-800 bg-[#080C12] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="text-xs font-medium text-white truncate">
                          {meta.shortName}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {meta.placement}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleVisible(inst.instanceId)}
                          className="p-1 text-slate-400 hover:text-white cursor-pointer"
                          title={inst.visible ? 'Hide' : 'Show'}
                        >
                          {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveInstance(inst.instanceId)}
                          className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                          title="Remove indicator"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {meta.params.length > 0 && (
                      <div className="grid grid-cols-2 gap-2">
                        {meta.params.map((ps) => (
                          <label key={ps.key} className="text-[10px] text-slate-400 space-y-0.5">
                            <span>{ps.label}</span>
                            <input
                              type="number"
                              min={ps.min}
                              max={ps.max}
                              step={ps.step}
                              value={inst.params[ps.key] ?? ps.defaultValue}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val)) {
                                  onUpdateParam(
                                    inst.instanceId,
                                    ps.key,
                                    Math.max(ps.min, Math.min(ps.max, val))
                                  );
                                }
                              }}
                              className="w-full px-2 py-1 text-[11px] font-mono rounded bg-[#0E1522] border border-slate-800 text-white focus:outline-none focus:border-[#0EA5E9]"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
