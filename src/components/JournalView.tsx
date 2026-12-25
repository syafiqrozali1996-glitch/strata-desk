import { useMemo, useState } from 'react';
import { Download, Search, Trash2 } from 'lucide-react';
import { ASSET_CLASS_LABELS } from '../lib/constants';
import { exportTradesCsv, formatCurrency, formatDuration, formatPrice, formatTimeShort } from '../lib/formatters';
import type { AssetClass, InstrumentSpec, TradeRecord } from '../types/trading';

interface JournalViewProps {
  trades: TradeRecord[];
  instruments: InstrumentSpec[];
  onDeleteTrade: (id: string) => void;
}

export function JournalView({ trades, instruments, onDeleteTrade }: JournalViewProps) {
  const [classFilter, setClassFilter] = useState<'all' | AssetClass>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'win' | 'loss'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trades.filter((t) => {
      if (classFilter !== 'all' && t.assetClass !== classFilter) return false;
      if (outcomeFilter === 'win' && t.pnl <= 0) return false;
      if (outcomeFilter === 'loss' && t.pnl > 0) return false;
      if (
        q &&
        !t.symbol.toLowerCase().includes(q) &&
        !t.brokerId.toLowerCase().includes(q) &&
        !t.exitReason.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [trades, classFilter, outcomeFilter, search]);

  const netPnl = filtered.reduce((s, t) => s + t.pnl, 0);
  const avgSlippage =
    filtered.length > 0 ? filtered.reduce((s, t) => s + t.slippageBps, 0) / filtered.length : 0;
  const totalFees = filtered.reduce((s, t) => s + t.fees, 0);

  return (
    <div className="space-y-6">
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 text-xs">
          <div>
            <div className="text-slate-500">Filtered trades</div>
            <div className="font-mono tabular-nums text-base font-semibold text-white mt-0.5">
              {filtered.length}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Net realized P&amp;L</div>
            <div className={`font-mono tabular-nums text-base font-semibold mt-0.5 ${netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {formatCurrency(netPnl, true)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Avg slippage</div>
            <div className="font-mono tabular-nums text-base font-semibold text-white mt-0.5">
              {avgSlippage.toFixed(2)} bps
            </div>
          </div>
          <div>
            <div className="text-slate-500">Commissions</div>
            <div className="font-mono tabular-nums text-base font-semibold text-slate-300 mt-0.5">
              {formatCurrency(totalFees)}
            </div>
          </div>
        </div>

        <button
          onClick={() => exportTradesCsv(filtered)}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-1 rounded-lg bg-[#111827] border border-slate-800/80">
            {(['all', 'stocks', 'crypto', 'futures', 'prop'] as const).map((cls) => (
              <button
                key={cls}
                onClick={() => setClassFilter(cls)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  classFilter === cls ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ASSET_CLASS_LABELS[cls]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 p-1 rounded-lg bg-[#111827] border border-slate-800/80">
            {(['all', 'win', 'loss'] as const).map((o) => (
              <button
                key={o}
                onClick={() => setOutcomeFilter(o)}
                className={`px-2.5 py-1 text-xs rounded-md capitalize transition-colors cursor-pointer ${
                  outcomeFilter === o ? 'bg-[#1C273B] text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {o === 'all' ? 'All outcomes' : o === 'win' ? 'Winners' : 'Losers'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter symbol, broker, reason..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#111827] border border-slate-800 text-white placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-400">
            No trades match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                  <th className="text-left px-5 py-2.5">Time</th>
                  <th className="text-left px-3 py-2.5">Instrument</th>
                  <th className="text-left px-3 py-2.5">Side</th>
                  <th className="text-right px-3 py-2.5">Entry / Exit</th>
                  <th className="text-right px-3 py-2.5">Hold</th>
                  <th className="text-right px-3 py-2.5">Slip</th>
                  <th className="text-right px-3 py-2.5">R</th>
                  <th className="text-right px-3 py-2.5">Net P&amp;L</th>
                  <th className="text-left px-3 py-2.5">Exit reason</th>
                  <th className="text-right px-5 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {filtered.map((t) => {
                  const spec = instruments.find((i) => i.symbol === t.symbol);
                  const dec = spec?.priceDecimals ?? 2;
                  return (
                    <tr key={t.id} className="hover:bg-[#161F30]/60 transition-colors">
                      <td className="px-5 py-3 text-slate-400 whitespace-nowrap">
                        {formatTimeShort(t.closedAtIso)}
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="text-white font-medium">{t.symbol}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.brokerId} · v{t.strategyVersion}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 font-sans font-medium ${
                          t.side === 'long' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {t.side === 'long' ? 'Long' : 'Short'}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-300 whitespace-nowrap">
                        {formatPrice(t.entryPrice, dec)} / {formatPrice(t.exitPrice, dec)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-400 whitespace-nowrap">
                        {formatDuration(t.holdSeconds)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-400 whitespace-nowrap">
                        {t.slippageBps.toFixed(1)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right ${
                          t.rMultiple >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {t.rMultiple >= 0 ? '+' : ''}
                        {t.rMultiple.toFixed(2)}R
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold whitespace-nowrap ${
                          t.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {formatCurrency(t.pnl, true)}
                      </td>
                      <td className="px-3 py-3 font-sans text-slate-400 whitespace-nowrap">
                        {t.exitReason}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => onDeleteTrade(t.id)}
                          aria-label={`Delete trade ${t.symbol}`}
                          className="p-1 text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
