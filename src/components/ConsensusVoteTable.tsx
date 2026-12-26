import type { AiAgreementRatio, AiConsensusStatus, AiVoteRecord } from '../types/trading';

interface ConsensusVoteTableProps {
  consensusStatus?: AiConsensusStatus;
  agreementRatio?: AiAgreementRatio;
  dissentSummary?: string;
  providerSummary?: string;
  votes?: AiVoteRecord[];
  compact?: boolean;
}

export function ConsensusVoteTable({
  consensusStatus,
  agreementRatio,
  dissentSummary,
  providerSummary,
  votes,
  compact = false,
}: ConsensusVoteTableProps) {
  if (!votes || votes.length === 0) return null;

  const statusMeta =
    consensusStatus === 'aligned'
      ? { label: 'Consensus aligned', color: 'text-emerald-400' }
      : consensusStatus === 'split'
        ? { label: 'Split vote', color: 'text-amber-400' }
        : consensusStatus === 'quorum_not_met'
          ? { label: 'Quorum not met', color: 'text-red-400' }
          : { label: 'Single brain', color: 'text-sky-400' };

  return (
    <div className={compact ? 'mt-3 pt-3 border-t border-slate-800/80 space-y-2' : 'space-y-2.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`font-medium ${statusMeta.color}`}>{statusMeta.label}</span>
          {agreementRatio && (
            <span className="font-mono tabular-nums text-slate-400">
              {agreementRatio.aligned}/{agreementRatio.requested} aligned
            </span>
          )}
          {providerSummary && (
            <span className="text-slate-500 hidden sm:inline">· {providerSummary}</span>
          )}
        </div>
      </div>

      {dissentSummary && (
        <p className="text-[11px] text-amber-300/90 leading-relaxed">{dissentSummary}</p>
      )}

      <div className="overflow-x-auto border border-slate-800/80 rounded-lg bg-[#0D131F]">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-slate-800/80 text-slate-500">
              <th className="text-left px-3 py-1.5 font-medium">Brain</th>
              <th className="text-left px-2 py-1.5 font-medium">Vote / Verdict</th>
              <th className="text-right px-2 py-1.5 font-medium">Latency</th>
              {!compact && <th className="text-left px-3 py-1.5 font-medium">Notes</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {votes.map((v) => {
              const ok = v.status === 'ok';
              const stanceColor =
                v.stance === 'Execute Long'
                  ? 'text-emerald-400'
                  : v.stance === 'Execute Short'
                    ? 'text-red-400'
                    : v.stance === 'Stand Aside'
                      ? 'text-amber-300'
                      : ok
                        ? 'text-sky-300'
                        : 'text-slate-500';
              return (
                <tr key={v.providerId}>
                  <td className="px-3 py-2 align-top whitespace-nowrap">
                    <div className="text-slate-200 font-medium">{v.providerName}</div>
                    <div className="text-[10px] font-mono text-slate-500">{v.modelId}</div>
                  </td>
                  <td className="px-2 py-2 align-top">
                    <div className={`font-medium ${stanceColor}`}>
                      {ok ? v.stance || 'Responded' : v.status === 'timeout' ? 'Timed out' : v.status === 'unconfigured' ? 'Missing Secret' : 'Error'}
                    </div>
                    {compact && (v.errorMessage || v.summary) && (
                      <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2">
                        {ok ? v.summary : v.errorMessage}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2 align-top text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {v.latencyMs > 0 ? `${(v.latencyMs / 1000).toFixed(1)}s` : '—'}
                  </td>
                  {!compact && (
                    <td className="px-3 py-2 align-top text-slate-400 leading-relaxed max-w-md">
                      {ok ? (
                        <div>
                          <div className="text-slate-300">{v.summary}</div>
                          {v.detail && <div className="text-slate-500 mt-0.5">{v.detail}</div>}
                        </div>
                      ) : (
                        <span className="text-amber-300/80">{v.errorMessage || v.summary}</span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
