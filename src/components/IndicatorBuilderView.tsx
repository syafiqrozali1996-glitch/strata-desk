import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AiBrainConfig, Candle, CustomIndicatorDef } from '../types/trading';
import {
  CUSTOM_INDICATOR_TEMPLATES,
  evaluateFormulaSeries,
  validateFormula,
} from '../lib/formulaEngine';

interface IndicatorBuilderViewProps {
  candles: Candle[];
  symbol: string;
  customIndicators: CustomIndicatorDef[];
  onSaveIndicators: (next: CustomIndicatorDef[]) => void;
  aiConfig: AiBrainConfig;
}

const COLOR_PRESETS = ['#38BDF8', '#A78BFA', '#34D399', '#F59E0B', '#F472B6', '#FB7185'];

export function IndicatorBuilderView({
  candles,
  symbol,
  customIndicators,
  onSaveIndicators,
  aiConfig,
}: IndicatorBuilderViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [expression, setExpression] = useState('zscore(close, 20)');
  const [placement, setPlacement] = useState<'overlay' | 'subpane'>('subpane');
  const [color, setColor] = useState('#38BDF8');
  const [entryRule, setEntryRule] = useState('val < -1.5');
  const [exitRule, setExitRule] = useState('val > 0.5');
  const [description, setDescription] = useState('');
  const [showInScanner, setShowInScanner] = useState(true);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const exprValidation = useMemo(() => validateFormula(expression), [expression]);
  const entryValidation = useMemo(
    () => (entryRule.trim() ? validateFormula(entryRule) : { ok: true }),
    [entryRule]
  );
  const exitValidation = useMemo(
    () => (exitRule.trim() ? validateFormula(exitRule) : { ok: true }),
    [exitRule]
  );

  const previewSeries = useMemo(() => {
    if (!exprValidation.ok || candles.length === 0) return [];
    const res = evaluateFormulaSeries(expression, candles.slice(-80));
    return res.ok ? res.values : [];
  }, [expression, exprValidation.ok, candles]);

  const sparkPath = useMemo(() => {
    if (previewSeries.length < 2) return '';
    const min = Math.min(...previewSeries);
    const max = Math.max(...previewSeries);
    const span = Math.max(1e-9, max - min);
    return previewSeries
      .map((v, i) => {
        const x = (i / (previewSeries.length - 1)) * 420;
        const y = 70 - ((v - min) / span) * 60 - 5;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [previewSeries]);

  const handleAiGenerate = async () => {
    if (aiPrompt.trim().length < 4) return;
    setAiLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ai/indicator-formula', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt.trim(), aiConfig }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ kind: 'err', text: data?.error || 'Failed to generate indicator formula.' });
        return;
      }
      setName(data.name || '');
      setShortCode(data.shortCode || '');
      setExpression(data.expression || '');
      setPlacement(data.placement === 'overlay' ? 'overlay' : 'subpane');
      if (data.color) setColor(data.color);
      setEntryRule(data.entryRule || '');
      setExitRule(data.exitRule || '');
      setDescription(data.description || '');
      setStatusMsg({ kind: 'ok', text: `Generated with ${data.providerName || 'AI'}. Preview below and click Save.` });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Network error.' });
    } finally {
      setAiLoading(false);
    }
  };

  const handleAdd = () => {
    if (!exprValidation.ok) {
      setStatusMsg({ kind: 'err', text: exprValidation.error || 'Fix formula syntax first.' });
      return;
    }
    if (!entryValidation.ok || !exitValidation.ok) {
      setStatusMsg({ kind: 'err', text: 'Fix entry or exit rule syntax first.' });
      return;
    }
    const cleanName = name.trim() || `Custom ${shortCode.trim() || 'IND'}`;
    const cleanCode = (shortCode.trim() || cleanName.slice(0, 6)).toUpperCase().slice(0, 10);
    const nextItem: CustomIndicatorDef = {
      id: `ci-${Date.now()}`,
      name: cleanName,
      shortCode: cleanCode,
      expression: expression.trim(),
      placement,
      color,
      enabled: true,
      showInScanner,
      entryRule: entryRule.trim() || undefined,
      exitRule: exitRule.trim() || undefined,
      description: description.trim() || undefined,
      createdAtIso: new Date().toISOString(),
    };
    onSaveIndicators([nextItem, ...customIndicators].slice(0, 25));
    setStatusMsg({ kind: 'ok', text: `Saved "${cleanName}" — synced to chart, scanner, backtester, and MCP.` });
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(customIndicators, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'strata-custom-indicators.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error('Expected JSON array.');
        const valid: CustomIndicatorDef[] = [];
        for (const item of parsed.slice(0, 25)) {
          if (typeof item?.expression === 'string' && validateFormula(item.expression).ok) {
            valid.push({
              id: typeof item.id === 'string' ? item.id : `ci-${Date.now()}-${valid.length}`,
              name: String(item.name || 'Imported Indicator').slice(0, 60),
              shortCode: String(item.shortCode || 'IMP').toUpperCase().slice(0, 10),
              expression: item.expression.trim(),
              placement: item.placement === 'overlay' ? 'overlay' : 'subpane',
              color: typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : '#38BDF8',
              enabled: Boolean(item.enabled ?? true),
              showInScanner: Boolean(item.showInScanner),
              entryRule: typeof item.entryRule === 'string' && validateFormula(item.entryRule).ok ? item.entryRule : undefined,
              exitRule: typeof item.exitRule === 'string' && validateFormula(item.exitRule).ok ? item.exitRule : undefined,
              description: typeof item.description === 'string' ? item.description.slice(0, 240) : undefined,
              createdAtIso: typeof item.createdAtIso === 'string' ? item.createdAtIso : new Date().toISOString(),
            });
          }
        }
        onSaveIndicators(valid);
        setStatusMsg({ kind: 'ok', text: `Imported ${valid.length} validated custom indicators.` });
      } catch (err) {
        setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Invalid JSON file.' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-slate-800/80 rounded-xl px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Custom Indicator Builder</h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Safe zero-eval formula engine. Saved indicators plot on live charts, power Backtester entry/exit rules, appear in the scanner, and sync read-only to MCP.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept="application/json" onChange={handleImport} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={customIndicators.length === 0}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* AI-to-Indicator prompt strip */}
      <div className="bg-[#111827] border border-sky-500/25 rounded-xl p-4 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
          <Sparkles className="w-3.5 h-3.5" />
          AI-to-Indicator Prompt
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAiGenerate()}
            placeholder='e.g. "Volatility-adjusted EMA 9 vs 21 momentum divided by ATR(14)" or "Orderflow smoothed buy skew"'
            className="flex-1 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
          />
          <button
            type="button"
            onClick={handleAiGenerate}
            disabled={aiLoading || aiPrompt.trim().length < 4}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#0B0F17] text-xs font-semibold transition disabled:opacity-50"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Generate Formula
          </button>
        </div>
        {statusMsg && (
          <div className={`text-xs ${statusMsg.kind === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>
            {statusMsg.text}
          </div>
        )}
      </div>

      {/* Main Editor + Saved Library */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Formula Editor</h3>
            <div className="flex flex-wrap gap-1">
              {CUSTOM_INDICATOR_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.shortCode}
                  type="button"
                  onClick={() => {
                    setName(tpl.name);
                    setShortCode(tpl.shortCode);
                    setExpression(tpl.expression);
                    setPlacement(tpl.placement);
                    setColor(tpl.color);
                    setEntryRule(tpl.entryRule);
                    setExitRule(tpl.exitRule);
                    setDescription(tpl.description);
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-mono border border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-sky-300"
                >
                  {tpl.shortCode}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Indicator Name"
              className="sm:col-span-2 bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase().slice(0, 10))}
              placeholder="Code (e.g. Z20)"
              className="bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-1.5 text-xs font-mono text-white placeholder:text-slate-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Formula Expression</span>
              {exprValidation.ok ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-3 h-3" /> Valid
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-red-400">
                  <XCircle className="w-3 h-3" /> {exprValidation.error}
                </span>
              )}
            </div>
            <input
              type="text"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-sky-300 focus:outline-none focus:border-sky-500/60"
            />
            <div className="text-[10px] text-slate-500">
              Vars: open, high, low, close, volume, buyRatio, hl2, hlc3 · Funcs: sma, ema, hma, rsi, atr, stdev, highest, lowest, zscore, roc, lag, abs, sqrt, log, min, max
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <div className="text-[10px] text-slate-500 mb-1">Backtester Long Entry Rule (optional)</div>
              <input
                type="text"
                value={entryRule}
                onChange={(e) => setEntryRule(e.target.value)}
                placeholder="e.g. val > 0.5 or close > val"
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-emerald-300"
              />
            </div>
            <div>
              <div className="text-[10px] text-slate-500 mb-1">Backtester Exit Rule (optional)</div>
              <input
                type="text"
                value={exitRule}
                onChange={(e) => setExitRule(e.target.value)}
                placeholder="e.g. val < -0.2"
                className="w-full bg-[#0B0F17] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-red-300"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <div className="flex rounded-lg overflow-hidden border border-slate-800 text-[11px]">
                {(['overlay', 'subpane'] as const).map((pl) => (
                  <button
                    key={pl}
                    type="button"
                    onClick={() => setPlacement(pl)}
                    className={`px-2.5 py-1 capitalize ${
                      placement === pl ? 'bg-sky-500/20 text-sky-300' : 'bg-[#0B0F17] text-slate-400'
                    }`}
                  >
                    {pl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-4 h-4 rounded-full border ${color === c ? 'border-white scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showInScanner}
                onChange={(e) => setShowInScanner(e.target.checked)}
                className="accent-sky-500"
              />
              Show in Scanner
            </label>
          </div>

          {/* Live sparkline preview */}
          <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1">
              <span>Live Preview on {symbol} (last 80 bars)</span>
              <span className="text-slate-300">
                Last: {previewSeries.length ? previewSeries[previewSeries.length - 1].toFixed(3) : '—'}
              </span>
            </div>
            <svg viewBox="0 0 420 75" className="w-full h-16">
              {sparkPath ? (
                <polyline fill="none" stroke={color} strokeWidth={1.8} points={sparkPath} />
              ) : (
                <text x="210" y="42" textAnchor="middle" fill="#64748B" fontSize="11">
                  Enter a valid formula to preview output series
                </text>
              )}
            </svg>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={!exprValidation.ok || !entryValidation.ok || !exitValidation.ok}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Custom Indicator
          </button>
        </div>

        {/* Saved Custom Indicators */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Saved Library ({customIndicators.length}/25)
            </h3>
            <span className="text-[10px] text-slate-500">Synced to cloud profile & MCP</span>
          </div>

          {customIndicators.length === 0 ? (
            <div className="text-xs text-slate-500 py-14 text-center">
              No custom indicators saved yet. Pick a template on the left or generate one with AI.
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {customIndicators.map((ci) => {
                const liveRes = evaluateFormulaSeries(ci.expression, candles.slice(-80));
                const latestVal = liveRes.ok && liveRes.values.length ? liveRes.values[liveRes.values.length - 1] : null;
                return (
                  <div
                    key={ci.id}
                    className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ci.color }} />
                        <span className="text-xs font-semibold text-white truncate">{ci.name}</span>
                        <span className="text-[10px] font-mono text-slate-400">{ci.shortCode}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono tabular-nums text-sky-300">
                          {latestVal !== null ? latestVal.toFixed(2) : '—'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveIndicators(customIndicators.filter((item) => item.id !== ci.id))
                          }
                          className="text-slate-500 hover:text-red-400"
                          title="Delete indicator"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">{ci.expression}</div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSaveIndicators(
                              customIndicators.map((item) =>
                                item.id === ci.id ? { ...item, enabled: !item.enabled } : item
                              )
                            )
                          }
                          className={`px-2 py-0.5 rounded border ${
                            ci.enabled
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-800 text-slate-500'
                          }`}
                        >
                          {ci.enabled ? 'On Chart' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveIndicators(
                              customIndicators.map((item) =>
                                item.id === ci.id ? { ...item, showInScanner: !item.showInScanner } : item
                              )
                            )
                          }
                          className={`px-2 py-0.5 rounded border ${
                            ci.showInScanner
                              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                              : 'border-slate-800 text-slate-500'
                          }`}
                        >
                          Scanner
                        </button>
                        <span className="text-slate-500 uppercase">{ci.placement}</span>
                      </div>
                      {(ci.entryRule || ci.exitRule) && (
                        <span className="font-mono text-slate-500 truncate max-w-[200px]">
                          {ci.entryRule ? `IN: ${ci.entryRule}` : ''} {ci.exitRule ? `OUT: ${ci.exitRule}` : ''}
                        </span>
                      )}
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
