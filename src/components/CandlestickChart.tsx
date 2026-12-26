import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronsRight,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import type {
  Candle,
  ChartDrawing,
  ChartDrawingTool,
  ChartOverlays,
  CustomIndicatorDef,
  DetectedPattern,
  GannAnalysis,
  InstrumentSpec,
  OpenPosition,
  StrategyParams,
  TradeRecord,
} from '../types/trading';
import {
  computeBollingerBands,
  computeSessionLevels,
  computeVwapSeries,
  detectSupportResistanceZones,
} from '../lib/chartIndicators';
import {
  computeAdxDmi,
  computeAnchoredVwap,
  computeCvdAndDelta,
  computeDonchianChannels,
  computeHullMA,
  computeIchimoku,
  computeKeltnerAndSqueeze,
  computeLinearRegressionChannel,
  computeMacd,
  computePivotLevels,
  computeSupertrend,
} from '../lib/advancedIndicators';
import {
  computeNicePriceTicks,
  computeVolumeProfile,
  formatBarCountdown,
  formatCompactVolume,
} from '../lib/chartMath';
import { evaluateFormulaSeries } from '../lib/formulaEngine';
import {
  drawChartDrawings,
  globalIndexToTimeMs,
  hitTestDrawing,
  isCursorTool,
  isSingleClickTool,
  snapPriceToOhlc,
} from '../lib/chartDrawings';
import { DrawingRail } from './DrawingRail';
import { formatCurrency, formatPrice } from '../lib/formatters';

interface CandlestickChartProps {
  candles: Candle[];
  spec: InstrumentSpec;
  params: StrategyParams;
  trades: TradeRecord[];
  openPositions: OpenPosition[];
  height?: number;
  overlays?: ChartOverlays;
  gannAnalysis?: GannAnalysis | null;
  patterns?: DetectedPattern[];
  customIndicators?: CustomIndicatorDef[];
  drawings?: ChartDrawing[];
  onChangeDrawings?: (next: ChartDrawing[]) => void;
  onBarClick?: (globalIndex: number, price: number) => void;
  onUpdatePositionLevels?: (
    positionId: string,
    patch: { stopPrice?: number; targetPrice?: number }
  ) => void;
}

type ChartStyleMode =
  | 'candles'
  | 'hollow'
  | 'heikin-ashi'
  | 'bars'
  | 'line'
  | 'area'
  | 'baseline'
  | 'flow';

interface BarFillMarker {
  id: string;
  side: 'long' | 'short';
  kind: 'entry' | 'exit';
  price: number;
  pnl?: number;
  reason?: string;
}

interface DragLevelState {
  positionId: string;
  kind: 'stop' | 'target';
  price: number;
}

interface PanState {
  startX: number;
  startRightOffset: number;
  moved: boolean;
}

interface YScaleDragState {
  startY: number;
  startScale: number;
}

const DEFAULT_OVERLAYS: ChartOverlays = {
  vwap: true,
  volume: true,
  sessionHL: true,
  bollinger: false,
  supportResistance: true,
};

const BG_CANVAS = '#080C12';
const BULL_COLOR = '#0ECB81';
const BEAR_COLOR = '#F6465D';
const GRID_COLOR = 'rgba(148, 163, 184, 0.065)';
const AXIS_LINE_COLOR = 'rgba(148, 163, 184, 0.16)';
const AXIS_TEXT_COLOR = '#64748B';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

const FUTURE_MARGIN_SLOTS = 6;
const DEFAULT_VISIBLE_COUNT = 84;
const MIN_VISIBLE_COUNT = 18;

/**
 * Reusable synchronized HiDPI oscillator sub-pane canvas aligned bar-for-bar with main chart.
 */
function OscillatorSubPane({
  label,
  valueText,
  valueColor,
  width,
  padLeft,
  padRight,
  visibleCount,
  startIdx,
  endIdx,
  slotW,
  hoverSlot,
  lines,
  histogram,
  zeroLine,
  refLines,
  fixedRange,
}: {
  label: string;
  valueText: string;
  valueColor: string;
  width: number;
  padLeft: number;
  padRight: number;
  visibleCount: number;
  startIdx: number;
  endIdx: number;
  slotW: number;
  hoverSlot: number | null;
  lines: Array<{ values: number[]; color: string; lineWidth?: number; alpha?: number }>;
  histogram?: { values: number[]; posColor: string; negColor: string };
  zeroLine?: boolean;
  refLines?: number[];
  fixedRange?: [number, number];
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paneH = 68;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width < 100) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(paneH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const innerW = Math.max(60, width - padLeft - padRight);
    const top = 10;
    const bot = paneH - 8;
    const h = bot - top;

    ctx.fillStyle = BG_CANVAS;
    ctx.fillRect(0, 0, width, paneH);

    // Subtle right axis divider
    ctx.strokeStyle = AXIS_LINE_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft + innerW + 0.5, 0);
    ctx.lineTo(padLeft + innerW + 0.5, paneH);
    ctx.stroke();

    // Determine Y bounds across visible window
    let minV = fixedRange ? fixedRange[0] : Infinity;
    let maxV = fixedRange ? fixedRange[1] : -Infinity;
    if (!fixedRange) {
      for (const ln of lines) {
        for (let i = Math.max(0, startIdx); i <= endIdx && i < ln.values.length; i++) {
          const v = ln.values[i];
          if (Number.isFinite(v)) {
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }
        }
      }
      if (histogram) {
        for (let i = Math.max(0, startIdx); i <= endIdx && i < histogram.values.length; i++) {
          const v = histogram.values[i];
          if (Number.isFinite(v)) {
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }
        }
      }
      if (zeroLine) {
        minV = Math.min(minV, 0);
        maxV = Math.max(maxV, 0);
      }
      if (!Number.isFinite(minV) || !Number.isFinite(maxV) || maxV - minV < 1e-9) {
        minV = -1;
        maxV = 1;
      } else {
        const pad = (maxV - minV) * 0.12;
        minV -= pad;
        maxV += pad;
      }
    }

    const yMap = (v: number) => bot - ((v - minV) / Math.max(1e-9, maxV - minV)) * h;
    const xMap = (globalIdx: number) => padLeft + (globalIdx - startIdx + 0.5) * slotW;

    // Horizontal ref/zero lines
    const drawHLine = (val: number, dash: number[], color: string) => {
      const y = Math.round(yMap(val)) + 0.5;
      if (y < 2 || y > paneH - 2) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.setLineDash(dash);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + innerW, y);
      ctx.stroke();
      ctx.restore();
    };

    if (zeroLine) drawHLine(0, [3, 3], 'rgba(148,163,184,0.22)');
    if (refLines) {
      for (const rv of refLines) drawHLine(rv, [3, 4], 'rgba(148,163,184,0.16)');
    }

    // Clipped plot
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, 0, innerW, paneH);
    ctx.clip();

    if (histogram) {
      const y0 = yMap(0);
      const barW = Math.max(1.5, Math.min(9, slotW * 0.62));
      for (let i = Math.max(0, startIdx); i <= endIdx && i < histogram.values.length; i++) {
        const v = histogram.values[i];
        if (!Number.isFinite(v)) continue;
        const x = xMap(i) - barW / 2;
        const y1 = yMap(v);
        ctx.fillStyle = v >= 0 ? histogram.posColor : histogram.negColor;
        ctx.fillRect(x, Math.min(y0, y1), barW, Math.max(1, Math.abs(y1 - y0)));
      }
    }

    for (const ln of lines) {
      ctx.save();
      ctx.strokeStyle = ln.color;
      ctx.globalAlpha = ln.alpha ?? 1;
      ctx.lineWidth = ln.lineWidth ?? 1.3;
      ctx.beginPath();
      let started = false;
      for (let i = Math.max(0, startIdx); i <= endIdx && i < ln.values.length; i++) {
        const v = ln.values[i];
        if (!Number.isFinite(v)) {
          started = false;
          continue;
        }
        const x = xMap(i);
        const y = yMap(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Synced crosshair
    if (hoverSlot !== null && hoverSlot >= 0 && hoverSlot < visibleCount) {
      const cx = Math.round(padLeft + (hoverSlot + 0.5) * slotW) + 0.5;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, paneH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // Right axis min/max labels
    ctx.fillStyle = AXIS_TEXT_COLOR;
    ctx.font = `10px ${MONO_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const fmt = (v: number) =>
      Math.abs(v) >= 1000 ? formatCompactVolume(v) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
    ctx.fillText(fmt(maxV), padLeft + innerW + 7, top + 2);
    ctx.fillText(fmt(minV), padLeft + innerW + 7, bot - 2);
  }, [width, padLeft, padRight, visibleCount, startIdx, endIdx, slotW, hoverSlot, lines, histogram, zeroLine, refLines, fixedRange]);

  return (
    <div className="relative border-t border-slate-800/80 bg-[#080C12]">
      <div className="absolute top-1 left-2.5 z-10 flex items-center gap-2 text-[10px] font-mono tabular-nums pointer-events-none">
        <span className="text-slate-400">{label}</span>
        <span style={{ color: valueColor }}>{valueText}</span>
      </div>
      <canvas ref={canvasRef} style={{ width, height: paneH }} className="block" />
    </div>
  );
}

export function CandlestickChart({
  candles,
  spec,
  params,
  trades,
  openPositions,
  height = 380,
  overlays = DEFAULT_OVERLAYS,
  gannAnalysis = null,
  patterns = [],
  customIndicators = [],
  drawings = [],
  onChangeDrawings,
  onBarClick,
  onUpdatePositionLevels,
}: CandlestickChartProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [width, setWidth] = useState(760);
  const [chartStyle, setChartStyle] = useState<ChartStyleMode>('candles');
  const [showVolumeProfile, setShowVolumeProfile] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [manualYScale, setManualYScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Viewport window state (allows panning/zooming smoothly across ALL loaded bars)
  const [visibleCount, setVisibleCount] = useState<number>(DEFAULT_VISIBLE_COUNT);
  const [rightOffset, setRightOffset] = useState<number>(FUTURE_MARGIN_SLOTS); // >0 adds blank margin on right; <0 scrolls back

  // Pointer & crosshair state
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number; slot: number } | null>(null);
  const [dragLevel, setDragLevel] = useState<DragLevelState | null>(null);
  const [panState, setPanState] = useState<PanState | null>(null);
  const [yScaleDrag, setYScaleDrag] = useState<YScaleDragState | null>(null);
  const [activeTool, setActiveTool] = useState<ChartDrawingTool>('cursor');
  const [magnetMode, setMagnetMode] = useState<'off' | 'weak' | 'strong'>('off');
  const [stayInDraw, setStayInDraw] = useState(false);
  const [hideAllDrawings, setHideAllDrawings] = useState(false);
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [redoStack, setRedoStack] = useState<ChartDrawing[]>([]);
  const [draftDrawing, setDraftDrawing] = useState<ChartDrawing | null>(null);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Live bar countdown ticker
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keyboard shortcuts: Escape cancels drawing/fullscreen, Delete/Backspace removes selected drawing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;

      if (e.key === 'Escape') {
        if (draftDrawing) {
          setDraftDrawing(null);
          return;
        }
        if (activeTool !== 'cursor') {
          setActiveTool('cursor');
          return;
        }
        if (selectedDrawingId) {
          setSelectedDrawingId(null);
          return;
        }
        if (isFullscreen) {
          setIsFullscreen(false);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId && onChangeDrawings) {
        e.preventDefault();
        onChangeDrawings(drawings.filter((d) => d.id !== selectedDrawingId));
        setSelectedDrawingId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen, draftDrawing, activeTool, selectedDrawingId, drawings, onChangeDrawings]);

  // Reset pan/scale/draft cleanly when switching symbol
  useEffect(() => {
    setRightOffset(FUTURE_MARGIN_SLOTS);
    setManualYScale(1);
    setHoverPos(null);
    setDraftDrawing(null);
    setSelectedDrawingId(null);
  }, [spec.symbol]);

  // Observe container width reliably
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const nextW = Math.round(entries[0]?.contentRect?.width ?? 760);
      if (nextW > 140) setWidth(nextW);
    });
    ro.observe(el);
    setWidth(Math.round(el.getBoundingClientRect().width || 760));
    return () => ro.disconnect();
  }, [isFullscreen]);

  const isCompactMobile = width < 520;
  const effectiveHeight = isFullscreen
    ? Math.max(360, window.innerHeight - (isCompactMobile ? 150 : 170))
    : isCompactMobile
      ? Math.min(height, 310)
      : height;
  const maxVisibleCount = Math.max(DEFAULT_VISIBLE_COUNT, Math.min(360, candles.length));
  const clampedVisibleCount = Math.max(MIN_VISIBLE_COUNT, Math.min(maxVisibleCount, Math.round(visibleCount)));

  // Compute global start/end indices for the current visible viewport
  const minRightOffset = -(Math.max(0, candles.length - 12));
  const maxRightOffset = Math.max(FUTURE_MARGIN_SLOTS, Math.floor(clampedVisibleCount * 0.35));
  const clampedRightOffset = Math.max(minRightOffset, Math.min(maxRightOffset, rightOffset));

  const endSlotGlobal = candles.length - 1 + clampedRightOffset;
  const startIdx = Math.round(endSlotGlobal - clampedVisibleCount + 1);
  const endIdx = Math.round(endSlotGlobal);
  const isAtLiveEdge = clampedRightOffset >= FUTURE_MARGIN_SLOTS - 1;

  // Layout geometry
  const padLeft = isCompactMobile ? 4 : 8;
  const padRight = isCompactMobile
    ? spec.priceDecimals >= 4 ? 72 : 64
    : spec.priceDecimals >= 4 ? 86 : 78;
  const padTop = isCompactMobile ? 34 : 30;
  const padBottom = 26;
  const innerW = Math.max(120, width - padLeft - padRight);
  const innerH = Math.max(160, effectiveHeight - padTop - padBottom);
  const slotW = innerW / Math.max(1, clampedVisibleCount);
  const priceH = overlays.volume ? Math.round(innerH * 0.8) : innerH;
  const volTop = padTop + priceH + 4;
  const volH = overlays.volume ? Math.max(24, innerH - priceH - 4) : 0;

  const vpEnabled = showVolumeProfile || chartStyle === 'flow';

  // Full-series indicators (computed once per candle array, sliced cleanly during paint for exact alignment on pan/zoom!)
  const fullVwap = useMemo(
    () => (overlays.vwap ? computeVwapSeries(candles) : []),
    [candles, overlays.vwap]
  );
  const fullBb = useMemo(
    () => (overlays.bollinger ? computeBollingerBands(candles, 20, 2) : []),
    [candles, overlays.bollinger]
  );
  const fullHma = useMemo(
    () => (overlays.hma ? computeHullMA(candles, 16) : []),
    [candles, overlays.hma]
  );
  const fullKeltner = useMemo(
    () => (overlays.keltner ? computeKeltnerAndSqueeze(candles) : null),
    [candles, overlays.keltner]
  );
  const fullDonchian = useMemo(
    () => (overlays.donchian ? computeDonchianChannels(candles, 20) : null),
    [candles, overlays.donchian]
  );
  const fullSupertrend = useMemo(
    () => (overlays.supertrend ? computeSupertrend(candles) : null),
    [candles, overlays.supertrend]
  );
  const fullIchimoku = useMemo(
    () => (overlays.ichimoku ? computeIchimoku(candles) : null),
    [candles, overlays.ichimoku]
  );
  const srZones = useMemo(
    () => (overlays.supportResistance ? detectSupportResistanceZones(candles.slice(-180), 5) : []),
    [candles, overlays.supportResistance]
  );
  const macdData = useMemo(
    () => (overlays.macd ? computeMacd(candles) : null),
    [candles, overlays.macd]
  );
  const cvdData = useMemo(
    () => (overlays.cvd ? computeCvdAndDelta(candles) : null),
    [candles, overlays.cvd]
  );
  const adxData = useMemo(
    () => (overlays.adx ? computeAdxDmi(candles) : null),
    [candles, overlays.adx]
  );
  const customOverlays = useMemo(
    () =>
      customIndicators
        .filter((ci) => ci.enabled && ci.placement === 'overlay')
        .map((ci) => {
          const res = evaluateFormulaSeries(ci.expression, candles);
          return { def: ci, values: res.ok ? res.values : [] };
        })
        .filter((it) => it.values.length > 1),
    [customIndicators, candles]
  );
  const customSubpanes = useMemo(
    () =>
      customIndicators
        .filter((ci) => ci.enabled && ci.placement === 'subpane')
        .map((ci) => {
          const res = evaluateFormulaSeries(ci.expression, candles);
          return { def: ci, values: res.ok ? res.values : [] };
        })
        .filter((it) => it.values.length > 1),
    [customIndicators, candles]
  );

  // Visible slice for session H/L, Anchored VWAP, LinReg, Pivots, VP, and auto-Y range
  const visibleStartClamped = Math.max(0, startIdx);
  const visibleEndClamped = Math.min(candles.length - 1, endIdx);
  const visibleBars = useMemo(
    () => (candles.length > 0 && visibleEndClamped >= visibleStartClamped ? candles.slice(visibleStartClamped, visibleEndClamped + 1) : []),
    [candles, visibleStartClamped, visibleEndClamped]
  );

  const sessionLevels = useMemo(
    () => (overlays.sessionHL && visibleBars.length > 0 ? computeSessionLevels(visibleBars) : null),
    [visibleBars, overlays.sessionHL]
  );
  const anchoredVwap = useMemo(
    () => (overlays.anchoredVwap && visibleBars.length > 4 ? computeAnchoredVwap(visibleBars) : null),
    [visibleBars, overlays.anchoredVwap]
  );
  const linReg = useMemo(
    () => (overlays.linReg && visibleBars.length > 6 ? computeLinearRegressionChannel(visibleBars, Math.min(80, visibleBars.length)) : null),
    [visibleBars, overlays.linReg]
  );
  const pivots = useMemo(
    () => (overlays.pivots && visibleBars.length > 4 ? computePivotLevels(visibleBars) : null),
    [visibleBars, overlays.pivots]
  );

  const symbolOpenPositions = useMemo(
    () => openPositions.filter((p) => p.symbol === spec.symbol),
    [openPositions, spec.symbol]
  );

  // Map trades & open entries to global candle indices
  const fillsByGlobalIdx = useMemo(() => {
    const map = new Map<number, BarFillMarker[]>();
    if (candles.length === 0) return map;
    const firstTs = candles[0].time;
    const lastTs = candles[candles.length - 1].time;
    const barGap = candles.length > 1 ? Math.max(60_000, candles[1].time - candles[0].time) : 60_000;

    const findNearest = (ts: number): number | null => {
      if (ts < firstTs - barGap || ts > lastTs + barGap * 2) return null;
      // Binary search for speed across up to 1,000 bars
      let lo = 0;
      let hi = candles.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (candles[mid].time < ts) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0 && Math.abs(candles[lo - 1].time - ts) < Math.abs(candles[lo].time - ts)) {
        return lo - 1;
      }
      return lo;
    };

    const symTrades = trades.filter((t) => t.symbol === spec.symbol).slice(0, 120);
    for (const t of symTrades) {
      const exitTs = Date.parse(t.closedAtIso);
      if (!Number.isFinite(exitTs)) continue;
      const entryTs = exitTs - t.holdSeconds * 1000;
      const ei = findNearest(entryTs);
      if (ei !== null) {
        const arr = map.get(ei) ?? [];
        arr.push({ id: `${t.id}-in`, side: t.side, kind: 'entry', price: t.entryPrice });
        map.set(ei, arr);
      }
      const xi = findNearest(exitTs);
      if (xi !== null) {
        const arr = map.get(xi) ?? [];
        arr.push({ id: `${t.id}-out`, side: t.side, kind: 'exit', price: t.exitPrice, pnl: t.pnl, reason: t.exitReason });
        map.set(xi, arr);
      }
    }

    for (const p of symbolOpenPositions) {
      const oi = findNearest(p.openedAt);
      if (oi !== null) {
        const arr = map.get(oi) ?? [];
        arr.push({ id: `${p.id}-open`, side: p.side, kind: 'entry', price: p.entryPrice, reason: 'Open position' });
        map.set(oi, arr);
      }
    }
    return map;
  }, [candles, trades, symbolOpenPositions, spec.symbol]);

  // Price range (supports manual Y-axis zoom + log scale + active overlays)
  const { minPrice, maxPrice, maxVol, visHighIdx, visHighVal, visLowIdx, visLowVal } = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    let mv = 1;
    let hiIdx = -1;
    let hiVal = -Infinity;
    let loIdx = -1;
    let loVal = Infinity;

    for (let i = visibleStartClamped; i <= visibleEndClamped && i < candles.length; i++) {
      const c = candles[i];
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
      if (c.high > hiVal) {
        hiVal = c.high;
        hiIdx = i;
      }
      if (c.low < loVal) {
        loVal = c.low;
        loIdx = i;
      }
      if (c.volume > mv) mv = c.volume;
      if (overlays.vwap && fullVwap[i] != null && Number.isFinite(fullVwap[i])) {
        min = Math.min(min, fullVwap[i]);
        max = Math.max(max, fullVwap[i]);
      }
      if (overlays.bollinger && fullBb[i]?.lower != null && fullBb[i]?.upper != null) {
        min = Math.min(min, fullBb[i].lower!);
        max = Math.max(max, fullBb[i].upper!);
      }
    }

    for (const p of symbolOpenPositions) {
      const sl = dragLevel?.positionId === p.id && dragLevel.kind === 'stop' ? dragLevel.price : p.stopPrice;
      const tp = dragLevel?.positionId === p.id && dragLevel.kind === 'target' ? dragLevel.price : p.targetPrice;
      if (sl < min && sl > min * 0.9) min = Math.min(min, sl);
      if (tp > max && tp < max * 1.1) max = Math.max(max, tp);
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { minPrice: 0, maxPrice: 100, maxVol: 1, visHighIdx: -1, visHighVal: 0, visLowIdx: -1, visLowVal: 0 };
    }

    const basePad = (max - min) * 0.1 || spec.basePrice * 0.002;
    const rawMin = min - basePad;
    const rawMax = max + basePad;
    const mid = (rawMin + rawMax) / 2;
    const halfSpan = ((rawMax - rawMin) / 2) * manualYScale;
    const outMin = logScale ? Math.max(1e-6, mid - halfSpan) : mid - halfSpan;
    const outMax = Math.max(outMin + 1e-6, mid + halfSpan);
    return { minPrice: outMin, maxPrice: outMax, maxVol: mv, visHighIdx: hiIdx, visHighVal: hiVal, visLowIdx: loIdx, visLowVal: loVal };
  }, [candles, visibleStartClamped, visibleEndClamped, overlays.vwap, overlays.bollinger, fullVwap, fullBb, symbolOpenPositions, dragLevel, spec.basePrice, manualYScale, logScale]);

  const vpData = useMemo(
    () => (vpEnabled ? computeVolumeProfile(visibleBars, minPrice, maxPrice, 28) : null),
    [vpEnabled, visibleBars, minPrice, maxPrice]
  );

  // Coordinate mappers (linear or log)
  const priceToY = useCallback(
    (price: number) => {
      if (logScale) {
        const lMin = Math.log(Math.max(1e-6, minPrice));
        const lMax = Math.log(Math.max(1e-5, maxPrice));
        const lVal = Math.log(Math.max(1e-6, price));
        const r = (lVal - lMin) / Math.max(1e-9, lMax - lMin);
        return padTop + priceH - r * priceH;
      }
      const r = (price - minPrice) / Math.max(1e-9, maxPrice - minPrice);
      return padTop + priceH - r * priceH;
    },
    [logScale, minPrice, maxPrice, padTop, priceH]
  );

  const yToPrice = useCallback(
    (y: number) => {
      const clampedY = Math.max(padTop, Math.min(padTop + priceH, y));
      const r = (padTop + priceH - clampedY) / Math.max(1, priceH);
      let raw: number;
      if (logScale) {
        const lMin = Math.log(Math.max(1e-6, minPrice));
        const lMax = Math.log(Math.max(1e-5, maxPrice));
        raw = Math.exp(lMin + r * (lMax - lMin));
      } else {
        raw = minPrice + r * (maxPrice - minPrice);
      }
      const tick = spec.tickSize > 0 ? spec.tickSize : 0.01;
      const snapped = Math.round(raw / tick) * tick;
      return Number(snapped.toFixed(spec.priceDecimals));
    },
    [logScale, minPrice, maxPrice, padTop, priceH, spec.tickSize, spec.priceDecimals]
  );

  const globalToX = useCallback(
    (gIdx: number) => padLeft + (gIdx - startIdx + 0.5) * slotW,
    [padLeft, startIdx, slotW]
  );

  const lastBar = candles[candles.length - 1];
  const inferredIntervalMs = useMemo(() => {
    if (candles.length < 2) return 60_000;
    return Math.max(10_000, candles[candles.length - 1].time - candles[candles.length - 2].time);
  }, [candles]);

  // Main HiDPI Canvas paint loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width < 100) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(effectiveHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background
    ctx.fillStyle = BG_CANVAS;
    ctx.fillRect(0, 0, width, effectiveHeight);

    // 2. Horizontal nice price grid + Y-axis labels
    const priceTicks = computeNicePriceTicks(minPrice, maxPrice, Math.max(4, Math.floor(priceH / 56)));
    ctx.font = `10.5px ${MONO_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    for (const tick of priceTicks) {
      const y = Math.round(priceToY(tick)) + 0.5;
      if (y < padTop || y > padTop + priceH) continue;
      ctx.strokeStyle = GRID_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + innerW, y);
      ctx.stroke();

      ctx.fillStyle = AXIS_TEXT_COLOR;
      ctx.fillText(formatPrice(tick, spec.priceDecimals), padLeft + innerW + 8, y);
    }

    // 3. Vertical time grid + X-axis labels
    const timeStep = Math.max(4, Math.round(clampedVisibleCount / Math.max(4, Math.floor(innerW / 110))));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let g = visibleStartClamped; g <= visibleEndClamped && g < candles.length; g++) {
      if (g % timeStep !== 0) continue;
      const x = Math.round(globalToX(g)) + 0.5;
      if (x < padLeft + 18 || x > padLeft + innerW - 18) continue;
      ctx.strokeStyle = GRID_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + innerH);
      ctx.stroke();

      ctx.fillStyle = AXIS_TEXT_COLOR;
      ctx.fillText(candles[g].label, x, effectiveHeight - padBottom / 2);
    }

    // Subtle divider between plot & volume strip
    if (overlays.volume && volH > 0) {
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, Math.round(volTop - 2) + 0.5);
      ctx.lineTo(padLeft + innerW, Math.round(volTop - 2) + 0.5);
      ctx.stroke();
    }

    // ==== CLIPPED PLOT AREA (zero overlay bleed!) ====
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, innerW, innerH);
    ctx.clip();

    // 4. Support / Resistance Zones
    if (overlays.supportResistance) {
      for (const z of srZones) {
        const yTop = priceToY(z.bandHigh);
        const yBot = priceToY(z.bandLow);
        if (yBot < padTop || yTop > padTop + priceH) continue;
        const col = z.kind === 'support' ? '16, 185, 129' : '244, 63, 94';
        ctx.fillStyle = `rgba(${col}, 0.065)`;
        ctx.fillRect(padLeft, yTop, innerW, Math.max(3, yBot - yTop));
        ctx.save();
        ctx.strokeStyle = `rgba(${col}, 0.32)`;
        ctx.setLineDash([2, 4]);
        ctx.lineWidth = 1;
        const yMid = Math.round(priceToY(z.price)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padLeft, yMid);
        ctx.lineTo(padLeft + innerW, yMid);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Visible-Range Volume Profile (right edge inside plot)
    if (vpData) {
      const vpMaxW = Math.min(130, innerW * 0.22);
      for (const row of vpData.rows) {
        const yTop = priceToY(row.priceHigh);
        const yBot = priceToY(row.priceLow);
        const rh = Math.max(1, yBot - yTop - 0.8);
        const totalW = (row.totalVol / vpData.maxRowVol) * vpMaxW;
        const buyW = row.totalVol > 0 ? totalW * (row.buyVol / row.totalVol) : 0;
        const sellW = totalW - buyW;
        const rightEdge = padLeft + innerW;
        const alpha = row.isPoc ? 0.5 : row.inValueArea ? 0.28 : 0.13;
        ctx.fillStyle = `rgba(14, 203, 129, ${alpha})`;
        ctx.fillRect(rightEdge - buyW, yTop, buyW, rh);
        ctx.fillStyle = `rgba(246, 70, 93, ${alpha})`;
        ctx.fillRect(rightEdge - buyW - sellW, yTop, sellW, rh);
      }
      // POC dashed line across plot
      const yPoc = Math.round(priceToY(vpData.pocPrice)) + 0.5;
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, yPoc);
      ctx.lineTo(padLeft + innerW, yPoc);
      ctx.stroke();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.8)';
      ctx.font = `9px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(`POC ${formatPrice(vpData.pocPrice, spec.priceDecimals)}`, padLeft + 6, yPoc - 7);
      ctx.restore();
    }

    // 6. Bollinger Bands fill & lines
    if (overlays.bollinger && fullBb.length > 0) {
      const upperPts: Array<[number, number]> = [];
      const lowerPts: Array<[number, number]> = [];
      const midPts: Array<[number, number]> = [];
      for (let i = visibleStartClamped; i <= visibleEndClamped && i < fullBb.length; i++) {
        const pt = fullBb[i];
        if (pt.upper == null || pt.lower == null || pt.mid == null) continue;
        const x = globalToX(i);
        upperPts.push([x, priceToY(pt.upper)]);
        lowerPts.push([x, priceToY(pt.lower)]);
        midPts.push([x, priceToY(pt.mid)]);
      }
      if (upperPts.length > 1) {
        ctx.beginPath();
        upperPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        for (let idx = lowerPts.length - 1; idx >= 0; idx--) ctx.lineTo(lowerPts[idx][0], lowerPts[idx][1]);
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.055)';
        ctx.fill();

        const strokeLine = (pts: Array<[number, number]>, color: string, lw: number, dash: number[] = []) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = lw;
          ctx.setLineDash(dash);
          ctx.beginPath();
          pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.stroke();
          ctx.restore();
        };
        strokeLine(upperPts, 'rgba(56,189,248,0.45)', 1);
        strokeLine(lowerPts, 'rgba(56,189,248,0.45)', 1);
        strokeLine(midPts, 'rgba(148,163,184,0.38)', 0.9, [2, 3]);
      }
    }

    // Helper to draw any full-index numeric series
    const drawSeries = (arr: (number | null | undefined)[], color: string, lw = 1.25, dash: number[] = [], alpha = 0.9, offset = 0) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.globalAlpha = alpha;
      ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < arr.length; i++) {
        const gIdx = i + offset;
        if (gIdx < visibleStartClamped - 1 || gIdx > visibleEndClamped + 1) continue;
        const v = arr[i];
        if (v == null || !Number.isFinite(v)) {
          started = false;
          continue;
        }
        const x = globalToX(gIdx);
        const y = priceToY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    // 7. Advanced channel / trend overlays
    if (overlays.keltner && fullKeltner) {
      drawSeries(fullKeltner.upper, '#F59E0B', 0.95, [3, 3], 0.55);
      drawSeries(fullKeltner.lower, '#F59E0B', 0.95, [3, 3], 0.55);
      for (let i = visibleStartClamped; i <= visibleEndClamped && i < fullKeltner.squeezeOn.length; i++) {
        if (!fullKeltner.squeezeOn[i]) continue;
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(globalToX(i), padTop + priceH - 5, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (overlays.donchian && fullDonchian) {
      drawSeries(fullDonchian.upper, '#06B6D4', 0.95, [], 0.52);
      drawSeries(fullDonchian.lower, '#06B6D4', 0.95, [], 0.52);
    }
    if (overlays.ichimoku && fullIchimoku) {
      drawSeries(fullIchimoku.spanA, '#14B8A6', 1, [], 0.55);
      drawSeries(fullIchimoku.spanB, '#F97316', 1, [], 0.55);
      drawSeries(fullIchimoku.tenkan, '#60A5FA', 1, [], 0.72);
    }
    if (overlays.linReg && linReg) {
      const sG = visibleStartClamped + linReg.startIndex;
      const eG = visibleStartClamped + linReg.endIndex;
      const drawSeg = (p1: number, p2: number, col: string, lw: number, dash: number[] = []) => {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(globalToX(sG), priceToY(p1));
        ctx.lineTo(globalToX(eG), priceToY(p2));
        ctx.stroke();
        ctx.restore();
      };
      drawSeg(linReg.midStart, linReg.midEnd, 'rgba(56,189,248,0.85)', 1.2, [5, 3]);
      drawSeg(linReg.upperStart, linReg.upperEnd, 'rgba(56,189,248,0.45)', 0.9);
      drawSeg(linReg.lowerStart, linReg.lowerEnd, 'rgba(56,189,248,0.45)', 0.9);
    }
    if (overlays.pivots && pivots) {
      [
        { label: 'P', val: pivots.classic.p, col: 'rgba(148,163,184,0.55)' },
        { label: 'R1', val: pivots.classic.r1, col: 'rgba(246,70,93,0.48)' },
        { label: 'S1', val: pivots.classic.s1, col: 'rgba(14,203,129,0.48)' },
      ].forEach((lv) => {
        const y = Math.round(priceToY(lv.val)) + 0.5;
        if (y < padTop || y > padTop + priceH) return;
        ctx.save();
        ctx.strokeStyle = lv.col;
        ctx.setLineDash([2, 5]);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + innerW, y);
        ctx.stroke();
        ctx.fillStyle = lv.col;
        ctx.font = `9px ${MONO_FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(lv.label, padLeft + 5, y - 6);
        ctx.restore();
      });
    }

    // 8. Session High / Low key levels
    if (sessionLevels) {
      [
        { val: sessionLevels.sessionHigh, col: 'rgba(14,203,129,0.52)', tag: 'Hi' },
        { val: sessionLevels.sessionLow, col: 'rgba(246,70,93,0.52)', tag: 'Lo' },
      ].forEach((lv) => {
        const y = Math.round(priceToY(lv.val)) + 0.5;
        if (y < padTop || y > padTop + priceH) return;
        ctx.save();
        ctx.strokeStyle = lv.col;
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + innerW, y);
        ctx.stroke();
        ctx.restore();
      });
    }

    // 9. SMC FVG & Order Block Zones
    if (overlays.smc) {
      for (const p of patterns) {
        if (p.category !== 'smc' || p.zoneLow === undefined || p.zoneHigh === undefined) continue;
        if (p.endIndex < visibleStartClamped || p.startIndex > visibleEndClamped) continue;
        const x1 = globalToX(Math.max(visibleStartClamped, p.startIndex));
        const x2 = Math.max(x1 + 12, globalToX(Math.min(visibleEndClamped, p.endIndex)));
        const yTop = priceToY(p.zoneHigh);
        const yBot = priceToY(p.zoneLow);
        const col = p.bias === 'bullish' ? '16, 185, 129' : '244, 63, 94';
        ctx.fillStyle = `rgba(${col}, 0.11)`;
        ctx.fillRect(x1, yTop, x2 - x1, Math.max(4, yBot - yTop));
        ctx.strokeStyle = `rgba(${col}, 0.36)`;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x1, yTop, x2 - x1, Math.max(4, yBot - yTop));
      }
    }

    // 10. W.D. Gann Overlays (clipped cleanly!)
    if (overlays.gannSq9 && gannAnalysis) {
      for (const lv of gannAnalysis.sq9Levels) {
        const y = Math.round(priceToY(lv.price)) + 0.5;
        if (y < padTop || y > padTop + priceH) continue;
        const col = lv.kind === 'resistance' ? 'rgba(251,113,133,0.42)' : 'rgba(52,211,153,0.42)';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.setLineDash([1, 5]);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + innerW, y);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.font = `9px ${MONO_FONT}`;
        ctx.textAlign = 'right';
        ctx.fillText(lv.degree > 0 ? `+${lv.degree}°` : `${lv.degree}°`, padLeft + innerW - 6, y - 5);
        ctx.restore();
      }
    }
    if (overlays.gannBox && gannAnalysis) {
      const x1 = globalToX(gannAnalysis.box.startIndex);
      const x2 = globalToX(gannAnalysis.box.endIndex);
      const yTop = priceToY(gannAnalysis.box.highPrice);
      const yBot = priceToY(gannAnalysis.box.lowPrice);
      ctx.save();
      ctx.fillStyle = 'rgba(56,189,248,0.035)';
      ctx.fillRect(x1, yTop, x2 - x1, yBot - yTop);
      ctx.strokeStyle = 'rgba(56,189,248,0.38)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1, yTop, x2 - x1, yBot - yTop);
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, yBot);
      ctx.lineTo(x2, yTop);
      ctx.moveTo(x1, (yTop + yBot) / 2);
      ctx.lineTo(x2, (yTop + yBot) / 2);
      ctx.stroke();
      ctx.restore();
    }
    if (overlays.gannFan && gannAnalysis) {
      for (const ln of gannAnalysis.fanLines) {
        const isMain = ln.label === '1x1';
        ctx.save();
        ctx.strokeStyle = isMain ? 'rgba(250,204,21,0.92)' : 'rgba(56,189,248,0.42)';
        ctx.lineWidth = isMain ? 1.5 : 0.9;
        ctx.beginPath();
        ctx.moveTo(globalToX(ln.startIndex), priceToY(ln.startPrice));
        ctx.lineTo(globalToX(ln.endIndex), priceToY(ln.endPrice));
        ctx.stroke();
        ctx.restore();
      }
    }
    if (overlays.gannSwing && gannAnalysis && gannAnalysis.swingPoints.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253,224,71,0.82)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      gannAnalysis.swingPoints.forEach((pt, idx) => {
        const x = globalToX(pt.index);
        const y = priceToY(pt.price);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 11. Volume Histogram (buy/sell stacked bars inside bottom strip)
    if (overlays.volume && volH > 0) {
      const barW = Math.max(1.5, Math.min(12, slotW * 0.68));
      for (let g = visibleStartClamped; g <= visibleEndClamped && g < candles.length; g++) {
        const c = candles[g];
        const bull = c.close >= c.open;
        const x = globalToX(g) - barW / 2;
        const vh = Math.max(1.5, (c.volume / maxVol) * (volH - 4));
        const yBot = volTop + volH;
        if (chartStyle === 'flow') {
          const buyFrac = Math.max(0.05, Math.min(0.95, c.buyRatio));
          const buyH = vh * buyFrac;
          ctx.fillStyle = 'rgba(14, 203, 129, 0.42)';
          ctx.fillRect(x, yBot - buyH, barW, buyH);
          ctx.fillStyle = 'rgba(246, 70, 93, 0.42)';
          ctx.fillRect(x, yBot - vh, barW, Math.max(0.5, vh - buyH));
        } else {
          ctx.fillStyle = bull ? 'rgba(14, 203, 129, 0.25)' : 'rgba(246, 70, 93, 0.25)';
          ctx.fillRect(x, yBot - vh, barW, vh);
        }
      }
    }

    // 12. Moving Averages & Core Overlays
    drawSeries(candles.map((c) => c.emaFast), '#10B981', 1.25, [], 0.85);
    drawSeries(candles.map((c) => c.emaSlow), '#F59E0B', 1.15, [4, 3], 0.8);
    if (overlays.vwap) drawSeries(fullVwap, '#A78BFA', 1.45, [], 0.92);
    if (overlays.anchoredVwap && anchoredVwap) {
      drawSeries(anchoredVwap.fromHigh, '#FB7185', 1.15, [4, 2], 0.85, visibleStartClamped);
      drawSeries(anchoredVwap.fromLow, '#34D399', 1.15, [4, 2], 0.85, visibleStartClamped);
    }
    if (overlays.hma) drawSeries(fullHma, '#EC4899', 1.45, [], 0.9);
    if (overlays.supertrend && fullSupertrend) {
      for (let i = Math.max(1, visibleStartClamped); i <= visibleEndClamped && i < fullSupertrend.line.length; i++) {
        ctx.strokeStyle = fullSupertrend.direction[i] === 1 ? BULL_COLOR : BEAR_COLOR;
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.moveTo(globalToX(i - 1), priceToY(fullSupertrend.line[i - 1]));
        ctx.lineTo(globalToX(i), priceToY(fullSupertrend.line[i]));
        ctx.stroke();
      }
    }
    for (const { def, values } of customOverlays) {
      drawSeries(values, def.color, 1.5, [], 0.92);
    }

    // 13. Primary Price Series (8 styles: Candles, Hollow, Heikin Ashi, OHLC Bars, Line, Area, Baseline, Orderflow)
    const candleW = Math.max(2, Math.min(13, slotW * 0.7));
    if (chartStyle === 'line' || chartStyle === 'area' || chartStyle === 'baseline') {
      ctx.save();
      const firstVisibleIdx = Math.max(0, visibleStartClamped);
      const baselinePrice = candles[firstVisibleIdx]?.close ?? candles[0]?.close ?? 0;
      const baseY = priceToY(baselinePrice);

      ctx.beginPath();
      let firstX = padLeft;
      let lastX = padLeft;
      let started = false;
      for (let g = visibleStartClamped; g <= visibleEndClamped && g < candles.length; g++) {
        const x = globalToX(g);
        const y = priceToY(candles[g].close);
        if (!started) {
          ctx.moveTo(x, y);
          firstX = x;
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        lastX = x;
      }
      ctx.lineWidth = 1.75;
      ctx.strokeStyle =
        chartStyle === 'baseline'
          ? candles[Math.min(candles.length - 1, visibleEndClamped)]?.close >= baselinePrice
            ? BULL_COLOR
            : BEAR_COLOR
          : '#38BDF8';
      ctx.stroke();

      if (started && (chartStyle === 'area' || chartStyle === 'baseline')) {
        const grad = ctx.createLinearGradient(0, padTop, 0, padTop + priceH);
        grad.addColorStop(0, chartStyle === 'baseline' ? 'rgba(14, 203, 129, 0.2)' : 'rgba(56, 189, 248, 0.24)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.01)');
        ctx.lineTo(lastX, chartStyle === 'baseline' ? baseY : padTop + priceH);
        ctx.lineTo(firstX, chartStyle === 'baseline' ? baseY : padTop + priceH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }
      if (chartStyle === 'baseline') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, baseY);
        ctx.lineTo(padLeft + innerW, baseY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    } else {
      let prevHaO = candles[Math.max(0, visibleStartClamped)]?.open ?? 0;
      let prevHaC = candles[Math.max(0, visibleStartClamped)]?.close ?? 0;
      for (let g = visibleStartClamped; g <= visibleEndClamped && g < candles.length; g++) {
        const c = candles[g];
        const drawO = chartStyle === 'heikin-ashi' ? (g === visibleStartClamped ? c.open : (prevHaO + prevHaC) / 2) : c.open;
        const drawC = chartStyle === 'heikin-ashi' ? (c.open + c.high + c.low + c.close) / 4 : c.close;
        const drawH = chartStyle === 'heikin-ashi' ? Math.max(c.high, drawO, drawC) : c.high;
        const drawL = chartStyle === 'heikin-ashi' ? Math.min(c.low, drawO, drawC) : c.low;
        prevHaO = drawO;
        prevHaC = drawC;

        const bull = drawC >= drawO;
        const baseColor = bull ? BULL_COLOR : BEAR_COLOR;
        const cx = Math.round(globalToX(g)) + 0.5;
        const yH = priceToY(drawH);
        const yL = priceToY(drawL);
        const yO = priceToY(drawO);
        const yC = priceToY(drawC);
        const bodyTop = Math.min(yO, yC);
        const bodyH = Math.max(1.25, Math.abs(yC - yO));

        if (chartStyle === 'bars') {
          const tickW = Math.max(2, candleW * 0.5);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(cx, yH);
          ctx.lineTo(cx, yL);
          ctx.moveTo(cx - tickW, yO);
          ctx.lineTo(cx, yO);
          ctx.moveTo(cx, yC);
          ctx.lineTo(cx + tickW, yC);
          ctx.stroke();
          continue;
        }

        // Crisp 1px wick
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, yH);
        ctx.lineTo(cx, yL);
        ctx.stroke();

        const bx = cx - candleW / 2;
        if (chartStyle === 'hollow' && bull) {
          ctx.fillStyle = BG_CANVAS;
          ctx.fillRect(bx, bodyTop, candleW, bodyH);
          ctx.strokeStyle = BULL_COLOR;
          ctx.lineWidth = 1;
          ctx.strokeRect(bx + 0.5, bodyTop + 0.5, Math.max(1, candleW - 1), Math.max(1, bodyH - 1));
        } else if (chartStyle === 'flow') {
          const delta = Math.abs(c.buyRatio - 0.5) * 2;
          const intensity = 0.42 + Math.min(0.58, delta * 1.15);
          ctx.fillStyle = bull
            ? `rgba(14, 203, 129, ${intensity.toFixed(2)})`
            : `rgba(246, 70, 93, ${intensity.toFixed(2)})`;
          ctx.fillRect(bx, bodyTop, candleW, bodyH);
          if (delta >= 0.24 && candleW >= 4) {
            ctx.strokeStyle = bull ? '#6EE7B7' : '#FDA4AF';
            ctx.lineWidth = 0.7;
            ctx.strokeRect(bx + 0.35, bodyTop + 0.35, Math.max(1, candleW - 0.7), Math.max(1, bodyH - 0.7));
          }
        } else {
          ctx.fillStyle = baseColor;
          ctx.fillRect(bx, bodyTop, candleW, bodyH);
        }
      }
    }

    // 14. Detected Chart & Harmonic Patterns
    if (overlays.patterns) {
      for (const p of patterns) {
        if ((p.category !== 'chart' && p.category !== 'harmonic') || !p.points || p.points.length < 2) continue;
        const pts = p.points.map((pt) => ({ x: globalToX(pt.index), y: priceToY(pt.price), label: pt.label }));
        const col = p.bias === 'bullish' ? '#34D399' : p.bias === 'bearish' ? '#FB7185' : '#A78BFA';
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.3;
        if (p.category === 'harmonic') ctx.setLineDash([4, 3]);
        ctx.beginPath();
        pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.font = `9px ${MONO_FONT}`;
        ctx.textAlign = 'center';
        for (const pt of pts) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
          if (pt.label) ctx.fillText(pt.label, pt.x, pt.y - 7);
        }
        ctx.restore();
      }
    }

    // 15. Visible High / Low Callout Pins (OpenMarket polish)
    if (visHighIdx >= 0 && visHighIdx < candles.length) {
      const hx = globalToX(visHighIdx);
      const hy = priceToY(visHighVal);
      if (hy >= padTop + 10) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = `9.5px ${MONO_FONT}`;
        ctx.textAlign = hx > padLeft + innerW * 0.72 ? 'right' : 'left';
        ctx.fillText(`H ${formatPrice(visHighVal, spec.priceDecimals)}`, hx + (hx > padLeft + innerW * 0.72 ? -4 : 4), Math.max(padTop + 10, hy - 9));
      }
    }
    if (visLowIdx >= 0 && visLowIdx < candles.length) {
      const lx = globalToX(visLowIdx);
      const ly = priceToY(visLowVal);
      if (ly <= padTop + priceH - 10) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = `9.5px ${MONO_FONT}`;
        ctx.textAlign = lx > padLeft + innerW * 0.72 ? 'right' : 'left';
        ctx.fillText(`L ${formatPrice(visLowVal, spec.priceDecimals)}`, lx + (lx > padLeft + innerW * 0.72 ? -4 : 4), Math.min(padTop + priceH - 8, ly + 11));
      }
    }

    // 16. Trade Entry & Exit Markers
    for (let g = visibleStartClamped; g <= visibleEndClamped && g < candles.length; g++) {
      const markers = fillsByGlobalIdx.get(g);
      if (!markers) continue;
      const cx = globalToX(g);
      const c = candles[g];
      markers.slice(0, 3).forEach((m, mi) => {
        if (m.kind === 'entry') {
          const isLong = m.side === 'long';
          const y = isLong ? priceToY(c.low) + 11 + mi * 8 : priceToY(c.high) - 11 - mi * 8;
          ctx.fillStyle = isLong ? '#38BDF8' : '#F97316';
          ctx.strokeStyle = BG_CANVAS;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (isLong) {
            ctx.moveTo(cx, y - 5);
            ctx.lineTo(cx - 4.5, y + 3);
            ctx.lineTo(cx + 4.5, y + 3);
          } else {
            ctx.moveTo(cx, y + 5);
            ctx.lineTo(cx - 4.5, y - 3);
            ctx.lineTo(cx + 4.5, y - 3);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          const y = priceToY(m.price);
          ctx.save();
          ctx.translate(cx, y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = (m.pnl ?? 0) >= 0 ? BULL_COLOR : BEAR_COLOR;
          ctx.strokeStyle = BG_CANVAS;
          ctx.lineWidth = 1;
          ctx.fillRect(-3.5, -3.5, 7, 7);
          ctx.strokeRect(-3.5, -3.5, 7, 7);
          ctx.restore();
        }
      });
    }

    // 17. Live Price Dashed Line
    if (lastBar) {
      const ly = Math.round(priceToY(lastBar.close)) + 0.5;
      const liveBull = lastBar.close >= lastBar.open;
      const liveCol = liveBull ? BULL_COLOR : BEAR_COLOR;
      if (ly >= padTop && ly <= padTop + priceH) {
        ctx.save();
        ctx.strokeStyle = liveCol;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, ly);
        ctx.lineTo(padLeft + innerW, ly);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 17b. Interactive User Drawings & R:R Measurement Boxes
    drawChartDrawings({
      ctx,
      drawings: hideAllDrawings ? [] : drawings,
      draft: draftDrawing,
      selectedId: selectedDrawingId,
      candles,
      intervalMs: inferredIntervalMs,
      padLeft,
      innerW,
      padTop,
      priceH,
      priceDecimals: spec.priceDecimals,
      globalToX,
      priceToY,
    });

    // 18. Crosshair Lines (strictly inside plot)
    if (hoverPos && !dragLevel && !panState && !yScaleDrag) {
      const cx = Math.round(padLeft + (hoverPos.slot + 0.5) * slotW) + 0.5;
      const cy = Math.round(Math.max(padTop, Math.min(padTop + priceH, hoverPos.y))) + 0.5;
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + innerH);
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(padLeft + innerW, cy);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
    // ==== END CLIPPED PLOT AREA ====

    // 19. Axis Separator Hairlines
    ctx.strokeStyle = AXIS_LINE_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft + innerW + 0.5, 0);
    ctx.lineTo(padLeft + innerW + 0.5, effectiveHeight - padBottom);
    ctx.moveTo(0, effectiveHeight - padBottom + 0.5);
    ctx.lineTo(width, effectiveHeight - padBottom + 0.5);
    ctx.stroke();

    // 20. Live Price + Countdown Badge on Right Axis
    if (lastBar) {
      const ly = Math.max(padTop + 14, Math.min(padTop + priceH - 14, priceToY(lastBar.close)));
      const liveBull = lastBar.close >= lastBar.open;
      const countdown = isAtLiveEdge ? formatBarCountdown(lastBar.time, inferredIntervalMs, nowMs) : '';
      const badgeH = countdown ? 29 : 18;
      const bx = padLeft + innerW + 2;
      const bw = padRight - 4;
      ctx.fillStyle = liveBull ? BULL_COLOR : BEAR_COLOR;
      ctx.beginPath();
      ctx.roundRect(bx, ly - badgeH / 2, bw, badgeH, 3);
      ctx.fill();

      ctx.fillStyle = '#06110D';
      ctx.font = `700 10.2px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(lastBar.close, spec.priceDecimals), bx + 5, countdown ? ly - 6 : ly);
      if (countdown) {
        ctx.fillStyle = 'rgba(6, 17, 13, 0.78)';
        ctx.font = `600 9px ${MONO_FONT}`;
        ctx.fillText(countdown, bx + 5, ly + 7);
      }
    }

    // 21. Crosshair Y-Axis Price Pill & X-Axis Time Pill
    if (hoverPos && !dragLevel && !panState && !yScaleDrag) {
      const cy = Math.max(padTop, Math.min(padTop + priceH, hoverPos.y));
      const hoverPrice = yToPrice(cy);
      const bx = padLeft + innerW + 2;
      const bw = padRight - 4;
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, cy - 9, bw, 18, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `600 10px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(hoverPrice, spec.priceDecimals), bx + 5, cy);

      const gIdx = Math.round(startIdx + hoverPos.slot);
      if (gIdx >= 0 && gIdx < candles.length) {
        const cx = Math.max(36, Math.min(padLeft + innerW - 36, globalToX(gIdx)));
        const tLabel = candles[gIdx].label;
        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = '#475569';
        ctx.beginPath();
        ctx.roundRect(cx - 30, effectiveHeight - padBottom + 3, 60, 19, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.fillText(tLabel, cx, effectiveHeight - padBottom + 12.5);
      }
    }
  }, [
    width,
    effectiveHeight,
    candles,
    minPrice,
    maxPrice,
    maxVol,
    priceH,
    innerW,
    innerH,
    padLeft,
    padRight,
    padTop,
    padBottom,
    volTop,
    volH,
    clampedVisibleCount,
    visibleStartClamped,
    visibleEndClamped,
    slotW,
    startIdx,
    chartStyle,
    overlays,
    srZones,
    vpData,
    fullBb,
    fullVwap,
    fullHma,
    fullKeltner,
    fullDonchian,
    fullSupertrend,
    fullIchimoku,
    anchoredVwap,
    linReg,
    pivots,
    sessionLevels,
    gannAnalysis,
    patterns,
    customOverlays,
    fillsByGlobalIdx,
    visHighIdx,
    visHighVal,
    visLowIdx,
    visLowVal,
    lastBar,
    isAtLiveEdge,
    inferredIntervalMs,
    nowMs,
    hoverPos,
    dragLevel,
    panState,
    yScaleDrag,
    spec.priceDecimals,
    priceToY,
    yToPrice,
    globalToX,
    drawings,
    draftDrawing,
    selectedDrawingId,
  ]);

  // Non-passive wheel zoom so scrolling over the chart zooms smoothly without scrolling the page
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (candles.length < 20) return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.14 : 0.87;
      setVisibleCount((prev) =>
        Math.max(MIN_VISIBLE_COUNT, Math.min(maxVisibleCount, Math.round(prev * factor)))
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [candles.length, maxVisibleCount]);

  // Global drag tracking for SL/TP handles so fast vertical drags stay locked onto the line
  useEffect(() => {
    if (!dragLevel) return;
    const onMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pos = symbolOpenPositions.find((p) => p.id === dragLevel.positionId);
      if (!pos) return;
      let nextPrice = yToPrice(e.clientY - rect.top);
      const minGap = Math.max(spec.tickSize * 2, pos.entryPrice * 0.0004);
      if (pos.side === 'long') {
        nextPrice =
          dragLevel.kind === 'stop'
            ? Math.min(pos.entryPrice - minGap, nextPrice)
            : Math.max(pos.entryPrice + minGap, nextPrice);
      } else {
        nextPrice =
          dragLevel.kind === 'stop'
            ? Math.max(pos.entryPrice + minGap, nextPrice)
            : Math.min(pos.entryPrice - minGap, nextPrice);
      }
      setDragLevel((prev) =>
        prev ? { ...prev, price: Number(nextPrice.toFixed(spec.priceDecimals)) } : null
      );
    };
    const onUp = () => {
      if (onUpdatePositionLevels) {
        onUpdatePositionLevels(
          dragLevel.positionId,
          dragLevel.kind === 'stop' ? { stopPrice: dragLevel.price } : { targetPrice: dragLevel.price }
        );
      }
      setDragLevel(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragLevel, symbolOpenPositions, spec.tickSize, spec.priceDecimals, yToPrice, onUpdatePositionLevels]);

  const buildPointAt = useCallback(
    (x: number, y: number) => {
      const slot = (x - padLeft) / Math.max(2, slotW) - 0.5;
      const gIdx = startIdx + slot;
      const timeMs = globalIndexToTimeMs(gIdx, candles, inferredIntervalMs);
      const price = Number(yToPrice(y).toFixed(spec.priceDecimals));
      return { timeMs, price };
    },
    [padLeft, slotW, startIdx, candles, inferredIntervalMs, yToPrice, spec.priceDecimals]
  );

  const handlePointerDownPlot = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragLevel) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Right price axis -> vertical Y-scale drag
    if (x >= padLeft + innerW) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setYScaleDrag({ startY: y, startScale: manualYScale });
      return;
    }

    // Eraser mode: click any drawing to remove it
    if (activeTool === 'eraser' && onChangeDrawings && !lockAllDrawings) {
      const hitId = hitTestDrawing(x, y, drawings, candles, inferredIntervalMs, padLeft, innerW, globalToX, priceToY);
      if (hitId) {
        onChangeDrawings(drawings.filter((d) => d.id !== hitId));
        setSelectedDrawingId(null);
      }
      return;
    }

    // Active drawing tool placement (supports all 50 tools + OHLC magnet snap + Stay-in-Draw)
    if (!isCursorTool(activeTool) && onChangeDrawings && x >= padLeft && !lockAllDrawings) {
      const rawPt = buildPointAt(x, y);
      const nearestBarIdx = Math.max(
        0,
        Math.min(candles.length - 1, Math.round(visibleStartClamped + (x - padLeft) / Math.max(1, slotW) - 0.5))
      );
      const snappedPrice = snapPriceToOhlc(rawPt.price, candles[nearestBarIdx], magnetMode, priceToY, y);
      const pt = { ...rawPt, price: snappedPrice };

      if (isSingleClickTool(activeTool)) {
        const next: ChartDrawing = {
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: spec.symbol,
          tool: activeTool as ChartDrawing['tool'],
          points: [pt],
          createdAtIso: new Date().toISOString(),
        };
        setRedoStack([]);
        onChangeDrawings([...drawings, next]);
        setSelectedDrawingId(next.id);
        if (!stayInDraw) setActiveTool('cursor');
        return;
      }

      if (!draftDrawing) {
        const isLong = activeTool === 'rr-long';
        const isShort = activeTool === 'rr-short';
        const defaultRisk = Math.max(spec.tickSize * 6, pt.price * 0.004);
        const stopPrice = isLong ? pt.price - defaultRisk : isShort ? pt.price + defaultRisk : undefined;
        const targetPrice = isLong
          ? pt.price + defaultRisk * 2
          : isShort
            ? pt.price - defaultRisk * 2
            : undefined;
        setDraftDrawing({
          id: `draft-${Date.now()}`,
          symbol: spec.symbol,
          tool: activeTool as ChartDrawing['tool'],
          points: [pt, pt],
          stopPrice,
          targetPrice,
          createdAtIso: new Date().toISOString(),
        });
      } else {
        const p0 = draftDrawing.points[0];
        const isLong = draftDrawing.tool === 'rr-long';
        const isShort = draftDrawing.tool === 'rr-short';
        let stopPrice = draftDrawing.stopPrice;
        let targetPrice = draftDrawing.targetPrice;
        if (isLong || isShort) {
          const dist = Math.max(spec.tickSize * 4, Math.abs(pt.price - p0.price));
          if (isLong) {
            if (pt.price >= p0.price) {
              targetPrice = pt.price;
              stopPrice = Number((p0.price - dist / 2).toFixed(spec.priceDecimals));
            } else {
              stopPrice = pt.price;
              targetPrice = Number((p0.price + dist * 2).toFixed(spec.priceDecimals));
            }
          } else {
            if (pt.price <= p0.price) {
              targetPrice = pt.price;
              stopPrice = Number((p0.price + dist / 2).toFixed(spec.priceDecimals));
            } else {
              stopPrice = pt.price;
              targetPrice = Number((p0.price - dist * 2).toFixed(spec.priceDecimals));
            }
          }
        }
        const finalized: ChartDrawing = {
          ...draftDrawing,
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          points: [p0, pt],
          stopPrice,
          targetPrice,
        };
        setRedoStack([]);
        onChangeDrawings([...drawings, finalized]);
        setSelectedDrawingId(finalized.id);
        setDraftDrawing(null);
        if (!stayInDraw) setActiveTool('cursor');
      }
      return;
    }

    // Plot -> pan drag (or select drawing on clean click)
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setPanState({ startX: x, startRightOffset: clampedRightOffset, moved: false });
  };

  const handlePointerMovePlot = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (dragLevel) {
      const pos = symbolOpenPositions.find((p) => p.id === dragLevel.positionId);
      if (!pos) return;
      let nextPrice = yToPrice(y);
      const minGap = Math.max(spec.tickSize * 2, pos.entryPrice * 0.0004);
      if (pos.side === 'long') {
        nextPrice = dragLevel.kind === 'stop' ? Math.min(pos.entryPrice - minGap, nextPrice) : Math.max(pos.entryPrice + minGap, nextPrice);
      } else {
        nextPrice = dragLevel.kind === 'stop' ? Math.max(pos.entryPrice + minGap, nextPrice) : Math.min(pos.entryPrice - minGap, nextPrice);
      }
      setDragLevel({ ...dragLevel, price: Number(nextPrice.toFixed(spec.priceDecimals)) });
      return;
    }

    if (yScaleDrag) {
      const dy = y - yScaleDrag.startY;
      const factor = Math.pow(1.006, dy);
      setManualYScale(Math.max(0.25, Math.min(4.5, yScaleDrag.startScale * factor)));
      return;
    }

    if (draftDrawing && x >= padLeft && x <= padLeft + innerW) {
      const pt = buildPointAt(x, y);
      const p0 = draftDrawing.points[0];
      const isLong = draftDrawing.tool === 'rr-long';
      const isShort = draftDrawing.tool === 'rr-short';
      let stopPrice = draftDrawing.stopPrice;
      let targetPrice = draftDrawing.targetPrice;
      if (isLong || isShort) {
        const dist = Math.max(spec.tickSize * 4, Math.abs(pt.price - p0.price));
        if (isLong) {
          if (pt.price >= p0.price) {
            targetPrice = pt.price;
            stopPrice = Number((p0.price - dist / 2).toFixed(spec.priceDecimals));
          } else {
            stopPrice = pt.price;
            targetPrice = Number((p0.price + dist * 2).toFixed(spec.priceDecimals));
          }
        } else {
          if (pt.price <= p0.price) {
            targetPrice = pt.price;
            stopPrice = Number((p0.price + dist / 2).toFixed(spec.priceDecimals));
          } else {
            stopPrice = pt.price;
            targetPrice = Number((p0.price - dist * 2).toFixed(spec.priceDecimals));
          }
        }
      }
      setDraftDrawing({ ...draftDrawing, points: [p0, pt], stopPrice, targetPrice });
    }

    if (panState) {
      const dx = x - panState.startX;
      const barShift = dx / Math.max(2, slotW);
      const moved = panState.moved || Math.abs(dx) > 4;
      setPanState({ ...panState, moved });
      setRightOffset(panState.startRightOffset + barShift);
      return;
    }

    if (x < padLeft || x > padLeft + innerW || y < 0 || y > effectiveHeight - padBottom) {
      setHoverPos(null);
      return;
    }
    const slot = Math.max(0, Math.min(clampedVisibleCount - 1, Math.floor((x - padLeft) / slotW)));
    setHoverPos({ x, y, slot });
  };

  const handlePointerUpPlot = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragLevel) {
      if (onUpdatePositionLevels) {
        onUpdatePositionLevels(
          dragLevel.positionId,
          dragLevel.kind === 'stop' ? { stopPrice: dragLevel.price } : { targetPrice: dragLevel.price }
        );
      }
      setDragLevel(null);
      return;
    }
    if (yScaleDrag) {
      setYScaleDrag(null);
      return;
    }
    if (panState) {
      const wasClick = !panState.moved;
      setPanState(null);
      if (wasClick) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (x >= padLeft && x <= padLeft + innerW) {
          if (drawings.length > 0) {
            const hitId = hitTestDrawing(
              x,
              y,
              drawings,
              candles,
              inferredIntervalMs,
              padLeft,
              innerW,
              globalToX,
              priceToY
            );
            setSelectedDrawingId(hitId);
            if (hitId) return;
          } else {
            setSelectedDrawingId(null);
          }
          if (onBarClick) {
            const slot = Math.floor((x - padLeft) / slotW);
            const gIdx = Math.max(0, Math.min(candles.length - 1, Math.round(startIdx + slot)));
            if (candles[gIdx]) onBarClick(gIdx, candles[gIdx].close);
          }
        }
      }
    }
  };

  const hoverGlobalIdx = hoverPos ? Math.round(startIdx + hoverPos.slot) : null;
  const activeGlobalIdx =
    hoverGlobalIdx !== null && hoverGlobalIdx >= 0 && hoverGlobalIdx < candles.length
      ? hoverGlobalIdx
      : candles.length - 1;
  const activeBar = candles[activeGlobalIdx];
  const activeBarPct =
    activeBar && activeBar.open > 0 ? ((activeBar.close - activeBar.open) / activeBar.open) * 100 : 0;
  const activeVwap = overlays.vwap && activeGlobalIdx >= 0 ? fullVwap[activeGlobalIdx] : null;
  const activeHma = overlays.hma && activeGlobalIdx >= 0 ? fullHma[activeGlobalIdx] : null;
  const activeFills =
    hoverGlobalIdx !== null && hoverGlobalIdx >= 0 ? fillsByGlobalIdx.get(hoverGlobalIdx) ?? [] : [];

  const dragPreviewInfo = useMemo(() => {
    if (!dragLevel) return null;
    const pos = symbolOpenPositions.find((p) => p.id === dragLevel.positionId);
    if (!pos) return null;
    const delta = pos.side === 'long' ? dragLevel.price - pos.entryPrice : pos.entryPrice - dragLevel.price;
    const dollarPnl = delta * pos.qty * spec.multiplier;
    const riskDist = pos.initialRiskDist || Math.max(spec.tickSize, Math.abs(pos.entryPrice - pos.stopPrice));
    const rMult = riskDist > 0 ? delta / riskDist : 0;
    return { kind: dragLevel.kind, price: dragLevel.price, dollarPnl, rMult };
  }, [dragLevel, symbolOpenPositions, spec.multiplier, spec.tickSize]);

  const wrapperClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-[#080C12] flex flex-col p-2 sm:p-4 select-none'
    : 'relative w-full min-w-0 select-none flex flex-col';

  return (
    <div ref={outerRef} className={wrapperClass}>
      {/* TradingView-style Chart Toolbar (8 Styles, Zoom Ranges, VP, Log, Auto, Snapshot PNG, Fullscreen) */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 sm:gap-2 px-0.5 sm:px-1 pb-2 text-[11px]">
        <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0F17] border border-slate-800/90 overflow-x-auto no-scrollbar w-full sm:w-auto">
          {(
            [
              { id: 'candles', label: 'Candles' },
              { id: 'hollow', label: 'Hollow' },
              { id: 'heikin-ashi', label: 'HA' },
              { id: 'bars', label: 'Bars' },
              { id: 'line', label: 'Line' },
              { id: 'area', label: 'Area' },
              { id: 'baseline', label: 'Base' },
              { id: 'flow', label: 'Flow' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setChartStyle(mode.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartStyle === mode.id
                  ? 'bg-[#1C273B] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-400 overflow-x-auto no-scrollbar w-full sm:w-auto sm:flex-wrap">
          {(
            [
              { label: '1D', bars: 40 },
              { label: '5D', bars: 84 },
              { label: '1M', bars: 150 },
              { label: 'All', bars: Math.max(40, candles.length) },
            ] as const
          ).map((rng) => (
            <button
              key={rng.label}
              type="button"
              onClick={() => {
                setVisibleCount(Math.min(candles.length || rng.bars, rng.bars));
                setRightOffset(FUTURE_MARGIN_SLOTS);
              }}
              className="px-1.5 py-0.5 rounded border border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white cursor-pointer"
            >
              {rng.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowVolumeProfile((v) => !v)}
            title="Toggle visible-range Volume Profile & POC"
            className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
              vpEnabled
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white'
            }`}
          >
            VP
          </button>
          <button
            type="button"
            onClick={() => setLogScale((v) => !v)}
            title="Toggle logarithmic price scale"
            className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
              logScale
                ? 'border-[#0EA5E9]/60 bg-[#0EA5E9]/15 text-[#38BDF8]'
                : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white'
            }`}
          >
            Log
          </button>
          <button
            type="button"
            onClick={() => {
              setManualYScale(1);
              setVisibleCount(DEFAULT_VISIBLE_COUNT);
              setRightOffset(FUTURE_MARGIN_SLOTS);
            }}
            title="Reset zoom & auto-scale"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Auto</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const c = canvasRef.current;
              if (!c) return;
              const link = document.createElement('a');
              link.download = `${spec.symbol.replace(/[^A-Za-z0-9_-]/g, '_')}-chart.png`;
              link.href = c.toDataURL('image/png');
              link.click();
            }}
            title="Export chart snapshot as PNG"
            className="p-1 rounded border border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Expand chart fullscreen'}
            className="p-1 rounded border border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-white cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 50-Tool Drawing Rail + Main HiDPI Canvas Wrapper */}
      <div className="flex flex-col sm:flex-row items-stretch gap-1.5 min-w-0">
        {onChangeDrawings && (
          <DrawingRail
            activeTool={activeTool}
            onSelectTool={(t) => {
              setDraftDrawing(null);
              setActiveTool(t);
            }}
            magnetMode={magnetMode}
            onCycleMagnet={() =>
              setMagnetMode((m) => (m === 'off' ? 'weak' : m === 'weak' ? 'strong' : 'off'))
            }
            stayInDraw={stayInDraw}
            onToggleStayInDraw={() => setStayInDraw((v) => !v)}
            hideAll={hideAllDrawings}
            onToggleHideAll={() => setHideAllDrawings((v) => !v)}
            lockAll={lockAllDrawings}
            onToggleLockAll={() => setLockAllDrawings((v) => !v)}
            canUndo={drawings.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={() => {
              if (drawings.length === 0) return;
              const last = drawings[drawings.length - 1];
              setRedoStack((r) => [...r, last]);
              setSelectedDrawingId(null);
              onChangeDrawings(drawings.slice(0, -1));
            }}
            onRedo={() => {
              if (redoStack.length === 0) return;
              const last = redoStack[redoStack.length - 1];
              setRedoStack((r) => r.slice(0, -1));
              onChangeDrawings([...drawings, last]);
            }}
            onClearAll={() => {
              if (drawings.length === 0) return;
              setRedoStack([]);
              setSelectedDrawingId(null);
              onChangeDrawings([]);
            }}
            objectTreeOpen={false}
            onToggleObjectTree={() => {}}
            drawingCount={drawings.length}
          />
        )}
        <div
          ref={containerRef}
          onPointerDown={handlePointerDownPlot}
          onPointerMove={handlePointerMovePlot}
          onPointerUp={handlePointerUpPlot}
        onPointerCancel={handlePointerUpPlot}
        onPointerLeave={() => {
          if (!dragLevel && !panState && !yScaleDrag) setHoverPos(null);
        }}
        onDoubleClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX - rect.left >= padLeft + innerW) {
            setManualYScale(1);
          } else {
            setRightOffset(FUTURE_MARGIN_SLOTS);
            setVisibleCount(DEFAULT_VISIBLE_COUNT);
          }
        }}
        className={`relative flex-1 min-w-0 rounded-lg border border-slate-800/90 overflow-hidden bg-[#080C12] touch-none ${
          dragLevel || yScaleDrag
            ? 'cursor-ns-resize'
            : panState
              ? 'cursor-grabbing'
              : 'cursor-crosshair'
        }`}
      >
        {/* Top-Left Unboxed Live OHLCV + Delta HUD */}
        {activeBar && (
          <div className="absolute top-1.5 left-2 sm:left-2.5 right-16 sm:right-24 z-10 flex flex-wrap items-center gap-x-2 sm:gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[10.5px] font-mono tabular-nums pointer-events-none">
            <span className="text-slate-300 font-semibold">{spec.symbol}</span>
            <span className="text-slate-500 hidden sm:inline">{activeBar.label}</span>
            <span className="text-slate-400">
              O <span className="text-slate-200">{formatPrice(activeBar.open, spec.priceDecimals)}</span>
            </span>
            <span className="text-slate-400">
              H <span className="text-slate-200">{formatPrice(activeBar.high, spec.priceDecimals)}</span>
            </span>
            <span className="text-slate-400">
              L <span className="text-slate-200">{formatPrice(activeBar.low, spec.priceDecimals)}</span>
            </span>
            <span className="text-slate-400">
              C{' '}
              <span className={activeBar.close >= activeBar.open ? 'text-emerald-400' : 'text-rose-400'}>
                {formatPrice(activeBar.close, spec.priceDecimals)}
              </span>
            </span>
            <span className={activeBarPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {activeBarPct >= 0 ? '+' : ''}
              {activeBarPct.toFixed(2)}%
            </span>
            <span className="text-slate-400">
              V <span className="text-slate-200">{formatCompactVolume(activeBar.volume)}</span>
            </span>
            <span className={activeBar.buyRatio >= 0.5 ? 'text-emerald-400/90' : 'text-rose-400/90'}>
              Δ {Math.round((activeBar.buyRatio - 0.5) * 200) >= 0 ? '+' : ''}
              {Math.round((activeBar.buyRatio - 0.5) * 200)}%
            </span>
            <span className="hidden md:inline text-emerald-400/80">
              EMA{params.emaFast} {formatPrice(activeBar.emaFast, spec.priceDecimals)}
            </span>
            <span className="hidden md:inline text-amber-400/80">
              EMA{params.emaSlow} {formatPrice(activeBar.emaSlow, spec.priceDecimals)}
            </span>
            {activeVwap != null && (
              <span className="hidden lg:inline text-violet-400/90">
                VWAP {formatPrice(activeVwap, spec.priceDecimals)}
              </span>
            )}
            {activeHma != null && (
              <span className="hidden lg:inline text-pink-400/90">
                HMA {formatPrice(activeHma, spec.priceDecimals)}
              </span>
            )}
          </div>
        )}

        {/* Dragging SL / TP Live Risk & R-Multiple Preview */}
        {dragPreviewInfo && (
          <div className="absolute top-8 left-3 z-30 px-2.5 py-1 rounded border border-sky-500/45 bg-[#0F172A]/95 text-[11px] font-mono tabular-nums text-white shadow-xl pointer-events-none flex items-center gap-2">
            <span className={dragPreviewInfo.kind === 'stop' ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'}>
              {dragPreviewInfo.kind === 'stop' ? 'SL' : 'TP'}
            </span>
            <span>{formatPrice(dragPreviewInfo.price, spec.priceDecimals)}</span>
            <span className={dragPreviewInfo.dollarPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {formatCurrency(dragPreviewInfo.dollarPnl, true)} ({dragPreviewInfo.rMult >= 0 ? '+' : ''}
              {dragPreviewInfo.rMult.toFixed(2)}R)
            </span>
          </div>
        )}

        {/* Hover Fill Tooltip */}
        {hoverPos && !dragLevel && !panState && activeFills.length > 0 && (
          <div className="absolute top-8 right-24 z-20 bg-[#0F172A]/95 border border-slate-700/90 rounded px-2.5 py-1.5 text-[10.5px] font-mono tabular-nums space-y-0.5 pointer-events-none">
            {activeFills.slice(0, 3).map((m) => (
              <div key={m.id} className="flex items-center gap-2">
                <span
                  className={
                    m.kind === 'entry'
                      ? m.side === 'long'
                        ? 'text-sky-400'
                        : 'text-orange-400'
                      : (m.pnl ?? 0) >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                  }
                >
                  {m.kind === 'entry' ? `${m.side === 'long' ? 'Long' : 'Short'} In` : m.reason || 'Exit'}
                </span>
                <span className="text-slate-300">@ {formatPrice(m.price, spec.priceDecimals)}</span>
                {m.pnl !== undefined && (
                  <span className={m.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {formatCurrency(m.pnl, true)}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Jump to Latest Button when scrolled back */}
        {!isAtLiveEdge && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRightOffset(FUTURE_MARGIN_SLOTS);
            }}
            className="absolute bottom-8 right-[70px] sm:right-[86px] z-20 inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#111827]/95 text-[10.5px] font-medium text-slate-200 hover:border-sky-400 hover:text-white cursor-pointer"
          >
            <span>Latest</span>
            <ChevronsRight className="w-3 h-3" />
          </button>
        )}

        {/* Primary HiDPI Canvas */}
        <canvas
          ref={canvasRef}
          style={{ width, height: effectiveHeight }}
          className="block"
          aria-label={`${spec.symbol} interactive candlestick chart`}
        />

        {/* Interactive Draggable SL/TP Position Overlay */}
        {symbolOpenPositions.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {symbolOpenPositions.map((pos) => {
              const slVal = dragLevel?.positionId === pos.id && dragLevel.kind === 'stop' ? dragLevel.price : pos.stopPrice;
              const tpVal = dragLevel?.positionId === pos.id && dragLevel.kind === 'target' ? dragLevel.price : pos.targetPrice;
              const lines: Array<{ val: number; color: string; label: string; kind?: 'stop' | 'target' }> = [
                { val: pos.entryPrice, color: '#38BDF8', label: 'Entry' },
                { val: slVal, color: '#F6465D', label: 'SL', kind: 'stop' },
                { val: tpVal, color: '#0ECB81', label: 'TP', kind: 'target' },
              ];
              return lines.map((ln) => {
                const y = priceToY(ln.val);
                if (y < padTop - 4 || y > padTop + priceH + 4) return null;
                const canDrag = Boolean(ln.kind && onUpdatePositionLevels);
                return (
                  <div
                    key={`${pos.id}-${ln.label}`}
                    style={{ top: y - 8, left: padLeft, right: 2 }}
                    onPointerDown={(e) => {
                      if (!canDrag || !ln.kind) return;
                      e.stopPropagation();
                      setDragLevel({ positionId: pos.id, kind: ln.kind, price: ln.val });
                    }}
                    className={`absolute h-4 flex items-center ${canDrag ? 'pointer-events-auto cursor-ns-resize' : 'pointer-events-none'}`}
                  >
                    <div
                      className="flex-1 h-px"
                      style={{
                        borderTop: `1px ${ln.label === 'Entry' ? 'dashed' : 'dotted'} ${ln.color}`,
                      }}
                    />
                    <span
                      style={{ backgroundColor: ln.color, width: padRight - 4 }}
                      className="shrink-0 text-[9.5px] font-mono font-semibold text-[#06110D] px-1.5 py-0.5 rounded-[2px] text-left tabular-nums"
                    >
                      {canDrag ? '↕ ' : ''}
                      {ln.label} {formatPrice(ln.val, spec.priceDecimals)}
                    </span>
                  </div>
                );
              });
            })}
          </div>
        )}

        {/* Synced HiDPI Oscillator Sub-Panes */}
        {overlays.macd && macdData && (
          <OscillatorSubPane
            label="MACD (12,26,9)"
            valueText={`${(macdData.macd[activeGlobalIdx] ?? 0).toFixed(2)} / ${(macdData.signal[activeGlobalIdx] ?? 0).toFixed(2)}`}
            valueColor="#38BDF8"
            width={width}
            padLeft={padLeft}
            padRight={padRight}
            visibleCount={clampedVisibleCount}
            startIdx={startIdx}
            endIdx={endIdx}
            slotW={slotW}
            hoverSlot={hoverPos?.slot ?? null}
            zeroLine
            histogram={{
              values: macdData.hist,
              posColor: 'rgba(14,203,129,0.52)',
              negColor: 'rgba(246,70,93,0.52)',
            }}
            lines={[
              { values: macdData.macd, color: '#38BDF8', lineWidth: 1.25 },
              { values: macdData.signal, color: '#F59E0B', lineWidth: 1.05 },
            ]}
          />
        )}

        {overlays.cvd && cvdData && (
          <OscillatorSubPane
            label="CVD (Orderflow Proxy)"
            valueText={formatCompactVolume(cvdData.cvd[activeGlobalIdx] ?? 0)}
            valueColor="#0ECB81"
            width={width}
            padLeft={padLeft}
            padRight={padRight}
            visibleCount={clampedVisibleCount}
            startIdx={startIdx}
            endIdx={endIdx}
            slotW={slotW}
            hoverSlot={hoverPos?.slot ?? null}
            zeroLine
            histogram={{
              values: cvdData.delta,
              posColor: 'rgba(14,203,129,0.28)',
              negColor: 'rgba(246,70,93,0.28)',
            }}
            lines={[{ values: cvdData.cvd, color: '#0ECB81', lineWidth: 1.35 }]}
          />
        )}

        {overlays.adx && adxData && (
          <OscillatorSubPane
            label="ADX / DMI (14)"
            valueText={`ADX ${(adxData.adx[activeGlobalIdx] ?? 0).toFixed(1)} · +DI ${(adxData.plusDi[activeGlobalIdx] ?? 0).toFixed(0)} / -DI ${(adxData.minusDi[activeGlobalIdx] ?? 0).toFixed(0)}`}
            valueColor="#FBBF24"
            width={width}
            padLeft={padLeft}
            padRight={padRight}
            visibleCount={clampedVisibleCount}
            startIdx={startIdx}
            endIdx={endIdx}
            slotW={slotW}
            hoverSlot={hoverPos?.slot ?? null}
            refLines={[25, 50]}
            fixedRange={[0, 75]}
            lines={[
              { values: adxData.adx, color: '#FBBF24', lineWidth: 1.35 },
              { values: adxData.plusDi, color: '#0ECB81', lineWidth: 0.9, alpha: 0.78 },
              { values: adxData.minusDi, color: '#F6465D', lineWidth: 0.9, alpha: 0.78 },
            ]}
          />
        )}

        {customSubpanes.map(({ def, values }) => (
          <OscillatorSubPane
            key={`ci-sub-${def.id}`}
            label={`${def.name} (${def.shortCode})`}
            valueText={(values[activeGlobalIdx] ?? 0).toFixed(3)}
            valueColor={def.color}
            width={width}
            padLeft={padLeft}
            padRight={padRight}
            visibleCount={clampedVisibleCount}
            startIdx={startIdx}
            endIdx={endIdx}
            slotW={slotW}
            hoverSlot={hoverPos?.slot ?? null}
            zeroLine
            lines={[{ values, color: def.color, lineWidth: 1.35 }]}
          />
        ))}
        </div>
      </div>

      {/* Quiet Unboxed Key */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[10.5px] text-slate-500 px-1">
        <span>▲ Long</span>
        <span>▼ Short</span>
        <span>◆ Exit</span>
        {activeTool !== 'cursor' && (
          <span className="text-[#38BDF8]">
            Drawing: {activeTool === 'hline' ? 'click price level' : draftDrawing ? 'click end point' : 'click start point'} (Esc to cancel)
          </span>
        )}
        {selectedDrawingId && (
          <span className="text-amber-300">Drawing selected · press Delete to remove</span>
        )}
        {overlays.vwap && <span className="text-violet-400/80">VWAP</span>}
        {overlays.bollinger && <span className="text-sky-400/80">BB (20,2)</span>}
        {vpEnabled && <span className="text-amber-400/80">Volume Profile · POC</span>}
        {manualYScale !== 1 && <span className="text-sky-400">Manual Y-scale (double-click axis to reset)</span>}
      </div>
    </div>
  );
}
