import { Eye, EyeOff, Lock, Trash2, Unlock, X } from 'lucide-react';
import type { ChartDrawing } from '../types/trading';
import { getDrawingLabel, TOOL_COLORS } from '../lib/chartDrawings';

interface ObjectTreeDrawerProps {
  open: boolean;
  onClose: () => void;
  symbol: string;
  drawings: ChartDrawing[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onToggleHidden: (id: string) => void;
  onToggleLock: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function ObjectTreeDrawer({
  open,
  onClose,
  symbol,
  drawings,
  selectedId,
  onSelect,
  onToggleHidden,
  onToggleLock,
  onDelete,
  onClearAll,
}: ObjectTreeDrawerProps) {
  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="fixed inset-x-3 bottom-3 z-50 max-h-[55vh] w-auto shadow-2xl lg:static lg:inset-auto lg:z-auto lg:w-60 lg:max-h-[430px] lg:shadow-none border border-slate-800 rounded-lg bg-[#0B0F17] flex flex-col shrink-0">
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">
          Object Tree · <span className="font-mono text-[#38BDF8]">{symbol}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-500 hover:text-slate-200 cursor-pointer"
          aria-label="Close object tree"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
        {drawings.length === 0 ? (
          <div className="p-3 text-[11px] text-slate-500">
            No drawings on {symbol} yet. Select a tool from the left rail to annotate.
          </div>
        ) : (
          [...drawings].reverse().map((d) => {
            const selected = selectedId === d.id;
            const color = d.color || TOOL_COLORS[d.tool] || '#38BDF8';
            return (
              <div
                key={d.id}
                onClick={() => onSelect(d.id)}
                className={`px-2.5 py-2 flex items-center justify-between gap-1.5 cursor-pointer text-[11px] transition-colors ${
                  selected ? 'bg-[#0EA5E9]/15 text-white' : 'text-slate-300 hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: color, opacity: d.hidden ? 0.35 : 1 }}
                  />
                  <span className={`truncate ${d.hidden ? 'line-through text-slate-500' : ''}`}>
                    {getDrawingLabel(d)}
                  </span>
                </div>
                <div
                  className="flex items-center gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onToggleHidden(d.id)}
                    title={d.hidden ? 'Show drawing' : 'Hide drawing'}
                    className="p-0.5 text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    {d.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLock(d.id)}
                    title={d.locked ? 'Unlock drawing' : 'Lock drawing'}
                    className="p-0.5 text-slate-500 hover:text-slate-200 cursor-pointer"
                  >
                    {d.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(d.id)}
                    title="Delete drawing"
                    className="p-0.5 text-slate-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {drawings.length > 0 && (
        <div className="px-3 py-2 border-t border-slate-800 flex items-center justify-between">
          <span className="text-[10px] font-mono text-slate-500">{drawings.length} objects</span>
          <button
            type="button"
            onClick={onClearAll}
            className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
          >
            Clear all
          </button>
        </div>
      )}
      </div>
    </>
  );
}
