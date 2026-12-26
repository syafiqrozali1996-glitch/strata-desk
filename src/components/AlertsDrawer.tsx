import { useState } from 'react';
import { Bell, BellOff, Plus, RotateCcw, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { formatPrice, formatTimeShort } from '../lib/formatters';
import type { AlertRuleKind, DeskAlertRule, InstrumentSpec } from '../types/trading';

interface AlertsDrawerProps {
  open: boolean;
  onClose: () => void;
  instruments: InstrumentSpec[];
  selectedSymbol: string;
  latestPrice: number | null;
  alerts: DeskAlertRule[];
  onAddAlert: (alert: Omit<DeskAlertRule, 'id' | 'createdAtIso'>) => void;
  onToggleAlert: (id: string) => void;
  onResetAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
}

export function AlertsDrawer({
  open,
  onClose,
  instruments,
  selectedSymbol,
  latestPrice,
  alerts,
  onAddAlert,
  onToggleAlert,
  onResetAlert,
  onDeleteAlert,
}: AlertsDrawerProps) {
  const [symbol, setSymbol] = useState<string>(selectedSymbol);
  const [kind, setKind] = useState<AlertRuleKind>('mtf-bull');
  const [targetInput, setTargetInput] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isPriceKind = kind === 'price-above' || kind === 'price-below';
  const activeSpec = instruments.find((i) => i.symbol === symbol);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let targetPrice: number | undefined;
    if (isPriceKind) {
      const parsed = Number(targetInput);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError('Enter a valid target price.');
        return;
      }
      targetPrice = parsed;
    }
    onAddAlert({
      symbol: isPriceKind && symbol === 'ALL' ? selectedSymbol : symbol,
      kind,
      targetPrice,
      enabled: true,
      soundEnabled,
    });
    setTargetInput('');
  };

  return (
    <div className="border border-slate-800/90 rounded-xl bg-[#0F1623] overflow-hidden">
      <div className="px-3.5 sm:px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#38BDF8]" />
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Synced price &amp; MTF setup alerts ({alerts.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Triggers in-app toast &amp; optional chime; saved automatically to your desk profile.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close alerts panel"
          className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800/60 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* Create alert form */}
        <form onSubmit={handleCreate} className="lg:col-span-5 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1 block">
              <span className="text-slate-400">Instrument</span>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
              >
                {!isPriceKind && <option value="ALL">All watched markets</option>}
                {instruments.map((inst) => (
                  <option key={inst.symbol} value={inst.symbol}>
                    {inst.symbol}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="text-slate-400">Condition</span>
              <select
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as AlertRuleKind;
                  setKind(next);
                  if ((next === 'price-above' || next === 'price-below') && symbol === 'ALL') {
                    setSymbol(selectedSymbol);
                  }
                  if ((next === 'price-above' || next === 'price-below') && !targetInput && latestPrice) {
                    setTargetInput(latestPrice.toFixed(activeSpec?.priceDecimals ?? 2));
                  }
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="mtf-bull">5m/15m MTF Bull</option>
                <option value="mtf-bear">5m/15m MTF Bear</option>
                <option value="price-above">Price crosses above</option>
                <option value="price-below">Price crosses below</option>
              </select>
            </label>
          </div>

          {isPriceKind && (
            <label className="space-y-1 block">
              <span className="text-slate-400">Target price</span>
              <input
                type="number"
                step="any"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder={latestPrice ? String(latestPrice) : 'Enter price'}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 font-mono text-slate-200 focus:outline-none focus:border-sky-500"
              />
            </label>
          )}

          {error && <div className="text-[11px] text-red-300">{error}</div>}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Chime on' : 'Muted'}</span>
            </button>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0EA5E9] text-slate-950 font-semibold hover:bg-[#38BDF8] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add alert</span>
            </button>
          </div>
        </form>

        {/* Active alerts list */}
        <div className="lg:col-span-7">
          {alerts.length === 0 ? (
            <div className="h-full min-h-[110px] border border-dashed border-slate-800 rounded-lg flex items-center justify-center text-xs text-slate-500 px-4 text-center">
              No alerts set yet. Add a price level or MTF setup alert on the left.
            </div>
          ) : (
            <div className="border border-slate-800/80 rounded-lg bg-[#0B0F17] divide-y divide-slate-800/60 max-h-52 overflow-y-auto">
              {alerts.map((a) => {
                const dec = instruments.find((i) => i.symbol === a.symbol)?.priceDecimals ?? 2;
                const desc =
                  a.kind === 'price-above'
                    ? `≥ ${formatPrice(a.targetPrice ?? 0, dec)}`
                    : a.kind === 'price-below'
                      ? `≤ ${formatPrice(a.targetPrice ?? 0, dec)}`
                      : a.kind === 'mtf-bull'
                        ? '5m/15m MTF Bull confirmed'
                        : '5m/15m MTF Bear confirmed';
                return (
                  <div key={a.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-white">{a.symbol}</span>
                        <span className={a.triggeredAtIso ? 'text-amber-300' : 'text-slate-400'}>
                          {desc}
                        </span>
                      </div>
                      {a.triggeredAtIso && (
                        <div className="text-[10px] text-amber-400/80 mt-0.5">
                          Triggered at {formatTimeShort(a.triggeredAtIso)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {a.triggeredAtIso && (
                        <button
                          type="button"
                          onClick={() => onResetAlert(a.id)}
                          title="Re-arm alert"
                          className="p-1 text-slate-400 hover:text-sky-300 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleAlert(a.id)}
                        title={a.enabled ? 'Pause alert' : 'Enable alert'}
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        {a.enabled ? <Bell className="w-3.5 h-3.5 text-emerald-400" /> : <BellOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAlert(a.id)}
                        title="Delete alert"
                        className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
