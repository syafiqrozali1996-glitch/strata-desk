import { useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AiBrainConfig,
  AiModelDiscoveryResult,
  AiProviderDescriptor,
  AiProviderId,
  AiProviderTestResult,
  AiQuorumRule,
  AiTieBreaker,
  McpStatusInfo,
} from '../types/trading';
import { McpServerPanel } from './McpServerPanel';

interface AiBrainsViewProps {
  providers: AiProviderDescriptor[];
  aiConfig: AiBrainConfig;
  loadingProviders: boolean;
  mcpStatus: McpStatusInfo | null;
  mcpLoading: boolean;
  onRefreshMcp: () => Promise<void>;
  onRefreshProviders: () => Promise<void>;
  onUpdateAiConfig: (patch: Partial<AiBrainConfig>) => void;
  onTestProvider: (providerId: AiProviderId, modelId?: string) => Promise<AiProviderTestResult>;
}

export function AiBrainsView({
  providers,
  aiConfig,
  loadingProviders,
  mcpStatus,
  mcpLoading,
  onRefreshMcp,
  onRefreshProviders,
  onUpdateAiConfig,
  onTestProvider,
}: AiBrainsViewProps) {
  const [testingId, setTestingId] = useState<AiProviderId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<AiProviderId, AiProviderTestResult>>>({});
  const [customModelDrafts, setCustomModelDrafts] = useState<Partial<Record<AiProviderId, string>>>({});
  const [discoveringId, setDiscoveringId] = useState<AiProviderId | null>(null);
  const [discoveredMap, setDiscoveredMap] = useState<Partial<Record<AiProviderId, AiModelDiscoveryResult>>>({});

  const sortedProviders = [...providers].sort((a, b) => {
    const score = (p: AiProviderDescriptor) =>
      (p.id === 'free-quant' ? 4 : 0) + (p.configured ? 2 : 0) + (p.id === 'openrouter' ? 1 : 0);
    return score(b) - score(a);
  });

  const readyProviders = providers.filter((p) => p.configured);
  const freeReadyCount = providers.filter((p) => p.isFree && p.configured).length;
  const activePanelReadyCount = aiConfig.enabledPanelIds.filter((id) =>
    providers.some((p) => p.id === id && p.configured)
  ).length;

  const recentLatencies = Object.values(testResults)
    .filter((r): r is AiProviderTestResult => Boolean(r && r.ok && r.latencyMs > 0))
    .map((r) => r.latencyMs);
  const avgLatencyMs =
    recentLatencies.length > 0
      ? Math.round(recentLatencies.reduce((a, b) => a + b, 0) / recentLatencies.length)
      : null;

  const handleTogglePanel = (id: AiProviderId) => {
    const exists = aiConfig.enabledPanelIds.includes(id);
    if (exists) {
      const next = aiConfig.enabledPanelIds.filter((x) => x !== id);
      onUpdateAiConfig({
        enabledPanelIds: next.length > 0 ? next : [aiConfig.primaryProviderId],
      });
    } else {
      onUpdateAiConfig({ enabledPanelIds: [...aiConfig.enabledPanelIds, id] });
    }
  };

  const handleModelChange = (id: AiProviderId, modelId: string) => {
    const trimmed = modelId.trim();
    const nextOverrides = { ...aiConfig.modelOverrides };
    if (trimmed) {
      nextOverrides[id] = trimmed;
    } else {
      delete nextOverrides[id];
    }
    onUpdateAiConfig({ modelOverrides: nextOverrides });
  };

  const handleRunTest = async (p: AiProviderDescriptor) => {
    setTestingId(p.id);
    const modelId = aiConfig.modelOverrides[p.id] || p.defaultModel;
    try {
      const res = await onTestProvider(p.id, modelId);
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
    } finally {
      setTestingId(null);
    }
  };

  const handleDiscoverModels = async (p: AiProviderDescriptor) => {
    setDiscoveringId(p.id);
    try {
      const res = await fetch('/api/ai/discover-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: p.id }),
      });
      const data = (await res.json()) as AiModelDiscoveryResult;
      setDiscoveredMap((prev) => ({ ...prev, [p.id]: data }));
    } catch {
      setDiscoveredMap((prev) => ({
        ...prev,
        [p.id]: {
          ok: false,
          providerId: p.id,
          models: p.suggestedModels,
          freeModels: p.freeModels || [],
          source: 'curated-fallback',
          error: 'Could not reach discovery endpoint.',
        },
      }));
    } finally {
      setDiscoveringId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Mode Hold Banner */}
      <div className="border border-sky-500/25 rounded-xl bg-[#0F1827] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 text-slate-300">
          <ShieldCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
          <span>
            Live broker execution remains <span className="text-white font-medium">on hold</span> while you configure and test multi-AI consensus on paper/testnet data.
          </span>
        </div>
        <button
          type="button"
          onClick={onRefreshProviders}
          disabled={loadingProviders}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700/80 bg-[#111827] text-slate-200 hover:bg-[#161F30] disabled:opacity-50 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingProviders ? 'animate-spin' : ''}`} />
          <span>Refresh status</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-800/80 border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Ready brains</div>
          <div className="font-mono tabular-nums text-lg sm:text-xl font-semibold text-white mt-1 truncate">
            {readyProviders.length} / {providers.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
            {freeReadyCount > 0 ? `${freeReadyCount} zero-key free` : 'Via Server Secrets'}
          </div>
        </div>
        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Execution mode</div>
          <div className="text-lg sm:text-xl font-semibold text-white mt-1 truncate">
            {aiConfig.mode === 'consensus' ? 'Consensus' : 'Single brain'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            {aiConfig.mode === 'consensus'
              ? `${activePanelReadyCount} ready on panel`
              : `Primary: ${providers.find((p) => p.id === aiConfig.primaryProviderId)?.name || aiConfig.primaryProviderId}`}
          </div>
        </div>
        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Quorum rule</div>
          <div className="text-lg sm:text-xl font-semibold text-white mt-1 capitalize truncate">
            {aiConfig.quorumRule === 'min_two' ? '2+ Agree' : aiConfig.quorumRule}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
            Tie: {aiConfig.tieBreaker === 'stand_aside' ? 'Stand aside' : 'Primary'}
          </div>
        </div>
        <div className="p-3.5 sm:p-4 bg-[#111827] min-w-0">
          <div className="text-[11px] text-slate-400 truncate">Avg ping latency</div>
          <div className="font-mono tabular-nums text-lg sm:text-xl font-semibold text-white mt-1 truncate">
            {avgLatencyMs !== null ? `${(avgLatencyMs / 1000).toFixed(2)}s` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            Timeout {(aiConfig.timeoutMs / 1000).toFixed(0)}s per brain
          </div>
        </div>
      </div>

      {/* Consensus Policy Panel */}
      <div className="border border-slate-800/80 rounded-xl bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Consensus voting policy
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Panel decisions run in parallel across ready brains and still require the 60/40 walk-forward gate before strategy promotion.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0F17] border border-slate-800">
            <button
              type="button"
              onClick={() => onUpdateAiConfig({ mode: 'single' })}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                aiConfig.mode === 'single'
                  ? 'bg-[#1C273B] text-white font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Single brain
            </button>
            <button
              type="button"
              onClick={() => onUpdateAiConfig({ mode: 'consensus' })}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                aiConfig.mode === 'consensus'
                  ? 'bg-[#1C273B] text-[#38BDF8] font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Consensus panel
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-800/80 text-xs">
          <label className="space-y-1.5 block">
            <span className="text-slate-400">Quorum rule</span>
            <select
              value={aiConfig.quorumRule}
              onChange={(e) => onUpdateAiConfig({ quorumRule: e.target.value as AiQuorumRule })}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="majority">Majority of panel</option>
              <option value="min_two">At least 2 aligned</option>
              <option value="unanimous">Unanimous agreement</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-slate-400">Tie-breaker</span>
            <select
              value={aiConfig.tieBreaker}
              onChange={(e) => onUpdateAiConfig({ tieBreaker: e.target.value as AiTieBreaker })}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="stand_aside">Stand aside / block promotion (Safe)</option>
              <option value="primary">Follow primary brain</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="flex items-center justify-between text-slate-400">
              <span>Timeout per brain</span>
              <span className="font-mono tabular-nums text-white">
                {(aiConfig.timeoutMs / 1000).toFixed(0)}s
              </span>
            </span>
            <input
              type="range"
              min={5000}
              max={45000}
              step={1000}
              value={aiConfig.timeoutMs}
              onChange={(e) => onUpdateAiConfig({ timeoutMs: Number(e.target.value) })}
              className="w-full accent-[#0EA5E9] mt-2"
            />
          </label>
        </div>
      </div>

      {/* Credential Policy Notice */}
      <div className="flex items-start gap-2.5 text-xs text-slate-400 px-1">
        <KeyRound className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="text-emerald-400 font-medium">Strata Quant Engine (Free)</span> runs immediately with <span className="text-slate-200 font-medium">no API key</span>. <span className="text-slate-200 font-medium">Gemini</span> is pre-attached via Server Secrets, and <span className="text-slate-200 font-medium">OpenRouter (openrouter/free)</span> unlocks rotating free models with a free no-card key. Optional external keys live exclusively in <span className="text-slate-200 font-medium">Settings → Secrets</span> (never stored in the browser). Click <span className="text-slate-200 font-medium">Fetch latest</span> inside supported cards to pull newly released models.
        </p>
      </div>

      {/* Provider Roster Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {sortedProviders.map((p) => {
          const isPrimary = aiConfig.primaryProviderId === p.id;
          const inPanel = aiConfig.enabledPanelIds.includes(p.id);
          const activeModel = aiConfig.modelOverrides[p.id] || p.defaultModel;
          const testRes = testResults[p.id];
          const isTesting = testingId === p.id;
          const isDiscovering = discoveringId === p.id;
          const discovered = discoveredMap[p.id];
          const modelOptions = Array.from(
            new Set([...(discovered?.models || []), ...p.suggestedModels])
          );
          const freeModelSet = new Set([
            ...(p.freeModels || []),
            ...(discovered?.freeModels || []),
          ]);
          const draft = customModelDrafts[p.id] ?? activeModel;
          const isZeroKeyFree = Boolean(p.isFree && p.requiresKey === false);

          return (
            <div
              key={p.id}
              className={`border rounded-xl bg-[#111827] p-5 flex flex-col gap-4 transition-colors ${
                isPrimary
                  ? 'border-sky-500/45'
                  : p.configured
                    ? 'border-slate-800/90'
                    : 'border-slate-800/60 opacity-90'
              }`}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-white truncate">
                      {p.name}
                    </h3>
                    {isPrimary && (
                      <span className="text-[10px] font-medium text-[#38BDF8]">Primary</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {p.vendor} ·{' '}
                    {p.protocol === 'builtin-free'
                      ? 'Built-in engine'
                      : p.protocol === 'openai-compatible'
                        ? 'OpenAI-compatible'
                        : p.protocol}
                    {p.tierNote ? ` · ${p.tierNote}` : ''}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                    p.configured ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      p.configured ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {isZeroKeyFree
                    ? 'Free · No Key'
                    : p.configured
                      ? 'Ready'
                      : p.requiresUrl
                        ? 'Needs URL'
                        : 'Missing Secret'}
                </span>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">{p.note}</p>

              {/* Required Secrets or Zero-Key Note */}
              <div className="text-[11px] bg-[#0B0F17] border border-slate-800/80 rounded-lg px-3 py-2 space-y-1">
                {isZeroKeyFree ? (
                  <>
                    <div className="text-emerald-400/90 font-medium">No API key required</div>
                    <div className="text-slate-400">
                      Runs deterministically on the server · instant latency · safe fallback
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-slate-500">Server Secret{p.requiresUrl ? 's' : ''}</div>
                    <div className="font-mono text-slate-300 break-all">
                      {p.urlEnvVar ? `${p.urlEnvVar}` : ''}
                      {p.urlEnvVar ? ' · ' : ''}
                      {p.secretEnvVars.join(' or ')}
                    </div>
                    {p.requiresUrl && p.urlIssue && (
                      <div className="text-amber-300/90 text-[10px] pt-0.5">{p.urlIssue}</div>
                    )}
                  </>
                )}
              </div>

              {/* Model selector + live discovery + custom override */}
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    {isZeroKeyFree ? 'Engine profile' : 'Model ID'}
                  </span>
                  {p.supportsDiscovery && (
                    <button
                      type="button"
                      onClick={() => handleDiscoverModels(p)}
                      disabled={isDiscovering}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-[#38BDF8] hover:text-sky-300 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-2.5 h-2.5 ${isDiscovering ? 'animate-spin' : ''}`} />
                      <span>{isDiscovering ? 'Fetching...' : 'Fetch latest'}</span>
                    </button>
                  )}
                </div>
                <select
                  value={modelOptions.includes(activeModel) ? activeModel : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      handleModelChange(p.id, e.target.value);
                      setCustomModelDrafts((prev) => ({ ...prev, [p.id]: e.target.value }));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-200 font-mono text-[11px] focus:outline-none focus:border-sky-500"
                >
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {freeModelSet.has(m) && !isZeroKeyFree ? `${m} · free` : m}
                    </option>
                  ))}
                  {!modelOptions.includes(activeModel) && (
                    <option value="__custom__">{activeModel} (custom)</option>
                  )}
                </select>
                {discovered && (
                  <div className="text-[10px] font-mono tabular-nums text-slate-400">
                    {discovered.source === 'live-openrouter-public'
                      ? `${discovered.models.length} live · ${discovered.freeModels.length} free (public catalog)`
                      : discovered.source === 'live-openrouter'
                        ? `${discovered.models.length} live · ${discovered.freeModels.length} free`
                        : discovered.source === 'live-api'
                          ? `${discovered.models.length} live models loaded`
                          : discovered.source === 'curated-no-key'
                            ? 'Curated 2026 list (add key to query live /models)'
                            : discovered.error
                              ? `Fallback list (${discovered.error})`
                              : `${discovered.models.length} curated models`}
                  </div>
                )}
                {!isZeroKeyFree && (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) =>
                        setCustomModelDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      onBlur={() => handleModelChange(p.id, draft)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleModelChange(p.id, draft);
                      }}
                      placeholder="Custom model ID"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-[11px] font-mono text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleModelChange(p.id, draft)}
                      className="px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-700 bg-[#161F30] text-slate-300 hover:text-white cursor-pointer"
                    >
                      Set
                    </button>
                  </div>
                )}
              </div>

              {/* Controls */}
              <div className="mt-auto pt-3 border-t border-slate-800/80 space-y-2.5">
                <label className="flex items-center justify-between text-xs cursor-pointer select-none">
                  <span className={p.configured ? 'text-slate-300' : 'text-slate-500'}>
                    Include in consensus panel
                  </span>
                  <input
                    type="checkbox"
                    disabled={!p.configured}
                    checked={p.configured && inPanel}
                    onChange={() => handleTogglePanel(p.id)}
                    className="accent-[#0EA5E9] w-4 h-4 rounded disabled:opacity-40"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!p.configured || isPrimary}
                    onClick={() => onUpdateAiConfig({ primaryProviderId: p.id })}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-700 bg-[#161F30] text-slate-200 hover:bg-[#1C273B] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {isPrimary ? <Check className="w-3 h-3 text-[#38BDF8]" /> : null}
                    <span>{isPrimary ? 'Primary' : 'Set primary'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!p.configured || isTesting}
                    onClick={() => handleRunTest(p)}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-sky-500/60 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Activity className={`w-3 h-3 ${isTesting ? 'animate-pulse text-sky-400' : ''}`} />
                    <span>{isTesting ? 'Pinging...' : 'Test ping'}</span>
                  </button>
                </div>

                {testRes && (
                  <div
                    className={`flex items-start gap-1.5 text-[11px] leading-relaxed ${
                      testRes.ok ? 'text-emerald-400' : 'text-red-300'
                    }`}
                  >
                    {testRes.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span className="font-mono tabular-nums">
                      {testRes.ok
                        ? `OK · ${(testRes.latencyMs / 1000).toFixed(2)}s · ${testRes.modelId}`
                        : testRes.error || 'Connection test failed'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* MCP Server Export Panel */}
      <McpServerPanel
        mcpStatus={mcpStatus}
        loading={mcpLoading}
        onRefresh={onRefreshMcp}
      />
    </div>
  );
}
