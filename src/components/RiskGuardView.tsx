import { AlertOctagon, ShieldCheck } from 'lucide-react';
import { formatCurrency, formatPct } from '../lib/formatters';
import type { OpenPosition, RiskConfig } from '../types/trading';

interface RiskGuardViewProps {
  riskConfig: RiskConfig;
  totalEquity: number;
  dailyPnl: number;
  trailingDrawdownPct: number;
  consecutiveLosses: number;
  openPositions: OpenPosition[];
  currentSpreadBps: number;
  onUpdateRisk: (patch: Partial<RiskConfig>) => void;
  onToggleKillSwitch: () => void;
  onFlattenAll: () => void;
}

export function RiskGuardView({
  riskConfig,
  totalEquity,
  dailyPnl,
  trailingDrawdownPct,
  consecutiveLosses,
  openPositions,
  currentSpreadBps,
  onUpdateRisk,
  onToggleKillSwitch,
  onFlattenAll,
}: RiskGuardViewProps) {
  const dailyLossCapDollars = (totalEquity * riskConfig.maxDailyLossPct) / 100;
  const dailyLossConsumedPct =
    dailyPnl < 0 ? Math.min(100, (Math.abs(dailyPnl) / Math.max(1, dailyLossCapDollars)) * 100) : 0;
  const trailingConsumedPct = Math.min(
    100,
    (trailingDrawdownPct / Math.max(0.1, riskConfig.maxTrailingDrawdownPct)) * 100
  );
  const openHeatPct = Number((openPositions.length * riskConfig.riskPerTradePct).toFixed(2));
  const maxHeatPct = Number((riskConfig.maxOpenPositions * riskConfig.riskPerTradePct).toFixed(2));

  return (
    <div className="space-y-6">
      {/* Kill Switch Banner */}
      <div
        className={`border rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          riskConfig.killSwitchActive
            ? 'border-red-500/50 bg-red-500/10'
            : 'border-slate-800/80 bg-[#111827]'
        }`}
      >
        <div className="flex items-start gap-3">
          {riskConfig.killSwitchActive ? (
            <AlertOctagon className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          )}
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              {riskConfig.killSwitchActive
                ? 'Emergency kill-switch engaged — execution locked'
                : 'Real-time risk guardrails active'}
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Pre-trade checks block any scalp exceeding daily loss, trailing drawdown, spread, consecutive-loss, or prop-firm consistency ceilings.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {openPositions.length > 0 && (
            <button
              onClick={onFlattenAll}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] transition-colors cursor-pointer whitespace-nowrap"
            >
              Flatten positions
            </button>
          )}
          <button
            onClick={onToggleKillSwitch}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              riskConfig.killSwitchActive
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-red-600 text-white hover:bg-red-500'
            }`}
          >
            {riskConfig.killSwitchActive ? 'Reset kill-switch' : 'Emergency flatten & lock'}
          </button>
        </div>
      </div>

      {/* Live Utilization Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400">Daily loss limit</span>
            <span className="font-mono tabular-nums text-white">
              {dailyLossConsumedPct.toFixed(0)}% used
            </span>
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-white mt-2">
            {formatCurrency(Math.min(0, dailyPnl))} / {formatCurrency(-dailyLossCapDollars)}
          </div>
          <div className="mt-3 h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                dailyLossConsumedPct > 80
                  ? 'bg-red-500'
                  : dailyLossConsumedPct > 50
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(2, dailyLossConsumedPct)}%` }}
            />
          </div>
        </div>

        <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400">Trailing drawdown</span>
            <span className="font-mono tabular-nums text-white">
              {trailingConsumedPct.toFixed(0)}% used
            </span>
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-white mt-2">
            {formatPct(-trailingDrawdownPct)} / {formatPct(-riskConfig.maxTrailingDrawdownPct)}
          </div>
          <div className="mt-3 h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                trailingConsumedPct > 80
                  ? 'bg-red-500'
                  : trailingConsumedPct > 55
                    ? 'bg-amber-500'
                    : 'bg-sky-500'
              }`}
              style={{ width: `${Math.max(2, trailingConsumedPct)}%` }}
            />
          </div>
        </div>

        <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400">Portfolio open heat</span>
            <span className="font-mono tabular-nums text-white">
              {openPositions.length}/{riskConfig.maxOpenPositions} pos
            </span>
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-white mt-2">
            {openHeatPct.toFixed(2)}% / {maxHeatPct.toFixed(2)}%
          </div>
          <div className="mt-3 h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-sky-500"
              style={{ width: `${Math.min(100, Math.max(2, (openHeatPct / Math.max(0.1, maxHeatPct)) * 100))}%` }}
            />
          </div>
        </div>

        <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400">Loss streak &amp; spread</span>
            <span
              className={`font-mono tabular-nums ${
                currentSpreadBps > riskConfig.maxSpreadBps ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {currentSpreadBps.toFixed(1)} bps
            </span>
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-white mt-2">
            {consecutiveLosses} / {riskConfig.maxConsecutiveLosses} losses
          </div>
          <div className="mt-3 h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                consecutiveLosses >= riskConfig.maxConsecutiveLosses ? 'bg-red-500' : 'bg-amber-500'
              }`}
              style={{
                width: `${Math.min(100, Math.max(2, (consecutiveLosses / Math.max(1, riskConfig.maxConsecutiveLosses)) * 100))}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Interactive Risk Rule Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 space-y-5">
          <h3 className="font-display text-sm font-semibold text-white">Risk ceiling parameters</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Max daily loss</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.maxDailyLossPct.toFixed(2)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={8}
                step={0.25}
                value={riskConfig.maxDailyLossPct}
                onChange={(e) => onUpdateRisk({ maxDailyLossPct: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Max trailing drawdown</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.maxTrailingDrawdownPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={riskConfig.maxTrailingDrawdownPct}
                onChange={(e) => onUpdateRisk({ maxTrailingDrawdownPct: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Risk per scalp trade</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.riskPerTradePct.toFixed(2)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={2.0}
                step={0.05}
                value={riskConfig.riskPerTradePct}
                onChange={(e) => onUpdateRisk({ riskPerTradePct: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Max concurrent positions</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.maxOpenPositions}</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={riskConfig.maxOpenPositions}
                onChange={(e) => onUpdateRisk({ maxOpenPositions: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Spread filter gate</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.maxSpreadBps.toFixed(1)} bps</span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={0.5}
                value={riskConfig.maxSpreadBps}
                onChange={(e) => onUpdateRisk({ maxSpreadBps: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-2">
                <span className="text-slate-300">Consecutive loss breaker</span>
                <span className="font-mono tabular-nums text-white">{riskConfig.maxConsecutiveLosses} trades</span>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={riskConfig.maxConsecutiveLosses}
                onChange={(e) => onUpdateRisk({ maxConsecutiveLosses: Number(e.target.value) })}
                className="w-full accent-[#0EA5E9]"
              />
            </div>
          </div>
        </div>

        {/* Policy Switches */}
        <div className="lg:col-span-4 border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 space-y-5">
          <h3 className="font-display text-sm font-semibold text-white">Automated firewall policies</h3>

          <label className="flex items-start justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-white">Macro news blackout guard</div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Pause entries around CPI, FOMC, and NFP releases to protect prop evaluations.
              </div>
            </div>
            <input
              type="checkbox"
              checked={riskConfig.newsBlackoutGuard}
              onChange={(e) => onUpdateRisk({ newsBlackoutGuard: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 cursor-pointer pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-medium text-white">Prop consistency rule cap</div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Throttle lot sizes if one session exceeds the evaluation’s daily profit share limit.
              </div>
            </div>
            <input
              type="checkbox"
              checked={riskConfig.propConsistencyGuard}
              onChange={(e) => onUpdateRisk({ propConsistencyGuard: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 cursor-pointer pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-medium text-white">Auto breakeven at +1R</div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Move protective stop to entry price once unrealized gain reaches 1× initial risk.
              </div>
            </div>
            <input
              type="checkbox"
              checked={riskConfig.autoBreakevenAt1R ?? true}
              onChange={(e) => onUpdateRisk({ autoBreakevenAt1R: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 cursor-pointer pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-medium text-white">Dynamic ATR trailing stop</div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Ratchet stop monotonically behind price by 1.1× ATR after +0.75R.
              </div>
            </div>
            <input
              type="checkbox"
              checked={riskConfig.atrTrailingEnabled ?? true}
              onChange={(e) => onUpdateRisk({ atrTrailingEnabled: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-4 cursor-pointer pt-4 border-t border-slate-800/70">
            <div>
              <div className="text-xs font-medium text-white">Partial scale-out at +1.5R</div>
              <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Realize 50% of position size at +1.5R and lock remaining runner at breakeven.
              </div>
            </div>
            <input
              type="checkbox"
              checked={riskConfig.partialTakeProfitAt15R ?? true}
              onChange={(e) => onUpdateRisk({ partialTakeProfitAt15R: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 mt-0.5 shrink-0"
            />
          </label>

          <div className="pt-4 border-t border-slate-800/70">
            <div className="flex justify-between text-xs mb-2">
              <span className="text-slate-300">Auto-improve trigger cadence</span>
              <span className="font-mono tabular-nums text-white">{riskConfig.autoImproveIntervalTrades} trades</span>
            </div>
            <input
              type="range"
              min={5}
              max={30}
              step={1}
              value={riskConfig.autoImproveIntervalTrades}
              onChange={(e) => onUpdateRisk({ autoImproveIntervalTrades: Number(e.target.value) })}
              className="w-full accent-[#0EA5E9]"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
