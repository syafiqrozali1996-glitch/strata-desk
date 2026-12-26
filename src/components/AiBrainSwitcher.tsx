import { useEffect, useRef, useState } from 'react';
import { BrainCircuit, Check, ChevronDown, Settings2 } from 'lucide-react';
import type { AiBrainConfig, AiProviderDescriptor, AiProviderId } from '../types/trading';

interface AiBrainSwitcherProps {
  providers: AiProviderDescriptor[];
  aiConfig: AiBrainConfig;
  onUpdateAiConfig: (patch: Partial<AiBrainConfig>) => void;
  onOpenBrainsTab: () => void;
}

export function AiBrainSwitcher({
  providers,
  aiConfig,
  onUpdateAiConfig,
  onOpenBrainsTab,
}: AiBrainSwitcherProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const primaryProvider = providers.find((p) => p.id === aiConfig.primaryProviderId);
  const readyPanelIds = aiConfig.enabledPanelIds.filter((id) =>
    providers.some((p) => p.id === id && p.configured)
  );
  const readyCount = providers.filter((p) => p.configured).length;
  const activeReady =
    aiConfig.mode === 'consensus'
      ? readyPanelIds.length > 0
      : Boolean(primaryProvider?.configured);

  const label =
    aiConfig.mode === 'consensus'
      ? `Panel · ${readyPanelIds.length} ready`
      : primaryProvider?.name || 'Gemini';

  const handleSelectPrimary = (id: AiProviderId) => {
    onUpdateAiConfig({
      primaryProviderId: id,
      enabledPanelIds: aiConfig.enabledPanelIds.includes(id)
        ? aiConfig.enabledPanelIds
        : [...aiConfig.enabledPanelIds, id],
    });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Switch AI brain"
        className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 text-xs rounded-lg border border-slate-800 bg-[#111827] hover:bg-[#161F30] hover:border-slate-700 text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            activeReady ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
        />
        <BrainCircuit className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
        <span className="hidden sm:inline font-medium">{label}</span>
        <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-800 bg-[#0F1623] shadow-2xl z-50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-400">Active AI engine</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {readyCount}/{providers.length} ready
            </span>
          </div>

          <div className="p-2 border-b border-slate-800/80 grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => onUpdateAiConfig({ mode: 'single' })}
              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                aiConfig.mode === 'single'
                  ? 'bg-[#1C273B] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Single brain
            </button>
            <button
              type="button"
              onClick={() => onUpdateAiConfig({ mode: 'consensus' })}
              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                aiConfig.mode === 'consensus'
                  ? 'bg-[#1C273B] text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Consensus vote
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-800/40">
            {providers.map((p) => {
              const isPrimary = aiConfig.primaryProviderId === p.id;
              const inPanel = aiConfig.enabledPanelIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!p.configured}
                  onClick={() => handleSelectPrimary(p.id)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#161F30] disabled:opacity-45 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-200 font-medium truncate">
                      <span>{p.name}</span>
                      {p.isFree && p.requiresKey === false && (
                        <span className="text-[10px] text-emerald-400 font-mono">free</span>
                      )}
                      {aiConfig.mode === 'consensus' && inPanel && p.configured && (
                        <span className="text-[10px] text-sky-400 font-mono">panel</span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {aiConfig.modelOverrides[p.id] || p.defaultModel}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    {!p.configured ? (
                      <span className="text-[10px] text-slate-500">
                        {p.requiresUrl ? 'Needs URL' : 'No secret'}
                      </span>
                    ) : isPrimary ? (
                      <Check className="w-3.5 h-3.5 text-[#38BDF8]" />
                    ) : (
                      <span className="text-[10px] text-emerald-400">
                        {p.isFree && p.requiresKey === false ? 'No key' : 'Ready'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenBrainsTab();
            }}
            className="w-full px-3.5 py-2.5 border-t border-slate-800/80 flex items-center justify-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:bg-[#161F30] transition-colors cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Configure AI Brains &amp; consensus</span>
          </button>
        </div>
      )}
    </div>
  );
}
