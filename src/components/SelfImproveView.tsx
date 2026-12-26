import { Check, RotateCcw, ShieldAlert, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { PARAM_LABELS } from '../lib/constants';
import { formatPct, formatTimeShort } from '../lib/formatters';
import type {
  ReflectionReport,
  RiskConfig,
  StrategyParams,
  StrategyVersion,
} from '../types/trading';
import { ConsensusVoteTable } from './ConsensusVoteTable';

interface SelfImproveViewProps {
  activeVersion: StrategyVersion;
  versions: StrategyVersion[];
  reflections: ReflectionReport[];
  riskConfig: RiskConfig;
  tradesSinceLastAudit: number;
  runningAudit: boolean;
  auditError: string | null;
  onRunAudit: () => Promise<void>;
  onApplyReflection: (reflectionId: string, overrideGate?: boolean) => void;
  onRollbackVersion: (versionId: string) => void;
  onUpdateRisk: (patch: Partial<RiskConfig>) => void;
}

export function SelfImproveView({
  activeVersion,
  versions,
  reflections,
  riskConfig,
  tradesSinceLastAudit,
  runningAudit,
  auditError,
  onRunAudit,
  onApplyReflection,
  onRollbackVersion,
  onUpdateRisk,
}: SelfImproveViewProps) {
  const latestReflection = reflections[0] ?? null;
  const gate = latestReflection?.gateResult;

  return (
    <div className="space-y-6">
      {/* Header Control Bar */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="max-w-2xl">
          <h2 className="font-display text-lg font-semibold text-white">
            Autonomous self-improvement loop
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
            Every AI mutation proposal runs automatically through consensus voting and a 60/40 walk-forward backtest gate before promotion. Changes that miss quorum or degrade out-of-sample profit factor, expectancy, drawdown, or prop firm rules are blocked automatically.
          </p>
          <div className="mt-3 text-xs text-slate-500 flex items-center gap-2 flex-wrap">
            <span>Active: v{activeVersion.version} ({activeVersion.label})</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {tradesSinceLastAudit} / {riskConfig.autoImproveIntervalTrades} trades toward next auto-audit
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={riskConfig.autoImproveEnabled}
              onChange={(e) => onUpdateRisk({ autoImproveEnabled: e.target.checked })}
              className="accent-[#0EA5E9] w-4 h-4 rounded"
            />
            <span>Auto-promote if gate passes</span>
          </label>

          <button
            onClick={onRunAudit}
            disabled={runningAudit}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0EA5E9] text-slate-950 hover:bg-[#38BDF8] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{runningAudit ? 'Auditing & backtesting...' : 'Run gated AI audit'}</span>
          </button>
        </div>
      </div>

      {auditError && (
        <div className="p-4 rounded-xl border border-red-500/35 bg-red-500/10 text-xs text-red-200">
          {auditError}
        </div>
      )}

      {/* Active Parameter Grid */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h3 className="font-display text-sm font-semibold text-white">
            Active parameters — v{activeVersion.version}
          </h3>
          <span className="text-xs text-slate-500">
            Source: {activeVersion.source} · {activeVersion.regime}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {(Object.keys(PARAM_LABELS) as (keyof StrategyParams)[]).map((key) => {
            const meta = PARAM_LABELS[key];
            return (
              <div key={key} className="border-t border-slate-800 pt-2.5">
                <div className="text-[11px] text-slate-500">{meta.label}</div>
                <div className="font-mono tabular-nums text-base font-semibold text-white mt-0.5">
                  {activeVersion.params[key]}
                  {meta.unit ? <span className="text-xs text-slate-400 font-normal ml-0.5">{meta.unit}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Latest Walk-Forward Gate Scorecard */}
      {gate && (
        <div
          className={`border rounded-xl overflow-hidden ${
            gate.passed
              ? 'border-emerald-500/35 bg-[#111827]'
              : 'border-amber-500/40 bg-[#111827]'
          }`}
        >
          <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {gate.passed ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Walk-forward gate: {gate.decision}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {gate.symbol} {gate.timeframe} · {gate.barsInSample} in-sample bars / {gate.barsOutOfSample} unseen out-of-sample bars · {gate.feedSource}
                </p>
              </div>
            </div>
            <span className={`text-xs font-medium ${gate.passed ? 'text-emerald-400' : 'text-amber-400'}`}>
              {gate.summary}
            </span>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Checks checklist */}
            <div className="lg:col-span-5 space-y-2.5">
              <div className="text-xs font-medium text-slate-400 mb-1">Promotion gates</div>
              {gate.checks.map((chk) => (
                <div
                  key={chk.label}
                  className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-800/60 text-xs"
                >
                  <div>
                    <div className="text-slate-200 font-medium">{chk.label}</div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">{chk.detail}</div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 shrink-0 font-medium ${
                      chk.passed ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {chk.passed ? <Check className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                    {chk.passed ? 'Pass' : 'Fail'}
                  </span>
                </div>
              ))}
            </div>

            {/* IS vs OOS Comparison Table */}
            <div className="lg:col-span-7 overflow-x-auto">
              <div className="text-xs font-medium text-slate-400 mb-2">
                In-sample (60%) vs. Out-of-sample forward (40%)
              </div>
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-500 font-sans">
                    <th className="text-left py-2">Window</th>
                    <th className="text-right py-2">Trades</th>
                    <th className="text-right py-2">Win %</th>
                    <th className="text-right py-2">PF</th>
                    <th className="text-right py-2">Return</th>
                    <th className="text-right py-2">Max DD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  <tr>
                    <td className="py-2 font-sans text-slate-400">IS · Current</td>
                    <td className="py-2 text-right text-slate-300">{gate.inSampleCurrent.trades}</td>
                    <td className="py-2 text-right text-slate-300">{gate.inSampleCurrent.winRate.toFixed(1)}%</td>
                    <td className="py-2 text-right text-slate-300">{gate.inSampleCurrent.profitFactor.toFixed(2)}</td>
                    <td className="py-2 text-right text-slate-300">{formatPct(gate.inSampleCurrent.returnPct, true)}</td>
                    <td className="py-2 text-right text-slate-400">-{gate.inSampleCurrent.maxDrawdownPct.toFixed(2)}%</td>
                  </tr>
                  <tr>
                    <td className="py-2 font-sans text-white">IS · Proposed</td>
                    <td className="py-2 text-right text-white">{gate.inSampleProposed.trades}</td>
                    <td className="py-2 text-right text-white">{gate.inSampleProposed.winRate.toFixed(1)}%</td>
                    <td className="py-2 text-right text-white">{gate.inSampleProposed.profitFactor.toFixed(2)}</td>
                    <td className="py-2 text-right text-white">{formatPct(gate.inSampleProposed.returnPct, true)}</td>
                    <td className="py-2 text-right text-amber-400">-{gate.inSampleProposed.maxDrawdownPct.toFixed(2)}%</td>
                  </tr>
                  <tr>
                    <td className="py-2 font-sans text-slate-400">OOS · Current</td>
                    <td className="py-2 text-right text-slate-300">{gate.outOfSampleCurrent.trades}</td>
                    <td className="py-2 text-right text-slate-300">{gate.outOfSampleCurrent.winRate.toFixed(1)}%</td>
                    <td className="py-2 text-right text-slate-300">{gate.outOfSampleCurrent.profitFactor.toFixed(2)}</td>
                    <td className="py-2 text-right text-slate-300">{formatPct(gate.outOfSampleCurrent.returnPct, true)}</td>
                    <td className="py-2 text-right text-slate-400">-{gate.outOfSampleCurrent.maxDrawdownPct.toFixed(2)}%</td>
                  </tr>
                  <tr className="bg-[#161F30]/60">
                    <td className="py-2 pl-2 font-sans font-semibold text-sky-300">OOS · Proposed</td>
                    <td className="py-2 text-right font-semibold text-white">{gate.outOfSampleProposed.trades}</td>
                    <td className="py-2 text-right font-semibold text-white">{gate.outOfSampleProposed.winRate.toFixed(1)}%</td>
                    <td className={`py-2 text-right font-semibold ${gate.outOfSampleProposed.profitFactor >= gate.outOfSampleCurrent.profitFactor ? 'text-emerald-400' : 'text-red-400'}`}>
                      {gate.outOfSampleProposed.profitFactor.toFixed(2)}
                    </td>
                    <td className={`py-2 text-right font-semibold ${gate.outOfSampleProposed.returnPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {formatPct(gate.outOfSampleProposed.returnPct, true)}
                    </td>
                    <td className="py-2 pr-2 text-right font-semibold text-amber-400">
                      -{gate.outOfSampleProposed.maxDrawdownPct.toFixed(2)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Latest Reflection & Parameter Diff */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Latest AI reflection &amp; mutation proposal
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Side-by-side comparison before promoting proposed changes into live execution
            </p>
          </div>
          {latestReflection && !latestReflection.applied && (
            <button
              onClick={() => onApplyReflection(latestReflection.id, latestReflection.gatePassed === false)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                latestReflection.gatePassed === false
                  ? 'border border-amber-500/45 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {latestReflection.gatePassed === false
                  ? `Override gate & promote v${versions.length + 1}`
                  : `Promote to v${versions.length + 1}`}
              </span>
            </button>
          )}
          {latestReflection && latestReflection.applied && (
            <span className="text-xs font-medium text-emerald-400">Applied to live strategy</span>
          )}
        </div>

        {!latestReflection ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm text-slate-300">No post-trade audit generated yet.</p>
            <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
              Run a gated AI audit to query your active brain or consensus panel, generate a bounded parameter mutation, and automatically stress-test it on an unseen out-of-sample window before promoting.
            </p>
          </div>
        ) : (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
                <span className="text-white font-medium">{latestReflection.regime}</span>
                <span aria-hidden="true">·</span>
                <span>{latestReflection.symbol}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Confidence {(latestReflection.confidence * 100).toFixed(0)}%
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatTimeShort(latestReflection.createdAtIso)}</span>
                {latestReflection.providerSummary && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-400">{latestReflection.providerSummary}</span>
                  </>
                )}
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{latestReflection.diagnosis}</p>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-400">Key findings</div>
                <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                  {latestReflection.keyFindings.map((f, i) => (
                    <li key={i} className="leading-relaxed">
                      {f}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-800/80 grid sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="text-slate-500 mb-1">Risk adjustment</div>
                  <p className="text-slate-200 leading-relaxed">{latestReflection.riskAdjustment}</p>
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Expected impact</div>
                  <p className="text-emerald-300 leading-relaxed">{latestReflection.expectedImpact}</p>
                </div>
              </div>

              {latestReflection.votes && latestReflection.votes.length > 0 && (
                <div className="pt-3 border-t border-slate-800/80">
                  <ConsensusVoteTable
                    consensusStatus={latestReflection.consensusStatus}
                    agreementRatio={latestReflection.agreementRatio}
                    dissentSummary={latestReflection.dissentSummary}
                    providerSummary={latestReflection.providerSummary}
                    votes={latestReflection.votes}
                  />
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <div className="text-xs font-medium text-slate-400 mb-2">Parameter mutation diff</div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-500">
                    <th className="text-left py-2">Parameter</th>
                    <th className="text-right py-2">Current</th>
                    <th className="text-right py-2">Proposed</th>
                    <th className="text-right py-2">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                  {(Object.keys(PARAM_LABELS) as (keyof StrategyParams)[]).map((key) => {
                    const before = latestReflection.baseParams[key];
                    const after = latestReflection.proposedParams[key];
                    const diff = Number((after - before).toFixed(2));
                    const changed = Math.abs(diff) > 0.001;
                    return (
                      <tr key={key}>
                        <td className="py-2 font-sans text-slate-300">{PARAM_LABELS[key].label}</td>
                        <td className="py-2 text-right text-slate-500">{before}</td>
                        <td className={`py-2 text-right ${changed ? 'text-white font-semibold' : 'text-slate-400'}`}>
                          {after}
                        </td>
                        <td
                          className={`py-2 text-right ${
                            !changed ? 'text-slate-600' : diff > 0 ? 'text-sky-400' : 'text-amber-400'
                          }`}
                        >
                          {changed ? `${diff > 0 ? '+' : ''}${diff}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Strategy Version History */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h3 className="font-display text-sm font-semibold text-white">
            Strategy generation history ({versions.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-500 font-medium">
                <th className="text-left px-5 py-2.5">Version</th>
                <th className="text-left px-3 py-2.5">Source</th>
                <th className="text-left px-3 py-2.5">Regime</th>
                <th className="text-left px-3 py-2.5">Rationale</th>
                <th className="text-right px-3 py-2.5">WR / PF at creation</th>
                <th className="text-right px-5 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {[...versions].reverse().map((ver) => (
                <tr key={ver.id} className="hover:bg-[#161F30]/60 transition-colors">
                  <td className="px-5 py-3">
                    <div className="font-mono font-semibold text-white">v{ver.version}</div>
                    <div className="text-[11px] text-slate-500">{ver.label}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-300 capitalize">{ver.source.replace('-', ' ')}</td>
                  <td className="px-3 py-3 text-slate-300">{ver.regime}</td>
                  <td className="px-3 py-3 text-slate-400 max-w-sm truncate">{ver.rationale}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                    {ver.winRateAtCreation.toFixed(1)}% / {ver.profitFactorAtCreation.toFixed(2)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {ver.isActive ? (
                      <span className="text-emerald-400 font-medium">Active</span>
                    ) : (
                      <button
                        onClick={() => onRollbackVersion(ver.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
