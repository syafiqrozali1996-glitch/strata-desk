import { Pause, Play, RotateCcw, SkipBack, SkipForward, Square, X } from 'lucide-react';
import type { Candle, InstrumentSpec } from '../types/trading';
import { formatCurrency, formatPrice } from '../lib/formatters';

export interface ReplayPosition {
  side: 'long' | 'short';
  entryPrice: number;
  qty: number;
  entryBarIdx: number;
}

export interface ReplaySandboxState {
  active: boolean;
  playing: boolean;
  speedMs: 250 | 500 | 1000;
  cursorIdx: number;
  startingBalance: number;
  realizedPnl: number;
  tradesCount: number;
  winsCount: number;
  position: ReplayPosition | null;
}

interface BarReplayBarProps {
  spec: InstrumentSpec;
  candles: Candle[];
  state: ReplaySandboxState;
  onChange: (next: Partial<ReplaySandboxState>) => void;
  onExit: () => void;
  onBuy: () => void;
  onSell: () => void;
  onFlatten: () => void;
  onResetSandbox: () => void;
}

export function createInitialReplayState(totalBars: number): ReplaySandboxState {
  return {
    active: false,
    playing: false,
    speedMs: 500,
    cursorIdx: Math.max(40, Math.min(totalBars - 1, Math.floor(totalBars * 0.65))),
    startingBalance: 50_000,
    realizedPnl: 0,
    tradesCount: 0,
    winsCount: 0,
    position: null,
  };
}

export function BarReplayBar({
  spec,
  candles,
  state,
  onChange,
  onExit,
  onBuy,
  onSell,
  onFlatten,
  onResetSandbox,
}: BarReplayBarProps) {
  const maxIdx = Math.max(0, candles.length - 1);
  const currentBar = candles[Math.min(state.cursorIdx, maxIdx)];
  const unrealized =
    state.position && currentBar
      ? (state.position.side === 'long'
          ? currentBar.close - state.position.entryPrice
          : state.position.entryPrice - currentBar.close) *
        state.position.qty *
        spec.multiplier
      : 0;
  const totalPnl = state.realizedPnl + unrealized;
  const sandboxEquity = state.startingBalance + totalPnl;
  const winRate = state.tradesCount > 0 ? (state.winsCount / state.tradesCount) * 100 : 0;

  return (
    <div className="px-3 sm:px-4 py-2.5 border-b border-amber-500/35 bg-[#12161E] flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-amber-300">
          Bar Replay Sandbox
        </span>
        <span className="text-slate-600">·</span>
        <button
          type="button"
          title="Step back 1 bar"
          disabled={state.cursorIdx <= 20}
          onClick={() => onChange({ playing: false, cursorIdx: Math.max(20, state.cursorIdx - 1) })}
          className="p-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onChange({ playing: !state.playing })}
          disabled={state.cursorIdx >= maxIdx}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 border border-amber-500/50 text-amber-200 hover:bg-amber-500/30 disabled:opacity-35 cursor-pointer font-medium"
        >
          {state.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span>{state.playing ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          title="Step forward 1 bar"
          disabled={state.cursorIdx >= maxIdx}
          onClick={() => onChange({ playing: false, cursorIdx: Math.min(maxIdx, state.cursorIdx + 1) })}
          className="p-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        <select
          value={state.speedMs}
          onChange={(e) => onChange({ speedMs: Number(e.target.value) as 250 | 500 | 1000 })}
          className="px-1.5 py-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-200 font-mono text-[11px]"
        >
          <option value={1000}>1x</option>
          <option value={500}>2x</option>
          <option value={250}>4x</option>
        </select>

        <span className="font-mono tabular-nums text-[11px] text-slate-400">
          Bar {state.cursorIdx + 1}/{candles.length}
          {currentBar ? ` · ${currentBar.label}` : ''}
        </span>
      </div>

      {/* Sandboxed Practice Execution Controls (Isolated from main Journal & Equity) */}
      <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px]">
        <button
          type="button"
          onClick={onBuy}
          disabled={Boolean(state.position)}
          className="px-2 py-1 rounded bg-emerald-600/90 text-white hover:bg-emerald-500 disabled:opacity-35 cursor-pointer font-sans font-medium"
        >
          Sim Long
        </button>
        <button
          type="button"
          onClick={onSell}
          disabled={Boolean(state.position)}
          className="px-2 py-1 rounded bg-rose-600/90 text-white hover:bg-rose-500 disabled:opacity-35 cursor-pointer font-sans font-medium"
        >
          Sim Short
        </button>
        <button
          type="button"
          onClick={onFlatten}
          disabled={!state.position}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-slate-500 disabled:opacity-35 cursor-pointer font-sans"
        >
          <Square className="w-3 h-3" />
          <span>Flat</span>
        </button>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 w-full sm:w-auto sm:pl-2 sm:border-l border-slate-800 text-slate-300">
          <span>{formatCurrency(sandboxEquity)}</span>
          <span className={totalPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {formatCurrency(totalPnl, true)}
          </span>
          <span className="text-slate-500">
            {state.tradesCount}T · {winRate.toFixed(0)}%W
          </span>
          {state.position && currentBar && (
            <span className="text-sky-300">
              {state.position.side.toUpperCase()} @ {formatPrice(state.position.entryPrice, spec.priceDecimals)}
            </span>
          )}
        </div>

        <button
          type="button"
          title="Reset Replay Sandbox ($50,000)"
          onClick={onResetSandbox}
          className="p-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-400 hover:text-white cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Exit Bar Replay"
          onClick={onExit}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0B0F17] text-slate-300 hover:text-white cursor-pointer font-sans"
        >
          <X className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>
      </div>
    </div>
  );
}
