import { useState } from 'react';
import {
  Brush,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Lock,
  Magnet,
  Minus,
  Pin,
  Redo2,
  Ruler,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Waves,
} from 'lucide-react';
import type { ChartDrawingTool } from '../types/trading';
import {
  DRAWING_GROUPS,
  DRAWING_TOOLS_CATALOG,
  TOOL_META_MAP,
  type DrawingToolGroupId,
} from '../lib/chartDrawings';

const GROUP_ICONS: Record<DrawingToolGroupId, React.ComponentType<{ className?: string }>> = {
  cursors: Crosshair,
  lines: Minus,
  channels: GitBranch,
  fib_gann: Compass,
  patterns: Waves,
  measure: Ruler,
  shapes: Brush,
  annotations: Type,
};

interface DrawingRailProps {
  activeTool: ChartDrawingTool;
  onSelectTool: (tool: ChartDrawingTool) => void;
  magnetMode: 'off' | 'weak' | 'strong';
  onCycleMagnet: () => void;
  stayInDraw: boolean;
  onToggleStayInDraw: () => void;
  hideAll: boolean;
  onToggleHideAll: () => void;
  lockAll: boolean;
  onToggleLockAll: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearAll: () => void;
  objectTreeOpen: boolean;
  onToggleObjectTree: () => void;
  drawingCount: number;
}

export function DrawingRail({
  activeTool,
  onSelectTool,
  magnetMode,
  onCycleMagnet,
  stayInDraw,
  onToggleStayInDraw,
  hideAll,
  onToggleHideAll,
  lockAll,
  onToggleLockAll,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClearAll,
  objectTreeOpen,
  onToggleObjectTree,
  drawingCount,
}: DrawingRailProps) {
  const [openGroup, setOpenGroup] = useState<DrawingToolGroupId | null>(null);
  const activeGroup = TOOL_META_MAP[activeTool]?.group ?? 'cursors';

  return (
    <div className="relative flex flex-row sm:flex-col items-center gap-1 py-1 px-1.5 sm:py-1.5 sm:px-1 bg-[#0B0F17] border border-slate-800 rounded-lg select-none shrink-0 z-20 overflow-x-auto no-scrollbar sm:overflow-visible">
      {DRAWING_GROUPS.map((grp) => {
        const Icon = GROUP_ICONS[grp.id];
        const isGroupActive = activeGroup === grp.id;
        const isMenuOpen = openGroup === grp.id;
        const tools = DRAWING_TOOLS_CATALOG.filter((t) => t.group === grp.id);

        return (
          <div key={grp.id} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOpenGroup((prev) => (prev === grp.id ? null : grp.id))}
              title={`${grp.label} (${tools.length})`}
              className={`w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded transition-colors cursor-pointer ${
                isGroupActive
                  ? 'bg-[#0EA5E9]/20 text-[#38BDF8] border border-[#0EA5E9]/50'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>

            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/45 sm:hidden"
                  onClick={() => setOpenGroup(null)}
                />
                <div className="fixed inset-x-3 bottom-3 max-h-[60vh] overflow-y-auto sm:inset-auto sm:absolute sm:left-9 sm:top-0 sm:w-52 sm:max-h-[420px] bg-[#0E1522] border border-slate-700/90 rounded-lg shadow-xl p-1.5 space-y-0.5 z-50">
                  <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-800/80 mb-1 flex justify-between">
                    <span>{grp.label}</span>
                    <span>{tools.length}</span>
                  </div>
                {tools.map((tool) => {
                  const selected = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        onSelectTool(tool.id);
                        setOpenGroup(null);
                      }}
                      className={`w-full px-2 py-1.5 rounded text-left text-[11px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0EA5E9]/20 text-[#38BDF8] font-medium'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      }`}
                    >
                      <span className="truncate">{tool.label}</span>
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: tool.color }}
                      />
                    </button>
                  );
                })}
                </div>
              </>
            )}
          </div>
        );
      })}

      <div className="w-px h-5 sm:w-5 sm:h-px bg-slate-800 mx-0.5 sm:mx-0 sm:my-1 shrink-0" />

      <button
        type="button"
        onClick={onCycleMagnet}
        title={`Magnet OHLC snap: ${magnetMode.toUpperCase()}`}
        className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
          magnetMode === 'strong'
            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
            : magnetMode === 'weak'
              ? 'bg-[#0EA5E9]/15 text-[#38BDF8] border border-[#0EA5E9]/40'
              : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/70'
        }`}
      >
        <Magnet className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onToggleStayInDraw}
        title={stayInDraw ? 'Stay in Drawing Mode: ON' : 'Stay in Drawing Mode: OFF'}
        className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
          stayInDraw
            ? 'bg-[#0EA5E9]/20 text-[#38BDF8] border border-[#0EA5E9]/50'
            : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/70'
        }`}
      >
        <Pin className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onToggleLockAll}
        title={lockAll ? 'Unlock all drawings' : 'Lock all drawings'}
        className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
          lockAll ? 'text-amber-300 bg-amber-500/15' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/70'
        }`}
      >
        {lockAll ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        onClick={onToggleHideAll}
        title={hideAll ? 'Show all drawings' : 'Hide all drawings'}
        className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
          hideAll ? 'text-sky-300 bg-sky-500/15' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/70'
        }`}
      >
        {hideAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>

      <div className="w-px h-5 sm:w-5 sm:h-px bg-slate-800 mx-0.5 sm:mx-0 sm:my-1 shrink-0" />

      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo drawing"
        className="w-7 h-7 flex items-center justify-center rounded text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
      >
        <Undo2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo drawing"
        className="w-7 h-7 flex items-center justify-center rounded text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
      >
        <Redo2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onToggleObjectTree}
        title={`Object Tree (${drawingCount})`}
        className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
          objectTreeOpen
            ? 'bg-[#0EA5E9]/20 text-[#38BDF8]'
            : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onClearAll}
        disabled={drawingCount === 0}
        title="Clear all drawings on symbol"
        className="w-7 h-7 flex items-center justify-center rounded text-slate-500 hover:text-red-400 disabled:opacity-30 cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
