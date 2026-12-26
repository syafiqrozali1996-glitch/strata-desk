import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Power, RefreshCw, Webhook } from 'lucide-react';
import { ASSET_CLASS_LABELS } from '../lib/constants';
import { formatCurrency } from '../lib/formatters';
import type {
  AssetClass,
  BrokerProfile,
  DataHubConnectorStatus,
  TradingViewWebhookEvent,
} from '../types/trading';

interface BrokerSyncFeedback {
  ok: boolean;
  equity?: number;
  openPositionsCount?: number;
  status?: string;
  mode?: string;
  error?: string;
  syncedAt?: string;
}

interface BrokersViewProps {
  brokers: BrokerProfile[];
  onToggleConnect: (brokerId: string) => void;
  onToggleRouting: (brokerId: string) => void;
  onToggleMode: (brokerId: string) => void;
  onRefreshStatus: () => Promise<void>;
  onSyncAccount: (brokerId: string, mode: 'paper' | 'live') => Promise<BrokerSyncFeedback>;
}

export function BrokersView({
  brokers,
  onToggleConnect,
  onToggleRouting,
  onToggleMode,
  onRefreshStatus,
  onSyncAccount,
}: BrokersViewProps) {
  const [filter, setFilter] = useState<'all' | AssetClass>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<Record<string, BrokerSyncFeedback>>({});
  const [armedLiveIds, setArmedLiveIds] = useState<Record<string, boolean>>({});
  const [connectors, setConnectors] = useState<DataHubConnectorStatus[]>([]);
  const [tvEvents, setTvEvents] = useState<TradingViewWebhookEvent[]>([]);
  const [tvConfigured, setTvConfigured] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [hubLoading, setHubLoading] = useState(false);

  const loadDataHub = useCallback(async () => {
    setHubLoading(true);
    try {
      const [hubResp, tvResp] = await Promise.all([
        fetch('/api/data-hub/status'),
        fetch('/api/webhooks/tradingview/recent'),
      ]);
      if (hubResp.ok) {
        const json = (await hubResp.json()) as { connectors?: DataHubConnectorStatus[] };
        setConnectors(Array.isArray(json.connectors) ? json.connectors : []);
      }
      if (tvResp.ok) {
        const json = (await tvResp.json()) as {
          events?: TradingViewWebhookEvent[];
          secretConfigured?: boolean;
        };
        setTvEvents(Array.isArray(json.events) ? json.events : []);
        setTvConfigured(Boolean(json.secretConfigured));
      }
    } catch {
      // ignore transient network errors
    } finally {
      setHubLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDataHub();
  }, [loadDataHub]);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/tradingview`
      : '/api/webhooks/tradingview';

  const pineTemplate = JSON.stringify(
    {
      secret: 'OPTIONAL_TRADINGVIEW_WEBHOOK_SECRET',
      symbol: '{{ticker}}',
      action: '{{strategy.order.action}}',
      price: '{{close}}',
      timeframe: '{{interval}}',
      message: 'FCPO / MNQ / BTC Pine alert',
    },
    null,
    2
  );

  const copyText = (key: string, text: string) => {
    try {
      void navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const visible = filter === 'all' ? brokers : brokers.filter((b) => b.assetClass === filter);
  const connectedCount = brokers.filter((b) => b.connected).length;
  const routingEquity = brokers
    .filter((b) => b.connected && b.routingEnabled)
    .reduce((sum, b) => sum + b.equity, 0);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([onRefreshStatus(), loadDataHub()]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSync = async (broker: BrokerProfile) => {
    setSyncingId(broker.id);
    try {
      const result = await onSyncAccount(broker.id, broker.mode);
      setSyncFeedback((prev) => ({
        ...prev,
        [broker.id]: {
          ...result,
          syncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      }));
    } finally {
      setSyncingId(null);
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
                  <div className={`mt-0.5 ${broker.mode === 'live' ? 'text-amber-400 font-medium' : 'text-slate-200'}`}>
                    {broker.mode === 'paper' ? 'Paper / Testnet' : 'Live Armed'}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Account · Safety switch</div>
                  <div className="text-slate-300 mt-0.5">
                    {broker.accountLabel} · Max {broker.maxLeverage}×
                  </div>
                  {broker.executionSupported && (
                    <div className="text-[11px] mt-1 text-slate-400">
                      {broker.serverConfigured ? (
                        <span className="text-emerald-400">API keys detected</span>
                      ) : (
                        <span>Keys missing in Settings &gt; Secrets</span>
                      )}
                      {' · '}
                      <span className={broker.liveSafetyUnlocked ? 'text-amber-400' : 'text-slate-500'}>
                        {broker.liveSafetyUnlocked ? 'Live Unlocked' : 'Paper/Testnet default'}
                      </span>
                      {broker.serverConfigured && !broker.liveSafetyUnlocked && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Live toggle locked until{' '}
                          <span className="font-mono text-slate-300">
                            {broker.id.toUpperCase()}_LIVE_ENABLED=&quot;true&quot;
                          </span>{' '}
                          is set in Secrets.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {syncFeedback[broker.id] && (
                <div
                  className={`mt-3 text-[11px] leading-relaxed ${
                    syncFeedback[broker.id].ok ? 'text-emerald-400' : 'text-red-300'
                  }`}
                >
                  {syncFeedback[broker.id].ok
                    ? `Synced ${syncFeedback[broker.id].syncedAt} · ${syncFeedback[broker.id].openPositionsCount ?? 0} open · ${formatCurrency(syncFeedback[broker.id].equity ?? broker.equity)}`
                    : syncFeedback[broker.id].error}
                </div>
              )}

              {broker.executionSupported && broker.liveSafetyUnlocked && broker.mode === 'paper' && (
                <label className="mt-3 flex items-center gap-2 text-[11px] text-amber-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(armedLiveIds[broker.id])}
                    onChange={(e) =>
                      setArmedLiveIds((prev) => ({ ...prev, [broker.id]: e.target.checked }))
                    }
                    className="accent-amber-500 w-3.5 h-3.5"
                  />
                  <span>Confirm live order routing before switching from paper</span>
                </label>
              )}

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
            <div className="pt-3 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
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
                  onClick={() => {
                    if (broker.mode === 'paper' && broker.liveSafetyUnlocked && !armedLiveIds[broker.id]) {
                      return;
                    }
                    onToggleMode(broker.id);
                    if (broker.mode === 'live') {
                      setArmedLiveIds((prev) => ({ ...prev, [broker.id]: false }));
                    }
                  }}
                  disabled={
                    broker.mode === 'paper' &&
                    (!broker.liveSafetyUnlocked || !armedLiveIds[broker.id])
                  }
                  title={
                    !broker.liveSafetyUnlocked && broker.mode === 'paper'
                      ? `Locked. Set ${broker.id.toUpperCase()}_LIVE_ENABLED="true" in Secrets to unlock live mode.`
                      : broker.mode === 'paper' && !armedLiveIds[broker.id]
                        ? 'Check the confirmation box above before arming live mode'
                        : 'Toggle paper/testnet or live mode'
                  }
                  className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                    broker.mode === 'live'
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {broker.mode === 'paper' ? 'Paper' : 'Live'}
                </button>

                {broker.executionSupported && (
                  <button
                    onClick={() => handleSync(broker)}
                    disabled={!broker.serverConfigured || syncingId === broker.id}
                    title={
                      broker.serverConfigured
                        ? 'Sync live account balance and open positions from broker API'
                        : 'Configure broker credentials in Settings > Secrets first'
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-700/80 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingId === broker.id ? 'animate-spin' : ''}`} />
                    <span>Sync account</span>
                  </button>
                )}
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

      {/* BYO Level 2 Data Hub */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Level 2 Market Data &amp; Exchange Hub
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Public crypto L2 fallback chain runs live with zero keys (Coinbase → Binance → Bybit → OKX → Hyperliquid).
              Paid institutional L2/broker keys belong strictly in server Secrets.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDataHub()}
            disabled={hubLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${hubLoading ? 'animate-spin' : ''}`} />
            <span>Refresh feeds</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {connectors.map((c) => (
            <div
              key={c.id}
              className="border border-slate-800/80 rounded-lg bg-[#0B0F17] p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">{c.name}</span>
                <span
                  className={`text-[11px] font-mono ${
                    c.configured ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {c.tier === 'Free Public'
                    ? 'Free Live'
                    : c.configured
                      ? 'Configured'
                      : 'BYO Secret'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 leading-relaxed">{c.note}</div>
              <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between pt-1">
                <span>{c.markets}</span>
                {c.secretEnvVars.length > 0 && (
                  <span className="truncate max-w-[130px]" title={c.secretEnvVars.join(', ')}>
                    {c.secretEnvVars[0]}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* TradingView Alert Webhook Receiver */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-[#38BDF8]" />
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                TradingView Pine Script Webhook Bridge
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Forward alerts for BMD FCPO, FKLI, DCE/SHFE futures, MNQ, or any TradingView chart straight into Strata Desk.
                {tvConfigured ? ' Secret verification active.' : ' Optional: set TRADINGVIEW_WEBHOOK_SECRET in server Secrets.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDataHub()}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] cursor-pointer whitespace-nowrap"
          >
            Refresh log ({tvEvents.length})
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Webhook Endpoint URL</span>
              <button
                type="button"
                onClick={() => copyText('url', webhookUrl)}
                className="inline-flex items-center gap-1 text-[#38BDF8] hover:text-sky-300 cursor-pointer"
              >
                {copiedKey === 'url' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'url' ? 'Copied' : 'Copy URL'}</span>
              </button>
            </div>
            <div className="font-mono text-[11px] bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-slate-200 break-all">
              {webhookUrl}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-2">
              <span>Pine Alert JSON Message Template</span>
              <button
                type="button"
                onClick={() => copyText('pine', pineTemplate)}
                className="inline-flex items-center gap-1 text-[#38BDF8] hover:text-sky-300 cursor-pointer"
              >
                {copiedKey === 'pine' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'pine' ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
            <pre className="font-mono text-[11px] bg-[#0B0F17] border border-slate-800 rounded-lg p-3 text-slate-300 overflow-x-auto">
              {pineTemplate}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-slate-400">Recent Incoming TradingView Alerts</div>
            <div className="bg-[#0B0F17] border border-slate-800 rounded-lg divide-y divide-slate-800/80 max-h-56 overflow-y-auto">
              {tvEvents.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  No webhook alerts received yet. POST a JSON alert to the URL on the left to test the bridge.
                </div>
              ) : (
                tvEvents.map((ev) => (
                  <div key={ev.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-white">{ev.symbol}</span>{' '}
                      <span
                        className={`font-mono ${
                          ev.action === 'buy'
                            ? 'text-emerald-400'
                            : ev.action === 'sell'
                              ? 'text-red-400'
                              : 'text-slate-300'
                        }`}
                      >
                        {ev.action.toUpperCase()}
                      </span>
                      {ev.price != null && (
                        <span className="font-mono text-slate-300"> @ {ev.price}</span>
                      )}
                      {ev.message && (
                        <div className="text-[11px] text-slate-500 truncate">{ev.message}</div>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                      {new Date(ev.receivedAtIso).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
