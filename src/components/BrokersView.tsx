import { useState } from 'react';
import { Power, RefreshCw } from 'lucide-react';
import { ASSET_CLASS_LABELS } from '../lib/constants';
import { formatCurrency } from '../lib/formatters';
import type { AssetClass, BrokerProfile } from '../types/trading';

interface BrokersViewProps {
  brokers: BrokerProfile[];
  onToggleConnect: (brokerId: string) => void;
  onToggleRouting: (brokerId: string) => void;
  onToggleMode: (brokerId: string) => void;
  onRefreshStatus: () => Promise<void>;
}

export function BrokersView({
  brokers,
  onToggleConnect,
  onToggleRouting,
  onToggleMode,
  onRefreshStatus,
}: BrokersViewProps) {
  const [filter, setFilter] = useState<'all' | AssetClass>('all');
  const [refreshing, setRefreshing] = useState(false);

  const visible = filter === 'all' ? brokers : brokers.filter((b) => b.assetClass === filter);
  const connectedCount = brokers.filter((b) => b.connected).length;
  const routingEquity = brokers
    .filter((b) => b.connected && b.routingEnabled)
    .reduce((sum, b) => sum + b.equity, 0);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Header */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Multi-broker &amp; prop firm routing
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            {connectedCount} of {brokers.length} adapters connected ·{' '}
            <span className="font-mono tabular-nums text-slate-200">{formatCurrency(routingEquity)}</span>{' '}
            allocated across enabled routes. Live broker secrets are read strictly from server environment variables.
          </p>
        </div>

        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Sync server status</span>
        </button>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800/80 w-fit overflow-x-auto">
        {(['all', 'stocks', 'crypto', 'futures', 'prop'] as const).map((cls) => (
          <button
            key={cls}
            onClick={() => setFilter(cls)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              filter === cls ? 'bg-[#1C273B] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {ASSET_CLASS_LABELS[cls]}
          </button>
        ))}
      </div>

      {/* Broker Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visible.map((broker) => (
          <div
            key={broker.id}
            className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">{broker.name}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {ASSET_CLASS_LABELS[broker.assetClass]} · {broker.venue}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    broker.connected ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {broker.connected ? 'Connected' : 'Standby'}
                </span>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/70 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Account equity</div>
                  <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                    {formatCurrency(broker.equity)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Execution mode</div>
                  <div className="text-slate-200 mt-0.5">
                    {broker.mode === 'paper' ? 'Paper Simulation' : 'Live Server Key'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Account · Adapter note</div>
                  <div className="text-slate-300 mt-0.5">
                    {broker.accountLabel} · Max {broker.maxLeverage}×
                  </div>
                </div>
              </div>

              {/* Prop Firm Rule Compliance Breakdown */}
              {broker.propRules && (
                <div className="mt-4 pt-3 border-t border-slate-800/70 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Prop rule compliance</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {broker.propRules.currentTradingDays}/{broker.propRules.minTradingDays} min days
                    </span>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Consistency ratio cap</span>
                      <span
                        className={`font-mono tabular-nums ${
                          broker.propRules.highestDaySharePct > broker.propRules.consistencyCapPct
                            ? 'text-red-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {broker.propRules.highestDaySharePct}% / {broker.propRules.consistencyCapPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          broker.propRules.highestDaySharePct > broker.propRules.consistencyCapPct
                            ? 'bg-red-500'
                            : 'bg-sky-500'
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            (broker.propRules.highestDaySharePct / broker.propRules.consistencyCapPct) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-400">
                    <div>
                      Target <span className="font-mono tabular-nums text-slate-200">{broker.propRules.profitTargetPct}%</span>
                    </div>
                    <div>
                      Daily DD <span className="font-mono tabular-nums text-slate-200">{broker.propRules.dailyLossLimitPct}%</span>
                    </div>
                    <div>
                      Max DD <span className="font-mono tabular-nums text-slate-200">{broker.propRules.maxTrailingDrawdownPct}%</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Controls */}
            <div className="pt-3 border-t border-slate-800/70 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onToggleConnect(broker.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    broker.connected
                      ? 'border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B]'
                      : 'border-[#0EA5E9]/50 bg-[#0EA5E9]/15 text-sky-300 hover:bg-[#0EA5E9]/25'
                  }`}
                >
                  <Power className="w-3 h-3" />
                  <span>{broker.connected ? 'Disconnect' : 'Connect'}</span>
                </button>

                <button
                  onClick={() => onToggleMode(broker.id)}
                  disabled={!broker.serverConfigured && broker.mode === 'paper'}
                  title={
                    !broker.serverConfigured && broker.mode === 'paper'
                      ? 'Configure broker credentials in server environment variables to switch to live mode'
                      : 'Toggle paper or live adapter mode'
                  }
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {broker.mode === 'paper' ? 'Paper' : 'Live'}
                </button>
              </div>

              <label className="flex items-center gap-1.5 text-xs text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={broker.routingEnabled}
                  disabled={!broker.connected}
                  onChange={() => onToggleRouting(broker.id)}
                  className="accent-[#0EA5E9] w-3.5 h-3.5"
                />
                <span>Route</span>
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
