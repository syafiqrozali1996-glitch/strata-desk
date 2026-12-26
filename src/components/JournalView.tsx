import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Search, Trash2 } from 'lucide-react';
import { ASSET_CLASS_LABELS } from '../lib/constants';
import { exportTradesCsv, formatCurrency, formatDuration, formatPrice, formatTimeShort } from '../lib/formatters';
import { computeJournalAnalytics } from '../lib/quantAnalytics';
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
  const analytics = useMemo(() => computeJournalAnalytics(filtered), [filtered]);

  const equityCurve = useMemo(() => {
    const chrono = [...filtered].sort(
      (a, b) => Date.parse(a.closedAtIso) - Date.parse(b.closedAtIso)
    );
    let cum = 0;
    return chrono.map((t, i) => {
      cum += t.pnl;
      return {
        idx: i + 1,
        label: formatTimeShort(t.closedAtIso),
        equity: Number(cum.toFixed(2)),
        symbol: t.symbol,
      };
    });
  }, [filtered]);

  const rHistogram = useMemo(() => {
    const bins = [
      { label: '≤-2R', min: -Infinity, max: -2, count: 0, pos: false },
      { label: '-2..-1R', min: -2, max: -1, count: 0, pos: false },
      { label: '-1..0R', min: -1, max: 0, count: 0, pos: false },
      { label: '0..1R', min: 0, max: 1, count: 0, pos: true },
      { label: '1..2R', min: 1, max: 2, count: 0, pos: true },
      { label: '≥2R', min: 2, max: Infinity, count: 0, pos: true },
    ];
    for (const t of filtered) {
      const b = bins.find((bin) => t.rMultiple >= bin.min && t.rMultiple < bin.max) ?? bins[bins.length - 1];
      b.count += 1;
    }
    return bins;
  }, [filtered]);

  const symbolBreakdown = useMemo(() => {
    const map = new Map<string, { symbol: string; trades: number; wins: number; net: number; rSum: number }>();
    for (const t of filtered) {
      const cur = map.get(t.symbol) ?? { symbol: t.symbol, trades: 0, wins: 0, net: 0, rSum: 0 };
      cur.trades += 1;
      if (t.pnl > 0) cur.wins += 1;
      cur.net += t.pnl;
      cur.rSum += t.rMultiple;
      map.set(t.symbol, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.net - a.net)
      .slice(0, 6);
  }, [filtered]);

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

      {/* Cumulative Equity Curve & R-Multiple Histogram */}
      {filtered.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 border border-slate-800/80 rounded-xl bg-[#111827] p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Cumulative realized equity curve
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Chronological net P&amp;L trajectory across filtered executions
                </p>
              </div>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {formatCurrency(netPnl, true)}
              </span>
            </div>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={equityCurve} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="journalEqFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={netPnl >= 0 ? '#0ECB81' : '#F6465D'} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={netPnl >= 0 ? '#0ECB81' : '#F6465D'} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.14)' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
                  tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <ReferenceLine y={0} stroke="rgba(148,163,184,0.3)" />
                <Tooltip
                  formatter={(v: unknown) => [formatCurrency(Number(v), true), 'Cumulative P&L']}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid rgba(148,163,184,0.22)',
                    borderRadius: 8,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="equity"
                  stroke={netPnl >= 0 ? '#0ECB81' : '#F6465D'}
                  strokeWidth={2}
                  fill="url(#journalEqFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="xl:col-span-5 border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">R-Multiple distribution</h3>
              <p className="text-xs text-slate-400 mt-0.5">Count of trades by risk-adjusted return</p>
            </div>
            <ResponsiveContainer width="100%" height={115}>
              <BarChart data={rHistogram} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 9.5, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.14)' }}
                  tickLine={false}
                />
                <YAxis hide allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid rgba(148,163,184,0.22)',
                    borderRadius: 8,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                  {rHistogram.map((b) => (
                    <Cell key={b.label} fill={b.pos ? '#10B981' : '#EF4444'} fillOpacity={0.85} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div className="border-t border-slate-800/80 pt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
              {symbolBreakdown.map((s) => (
                <div key={s.symbol} className="px-2 py-1.5 rounded bg-[#0B0F17] border border-slate-800/80">
                  <div className="flex items-center justify-between text-slate-200 font-semibold">
                    <span>{s.symbol}</span>
                    <span className="text-[10px] text-slate-500">{s.trades}T</span>
                  </div>
                  <div className={s.net >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {formatCurrency(s.net, true)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Time-of-Day Expectancy & Asset-Class Breakdown */}
      {filtered.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 border border-slate-800/80 rounded-xl bg-[#111827] p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Time-of-day expectancy ($ / trade)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Average net P&amp;L grouped by local hour of exit
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {analytics.hourlyBuckets.length} active hours
              </span>
            </div>
            <ResponsiveContainer width="100%" height={190}>
              <BarChart data={analytics.hourlyBuckets} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.14)' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
                  tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                />
                <ReferenceLine y={0} stroke="rgba(148,163,184,0.3)" />
                <Tooltip
                  formatter={(value: unknown, _name: unknown, item: { payload?: { trades?: number; winRate?: number } }) => [
                    `${formatCurrency(Number(value), true)} · ${item?.payload?.trades ?? 0} trades · ${item?.payload?.winRate ?? 0}% win`,
                    'Expectancy',
                  ]}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid rgba(148,163,184,0.22)',
                    borderRadius: 8,
                    fontSize: 11,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Bar dataKey="expectancy" radius={[4, 4, 0, 0]}>
                  {analytics.hourlyBuckets.map((entry) => (
                    <Cell
                      key={entry.hour}
                      fill={entry.expectancy >= 0 ? '#10B981' : '#EF4444'}
                      fillOpacity={0.82}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="xl:col-span-5 border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80">
              <h3 className="font-display text-sm font-semibold text-white">
                Asset-class expectancy heatmap
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Cross-market edge comparison across filtered ledger
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                    <th className="text-left px-4 py-2">Market</th>
                    <th className="text-right px-2 py-2">N</th>
                    <th className="text-right px-2 py-2">Win</th>
                    <th className="text-right px-2 py-2">PF</th>
                    <th className="text-right px-2 py-2">Exp</th>
                    <th className="text-right px-4 py-2">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {analytics.assetRows.map((row) => (
                    <tr
                      key={row.assetClass}
                      className={
                        row.trades === 0
                          ? 'opacity-45'
                          : row.netPnl > 0
                            ? 'bg-emerald-950/20'
                            : 'bg-red-950/20'
                      }
                    >
                      <td className="px-4 py-3 font-sans text-white font-medium">
                        {ASSET_CLASS_LABELS[row.assetClass]}
                      </td>
                      <td className="px-2 py-3 text-right text-slate-300">{row.trades}</td>
                      <td className="px-2 py-3 text-right text-slate-200">
                        {row.trades > 0 ? `${row.winRate.toFixed(0)}%` : '—'}
                      </td>
                      <td className="px-2 py-3 text-right text-slate-200">
                        {row.trades > 0 ? row.profitFactor.toFixed(2) : '—'}
                      </td>
                      <td
                        className={`px-2 py-3 text-right ${
                          row.expectancy >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {row.trades > 0 ? formatCurrency(row.expectancy, true) : '—'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold ${
                          row.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {row.trades > 0 ? formatCurrency(row.netPnl, true) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
