import type { Candle, ChartDrawing, ChartDrawingPoint, ChartDrawingTool } from '../types/trading';
import { formatPrice } from './formatters';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXT_LEVELS = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618] as const;
export const GANN_ANGLES = [0.25, 0.5, 1, 2, 4] as const;

export type DrawingToolGroupId =
  | 'cursors'
  | 'lines'
  | 'channels'
  | 'fib_gann'
  | 'patterns'
  | 'measure'
  | 'shapes'
  | 'annotations';

export interface DrawingToolMeta {
  id: ChartDrawingTool;
  label: string;
  shortLabel: string;
  group: DrawingToolGroupId;
  clicks: 0 | 1 | 2 | 3;
  color: string;
}

export const DRAWING_GROUPS: Array<{ id: DrawingToolGroupId; label: string }> = [
  { id: 'cursors', label: 'Cursors' },
  { id: 'lines', label: 'Lines & Rays' },
  { id: 'channels', label: 'Channels & Forks' },
  { id: 'fib_gann', label: 'Fib & Gann' },
  { id: 'patterns', label: 'Elliott & XABCD' },
  { id: 'measure', label: 'Measure & R:R' },
  { id: 'shapes', label: 'Shapes & Brushes' },
  { id: 'annotations', label: 'Text & Markers' },
];

export const DRAWING_TOOLS_CATALOG: DrawingToolMeta[] = [
  // Cursors (4)
  { id: 'cursor', label: 'Crosshair', shortLabel: 'Cross', group: 'cursors', clicks: 0, color: '#94A3B8' },
  { id: 'dot', label: 'Dot Cursor', shortLabel: 'Dot', group: 'cursors', clicks: 0, color: '#94A3B8' },
  { id: 'arrow-cursor', label: 'Arrow Cursor', shortLabel: 'Arrow', group: 'cursors', clicks: 0, color: '#94A3B8' },
  { id: 'eraser', label: 'Eraser (Click Drawing)', shortLabel: 'Erase', group: 'cursors', clicks: 0, color: '#F6465D' },

  // Lines & Rays (10)
  { id: 'trendline', label: 'Trend Line', shortLabel: 'Trend', group: 'lines', clicks: 2, color: '#38BDF8' },
  { id: 'ray', label: 'Ray', shortLabel: 'Ray', group: 'lines', clicks: 2, color: '#A78BFA' },
  { id: 'info-line', label: 'Info Line (Δ / % / Bars)', shortLabel: 'Info', group: 'lines', clicks: 2, color: '#38BDF8' },
  { id: 'extended-line', label: 'Extended Line', shortLabel: 'ExtLn', group: 'lines', clicks: 2, color: '#60A5FA' },
  { id: 'trend-angle', label: 'Trend Angle (°)', shortLabel: 'Angle', group: 'lines', clicks: 2, color: '#22D3EE' },
  { id: 'hline', label: 'Horizontal Line', shortLabel: 'HLine', group: 'lines', clicks: 1, color: '#F59E0B' },
  { id: 'hray', label: 'Horizontal Ray', shortLabel: 'HRay', group: 'lines', clicks: 1, color: '#FBBF24' },
  { id: 'vline', label: 'Vertical Line', shortLabel: 'VLine', group: 'lines', clicks: 1, color: '#94A3B8' },
  { id: 'cross-line', label: 'Cross Line', shortLabel: 'XLine', group: 'lines', clicks: 1, color: '#CBD5E1' },
  { id: 'regression-trend', label: 'Regression Trend', shortLabel: 'RegTr', group: 'lines', clicks: 2, color: '#818CF8' },

  // Channels & Pitchforks (6)
  { id: 'parallel-channel', label: 'Parallel Channel', shortLabel: 'Chan', group: 'channels', clicks: 2, color: '#38BDF8' },
  { id: 'disjoint-channel', label: 'Disjoint Channel', shortLabel: 'Disj', group: 'channels', clicks: 2, color: '#22D3EE' },
  { id: 'flat-channel', label: 'Flat Top/Bottom', shortLabel: 'Flat', group: 'channels', clicks: 2, color: '#60A5FA' },
  { id: 'pitchfork', label: 'Andrews Pitchfork', shortLabel: 'Fork', group: 'channels', clicks: 2, color: '#A78BFA' },
  { id: 'schiff-fork', label: 'Schiff Pitchfork', shortLabel: 'Schiff', group: 'channels', clicks: 2, color: '#C084FC' },
  { id: 'mod-schiff-fork', label: 'Modified Schiff Fork', shortLabel: 'MSchf', group: 'channels', clicks: 2, color: '#E879F9' },

  // Fib & Gann (8)
  { id: 'fib', label: 'Fib Retracement', shortLabel: 'Fib', group: 'fib_gann', clicks: 2, color: '#38BDF8' },
  { id: 'fib-ext', label: 'Trend-Based Fib Ext', shortLabel: 'FibEx', group: 'fib_gann', clicks: 2, color: '#F59E0B' },
  { id: 'fib-channel', label: 'Fib Channel', shortLabel: 'FibCh', group: 'fib_gann', clicks: 2, color: '#38BDF8' },
  { id: 'fib-timezone', label: 'Fib Time Zones', shortLabel: 'FibTZ', group: 'fib_gann', clicks: 2, color: '#FBBF24' },
  { id: 'fib-fan', label: 'Fib Speed Fan', shortLabel: 'FibFn', group: 'fib_gann', clicks: 2, color: '#2DD4BF' },
  { id: 'gann-box-draw', label: 'Gann Box', shortLabel: 'GBox', group: 'fib_gann', clicks: 2, color: '#F59E0B' },
  { id: 'gann-fan-draw', label: 'Gann Fan', shortLabel: 'GFan', group: 'fib_gann', clicks: 2, color: '#FB923C' },
  { id: 'gann-sq-draw', label: 'Gann Square Fixed', shortLabel: 'GSq', group: 'fib_gann', clicks: 2, color: '#FBBF24' },

  // Elliott & XABCD Patterns (6)
  { id: 'xabcd', label: 'XABCD Harmonic', shortLabel: 'XABCD', group: 'patterns', clicks: 2, color: '#22D3EE' },
  { id: 'cypher-draw', label: 'Cypher Pattern', shortLabel: 'Cyphr', group: 'patterns', clicks: 2, color: '#A78BFA' },
  { id: 'hs-draw', label: 'Head & Shoulders', shortLabel: 'H&S', group: 'patterns', clicks: 2, color: '#F6465D' },
  { id: 'abcd-draw', label: 'ABCD Pattern', shortLabel: 'ABCD', group: 'patterns', clicks: 2, color: '#38BDF8' },
  { id: 'elliott-impulse', label: 'Elliott Impulse (1-5)', shortLabel: 'EW1-5', group: 'patterns', clicks: 2, color: '#0ECB81' },
  { id: 'elliott-abc', label: 'Elliott Correction (A-B-C)', shortLabel: 'ABC', group: 'patterns', clicks: 2, color: '#F59E0B' },

  // Measure, R:R & Forecasting (6)
  { id: 'rr-long', label: 'Long Position (R:R)', shortLabel: 'Long', group: 'measure', clicks: 2, color: '#0ECB81' },
  { id: 'rr-short', label: 'Short Position (R:R)', shortLabel: 'Short', group: 'measure', clicks: 2, color: '#F6465D' },
  { id: 'price-range', label: 'Price Range', shortLabel: 'ΔPx', group: 'measure', clicks: 2, color: '#38BDF8' },
  { id: 'date-range', label: 'Date / Bar Range', shortLabel: 'ΔBars', group: 'measure', clicks: 2, color: '#A78BFA' },
  { id: 'date-price-range', label: 'Date & Price Range', shortLabel: 'BoxΔ', group: 'measure', clicks: 2, color: '#60A5FA' },
  { id: 'bars-pattern', label: 'Bars Ghost Projection', shortLabel: 'Ghost', group: 'measure', clicks: 2, color: '#2DD4BF' },

  // Shapes & Brushes (6)
  { id: 'rect', label: 'Rectangle Zone', shortLabel: 'Rect', group: 'shapes', clicks: 2, color: '#38BDF8' },
  { id: 'ellipse', label: 'Ellipse', shortLabel: 'Oval', group: 'shapes', clicks: 2, color: '#A78BFA' },
  { id: 'triangle', label: 'Triangle', shortLabel: 'Tri', group: 'shapes', clicks: 2, color: '#22D3EE' },
  { id: 'arc', label: 'Curve / Arc', shortLabel: 'Arc', group: 'shapes', clicks: 2, color: '#F59E0B' },
  { id: 'brush', label: 'Brush / Path', shortLabel: 'Path', group: 'shapes', clicks: 2, color: '#E2E8F0' },
  { id: 'highlighter', label: 'Highlighter', shortLabel: 'HiLt', group: 'shapes', clicks: 2, color: '#FACC15' },

  // Text & Markers (6)
  { id: 'text-note', label: 'Text Label', shortLabel: 'Text', group: 'annotations', clicks: 1, color: '#E2E8F0' },
  { id: 'callout', label: 'Callout Box', shortLabel: 'Call', group: 'annotations', clicks: 2, color: '#38BDF8' },
  { id: 'price-label', label: 'Price Label', shortLabel: 'PxLbl', group: 'annotations', clicks: 1, color: '#FBBF24' },
  { id: 'anchored-note', label: 'Anchored Note', shortLabel: 'Note', group: 'annotations', clicks: 1, color: '#A78BFA' },
  { id: 'arrow-up', label: 'Arrow Up Marker', shortLabel: 'Up', group: 'annotations', clicks: 1, color: '#0ECB81' },
  { id: 'arrow-down', label: 'Arrow Down Marker', shortLabel: 'Down', group: 'annotations', clicks: 1, color: '#F6465D' },
  { id: 'arrow-marker', label: 'Arrow Pointer', shortLabel: 'Arr', group: 'annotations', clicks: 2, color: '#38BDF8' },
  { id: 'flag-mark', label: 'Flag Marker', shortLabel: 'Flag', group: 'annotations', clicks: 1, color: '#F59E0B' },
];

export const TOOL_META_MAP: Record<ChartDrawingTool, DrawingToolMeta> = Object.fromEntries(
  DRAWING_TOOLS_CATALOG.map((m) => [m.id, m])
) as Record<ChartDrawingTool, DrawingToolMeta>;

export const TOOL_COLORS: Record<ChartDrawingTool, string> = Object.fromEntries(
  DRAWING_TOOLS_CATALOG.map((m) => [m.id, m.color])
) as Record<ChartDrawingTool, string>;

export function isSingleClickTool(tool: ChartDrawingTool): boolean {
  return (TOOL_META_MAP[tool]?.clicks ?? 2) === 1;
}

export function isCursorTool(tool: ChartDrawingTool): boolean {
  return (TOOL_META_MAP[tool]?.clicks ?? 0) === 0;
}

export function getDrawingLabel(d: ChartDrawing): string {
  return d.label || d.text || TOOL_META_MAP[d.tool]?.label || d.tool;
}

/**
 * Converts a timestamp (ms) into a fractional global bar index so drawings remain
 * pinned to time across panning, zooming, and timeframe switches.
 */
export function timeMsToGlobalIndex(
  timeMs: number,
  candles: Candle[],
  intervalMs: number
): number {
  const n = candles.length;
  if (n === 0) return 0;
  const safeStep = Math.max(1000, intervalMs);
  if (timeMs <= candles[0].time) {
    return (timeMs - candles[0].time) / safeStep;
  }
  if (timeMs >= candles[n - 1].time) {
    return n - 1 + (timeMs - candles[n - 1].time) / safeStep;
  }
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candles[mid].time;
    if (t === timeMs) return mid;
    if (t < timeMs) lo = mid + 1;
    else hi = mid - 1;
  }
  const idx0 = Math.max(0, hi);
  const idx1 = Math.min(n - 1, lo);
  const span = candles[idx1].time - candles[idx0].time;
  if (span <= 0) return idx0;
  return idx0 + (timeMs - candles[idx0].time) / span;
}

export function globalIndexToTimeMs(
  gIdx: number,
  candles: Candle[],
  intervalMs: number
): number {
  const n = candles.length;
  if (n === 0) return Date.now();
  const safeStep = Math.max(1000, intervalMs);
  if (gIdx <= 0) return candles[0].time + gIdx * safeStep;
  if (gIdx >= n - 1) return candles[n - 1].time + (gIdx - (n - 1)) * safeStep;
  const i0 = Math.floor(gIdx);
  const frac = gIdx - i0;
  const t0 = candles[i0].time;
  const t1 = candles[i0 + 1].time;
  return Math.round(t0 + (t1 - t0) * frac);
}

/**
 * Magnet OHLC snap: finds nearest OHLC level on the closest bar.
 * Weak snaps only within thresholdPx; Strong always snaps to nearest OHLC.
 */
export function snapPriceToOhlc(
  rawPrice: number,
  bar: Candle | undefined,
  mode: 'off' | 'weak' | 'strong',
  priceToY: (p: number) => number,
  cursorY: number
): number {
  if (mode === 'off' || !bar) return rawPrice;
  const levels = [bar.open, bar.high, bar.low, bar.close];
  let best = rawPrice;
  let bestDist = Infinity;
  for (const lvl of levels) {
    const d = Math.abs(priceToY(lvl) - cursorY);
    if (d < bestDist) {
      bestDist = d;
      best = lvl;
    }
  }
  if (mode === 'strong' || bestDist <= 18) return best;
  return rawPrice;
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointToCanvas(
  pt: ChartDrawingPoint,
  candles: Candle[],
  intervalMs: number,
  globalToX: (gIdx: number) => number,
  priceToY: (p: number) => number
): { x: number; y: number } {
  const gIdx = timeMsToGlobalIndex(pt.timeMs, candles, intervalMs);
  return { x: globalToX(gIdx), y: priceToY(pt.price) };
}

export function hitTestDrawing(
  px: number,
  py: number,
  drawings: ChartDrawing[],
  candles: Candle[],
  intervalMs: number,
  padLeft: number,
  innerW: number,
  globalToX: (gIdx: number) => number,
  priceToY: (p: number) => number
): string | null {
  const threshold = 8;
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (d.hidden || d.points.length === 0) continue;
    const p1 = pointToCanvas(d.points[0], candles, intervalMs, globalToX, priceToY);

    if (d.tool === 'hline') {
      if (px >= padLeft && px <= padLeft + innerW && Math.abs(py - p1.y) <= threshold) return d.id;
      continue;
    }
    if (d.tool === 'hray') {
      if (px >= p1.x - 4 && px <= padLeft + innerW && Math.abs(py - p1.y) <= threshold) return d.id;
      continue;
    }
    if (d.tool === 'vline') {
      if (Math.abs(px - p1.x) <= threshold) return d.id;
      continue;
    }
    if (d.tool === 'cross-line') {
      if (Math.abs(px - p1.x) <= threshold || Math.abs(py - p1.y) <= threshold) return d.id;
      continue;
    }
    if (
      d.tool === 'text-note' ||
      d.tool === 'price-label' ||
      d.tool === 'anchored-note' ||
      d.tool === 'arrow-up' ||
      d.tool === 'arrow-down' ||
      d.tool === 'flag-mark'
    ) {
      if (Math.hypot(px - p1.x, py - p1.y) <= 18) return d.id;
      continue;
    }

    if (d.points.length < 2) continue;
    const p2 = pointToCanvas(d.points[1], candles, intervalMs, globalToX, priceToY);

    if (
      d.tool === 'trendline' ||
      d.tool === 'info-line' ||
      d.tool === 'trend-angle' ||
      d.tool === 'arrow-marker' ||
      d.tool === 'regression-trend'
    ) {
      if (distToSegment(px, py, p1.x, p1.y, p2.x, p2.y) <= threshold) return d.id;
      continue;
    }

    if (d.tool === 'ray' || d.tool === 'extended-line') {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const scale = Math.max(1, (innerW * 3) / Math.max(1, Math.hypot(dx, dy)));
      const sx = d.tool === 'extended-line' ? p1.x - dx * scale : p1.x;
      const sy = d.tool === 'extended-line' ? p1.y - dy * scale : p1.y;
      const ex = p1.x + dx * scale;
      const ey = p1.y + dy * scale;
      if (distToSegment(px, py, sx, sy, ex, ey) <= threshold) return d.id;
      continue;
    }

    if (d.tool === 'rr-long' || d.tool === 'rr-short') {
      const left = Math.min(p1.x, p2.x);
      const right = Math.max(left + 72, Math.max(p1.x, p2.x));
      const stopY = priceToY(d.stopPrice ?? d.points[1].price);
      const targetY = priceToY(d.targetPrice ?? d.points[0].price);
      const top = Math.min(p1.y, stopY, targetY);
      const bot = Math.max(p1.y, stopY, targetY);
      if (px >= left - 4 && px <= right + 4 && py >= top - 4 && py <= bot + 4) return d.id;
      continue;
    }

    const left = Math.min(p1.x, p2.x);
    const right = Math.max(p1.x, p2.x);
    const top = Math.min(p1.y, p2.y);
    const bot = Math.max(p1.y, p2.y);
    if (px >= left - 8 && px <= right + 8 && py >= top - 8 && py <= bot + 8) {
      return d.id;
    }
  }
  return null;
}

function applyLineStyle(ctx: CanvasRenderingContext2D, style?: ChartDrawing['lineStyle']) {
  if (style === 'dashed') ctx.setLineDash([6, 4]);
  else if (style === 'dotted') ctx.setLineDash([2, 3]);
  else ctx.setLineDash([]);
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  borderColor: string,
  textColor = '#F8FAFC',
  align: CanvasTextAlign = 'center'
) {
  const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';
  ctx.save();
  ctx.font = `600 9.5px ${mono}`;
  const tw = ctx.measureText(text).width + 10;
  const rx = align === 'left' ? x : align === 'right' ? x - tw : x - tw / 2;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.roundRect(rx, y - 7.5, tw, 15, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rx + tw / 2, y);
  ctx.restore();
}

function drawHandles(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  col: string,
  isSelected: boolean
) {
  for (const anchor of pts) {
    ctx.fillStyle = '#080C12';
    ctx.strokeStyle = isSelected ? '#F8FAFC' : col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, isSelected ? 4 : 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export function drawChartDrawings(opts: {
  ctx: CanvasRenderingContext2D;
  drawings: ChartDrawing[];
  draft: ChartDrawing | null;
  selectedId: string | null;
  candles: Candle[];
  intervalMs: number;
  padLeft: number;
  innerW: number;
  padTop: number;
  priceH: number;
  priceDecimals: number;
  globalToX: (gIdx: number) => number;
  priceToY: (p: number) => number;
}) {
  const {
    ctx,
    drawings,
    draft,
    selectedId,
    candles,
    intervalMs,
    padLeft,
    innerW,
    padTop,
    priceH,
    priceDecimals,
    globalToX,
    priceToY,
  } = opts;

  const list = draft ? [...drawings, draft] : drawings;
  if (list.length === 0) return;
  const mono = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace';

  for (const d of list) {
    if (d.hidden || d.points.length === 0) continue;
    const isDraft = draft !== null && d.id === draft.id;
    const isSelected = selectedId !== null && d.id === selectedId;
    const col = d.color || TOOL_COLORS[d.tool] || '#38BDF8';
    const lw = d.strokeWidth ?? (isSelected ? 2.1 : 1.4);
    const p1 = pointToCanvas(d.points[0], candles, intervalMs, globalToX, priceToY);

    ctx.save();
    if (isDraft) ctx.globalAlpha = 0.85;
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    applyLineStyle(ctx, d.lineStyle);

    // ─── Single-point Lines & Annotations ─────────────────────────────
    if (d.tool === 'hline' || d.tool === 'hray') {
      const y = Math.round(p1.y) + 0.5;
      if (y >= padTop && y <= padTop + priceH) {
        const startX = d.tool === 'hray' ? p1.x : padLeft;
        ctx.setLineDash(isSelected ? [] : d.lineStyle === 'solid' ? [] : [5, 4]);
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(padLeft + innerW, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const labelText = `${d.label ? `${d.label} ` : ''}${formatPrice(d.points[0].price, priceDecimals)}`;
        drawBadge(ctx, startX + 8, y - 10, labelText, col, col, 'left');
      }
      ctx.restore();
      continue;
    }

    if (d.tool === 'vline') {
      const x = Math.round(p1.x) + 0.5;
      ctx.setLineDash(isSelected ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + priceH);
      ctx.stroke();
      ctx.setLineDash([]);
      if (d.label) drawBadge(ctx, x, padTop + 12, d.label, col, '#F8FAFC');
      ctx.restore();
      continue;
    }

    if (d.tool === 'cross-line') {
      const x = Math.round(p1.x) + 0.5;
      const y = Math.round(p1.y) + 0.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + innerW, y);
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + priceH);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBadge(ctx, padLeft + 8, y - 10, formatPrice(d.points[0].price, priceDecimals), col, col, 'left');
      ctx.restore();
      continue;
    }

    if (d.tool === 'text-note' || d.tool === 'anchored-note') {
      const txt = d.text || d.label || (d.tool === 'anchored-note' ? 'Note' : 'Label');
      drawBadge(ctx, p1.x, p1.y, txt, isSelected ? '#F8FAFC' : col, '#F8FAFC');
      ctx.restore();
      continue;
    }

    if (d.tool === 'price-label') {
      drawBadge(ctx, p1.x, p1.y, formatPrice(d.points[0].price, priceDecimals), col, col, 'left');
      ctx.restore();
      continue;
    }

    if (d.tool === 'arrow-up' || d.tool === 'arrow-down') {
      const up = d.tool === 'arrow-up';
      ctx.fillStyle = col;
      ctx.beginPath();
      if (up) {
        ctx.moveTo(p1.x, p1.y - 7);
        ctx.lineTo(p1.x - 6, p1.y + 6);
        ctx.lineTo(p1.x + 6, p1.y + 6);
      } else {
        ctx.moveTo(p1.x, p1.y + 7);
        ctx.lineTo(p1.x - 6, p1.y - 6);
        ctx.lineTo(p1.x + 6, p1.y - 6);
      }
      ctx.closePath();
      ctx.fill();
      if (d.label) drawBadge(ctx, p1.x, p1.y + (up ? 16 : -16), d.label, col, col);
      ctx.restore();
      continue;
    }

    if (d.tool === 'flag-mark') {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y + 10);
      ctx.lineTo(p1.x, p1.y - 10);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y - 10);
      ctx.lineTo(p1.x + 12, p1.y - 5);
      ctx.lineTo(p1.x, p1.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (d.points.length < 2) {
      ctx.restore();
      continue;
    }

    const p2 = pointToCanvas(d.points[1], candles, intervalMs, globalToX, priceToY);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const left = Math.min(p1.x, p2.x);
    const right = Math.max(p1.x, p2.x);
    const top = Math.min(p1.y, p2.y);
    const bot = Math.max(p1.y, p2.y);
    const w = Math.max(2, right - left);
    const h = Math.max(2, bot - top);

    // ─── Lines & Rays ──────────────────────────────────────────────────
    if (
      d.tool === 'trendline' ||
      d.tool === 'ray' ||
      d.tool === 'extended-line' ||
      d.tool === 'info-line' ||
      d.tool === 'trend-angle' ||
      d.tool === 'arrow-marker'
    ) {
      let sx = p1.x;
      let sy = p1.y;
      let ex = p2.x;
      let ey = p2.y;
      const len = Math.hypot(dx, dy);
      if ((d.tool === 'ray' || d.tool === 'extended-line') && len > 1) {
        const mult = Math.max(1, (innerW * 3) / len);
        ex = p1.x + dx * mult;
        ey = p1.y + dy * mult;
        if (d.tool === 'extended-line') {
          sx = p1.x - dx * mult;
          sy = p1.y - dy * mult;
        }
      }

      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      if (d.tool === 'arrow-marker' && len > 4) {
        const ang = Math.atan2(dy, dx);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x - 10 * Math.cos(ang - 0.4), p2.y - 10 * Math.sin(ang - 0.4));
        ctx.lineTo(p2.x - 10 * Math.cos(ang + 0.4), p2.y - 10 * Math.sin(ang + 0.4));
        ctx.closePath();
        ctx.fill();
      }

      if (d.tool === 'trend-angle') {
        const deg = (-Math.atan2(dy, dx) * 180) / Math.PI;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x + Math.min(60, Math.abs(dx) + 20), p1.y);
        ctx.stroke();
        ctx.setLineDash([]);
        drawBadge(ctx, p1.x + 28, p1.y - 10, `${deg.toFixed(1)}°`, col, col);
      }

      if (d.tool === 'info-line' || isSelected || isDraft) {
        const dPrice = d.points[1].price - d.points[0].price;
        const pct = d.points[0].price > 0 ? (dPrice / d.points[0].price) * 100 : 0;
        const bars = Math.max(
          1,
          Math.abs(
            Math.round(
              timeMsToGlobalIndex(d.points[1].timeMs, candles, intervalMs) -
                timeMsToGlobalIndex(d.points[0].timeMs, candles, intervalMs)
            )
          )
        );
        const tag =
          d.tool === 'info-line'
            ? `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice, priceDecimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${bars}b`
            : `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
        drawBadge(ctx, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 14, tag, col);
      }

      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'regression-trend') {
      const i0 = Math.max(0, Math.min(candles.length - 1, Math.round(timeMsToGlobalIndex(d.points[0].timeMs, candles, intervalMs))));
      const i1 = Math.max(0, Math.min(candles.length - 1, Math.round(timeMsToGlobalIndex(d.points[1].timeMs, candles, intervalMs))));
      const a = Math.min(i0, i1);
      const b = Math.max(i0, i1);
      const count = b - a + 1;
      if (count >= 3) {
        let sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (let i = a; i <= b; i++) {
          const x = i - a;
          const y = candles[i].close;
          sx += x; sy += y; sxx += x * x; sxy += x * y;
        }
        const denom = Math.max(1e-9, count * sxx - sx * sx);
        const slope = (count * sxy - sx * sy) / denom;
        const intercept = (sy - slope * sx) / count;
        let sq = 0;
        for (let i = a; i <= b; i++) {
          const diff = candles[i].close - (intercept + slope * (i - a));
          sq += diff * diff;
        }
        const sd = Math.sqrt(sq / count) * 2;
        const x0 = globalToX(a);
        const x1 = globalToX(b);
        const y0 = priceToY(intercept);
        const y1 = priceToY(intercept + slope * (count - 1));
        ctx.fillStyle = `${col}1A`;
        ctx.beginPath();
        ctx.moveTo(x0, priceToY(intercept + sd));
        ctx.lineTo(x1, priceToY(intercept + slope * (count - 1) + sd));
        ctx.lineTo(x1, priceToY(intercept + slope * (count - 1) - sd));
        ctx.lineTo(x0, priceToY(intercept - sd));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, priceToY(intercept + sd));
        ctx.lineTo(x1, priceToY(intercept + slope * (count - 1) + sd));
        ctx.moveTo(x0, priceToY(intercept - sd));
        ctx.lineTo(x1, priceToY(intercept + slope * (count - 1) - sd));
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    // ─── Channels & Pitchforks ─────────────────────────────────────────
    if (d.tool === 'parallel-channel' || d.tool === 'disjoint-channel' || d.tool === 'flat-channel') {
      const band = Math.max(24, Math.abs(dy) * 0.45);
      const yOff = d.tool === 'flat-channel' ? 0 : dy;
      const topY1 = d.tool === 'flat-channel' ? Math.min(p1.y, p2.y) : p1.y - band;
      const topY2 = d.tool === 'flat-channel' ? Math.min(p1.y, p2.y) : p1.y + yOff - band;
      const botY1 = d.tool === 'flat-channel' ? Math.max(p1.y, p2.y) : p1.y + band;
      const botY2 = d.tool === 'flat-channel' ? Math.max(p1.y, p2.y) : d.tool === 'disjoint-channel' ? p1.y + yOff + band * 0.6 : p1.y + yOff + band;
      ctx.fillStyle = `${col}18`;
      ctx.beginPath();
      ctx.moveTo(p1.x, topY1);
      ctx.lineTo(p2.x, topY2);
      ctx.lineTo(p2.x, botY2);
      ctx.lineTo(p1.x, botY1);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p1.x, topY1);
      ctx.lineTo(p2.x, topY2);
      ctx.moveTo(p1.x, botY1);
      ctx.lineTo(p2.x, botY2);
      ctx.stroke();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, (topY1 + botY1) / 2);
      ctx.lineTo(p2.x, (topY2 + botY2) / 2);
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'pitchfork' || d.tool === 'schiff-fork' || d.tool === 'mod-schiff-fork') {
      const originX = d.tool === 'pitchfork' ? p1.x : (p1.x + p2.x) * 0.5;
      const originY = d.tool === 'mod-schiff-fork' ? (p1.y + p2.y) * 0.5 : p1.y;
      const midX = p2.x;
      const midY = p2.y;
      const spread = Math.max(22, Math.abs(dy) * 0.55);
      const mdx = midX - originX;
      const mdy = midY - originY;
      const mlen = Math.max(1, Math.hypot(mdx, mdy));
      const scale = Math.max(1.8, (innerW * 0.9) / mlen);
      const endX = originX + mdx * scale;
      const endY = originY + mdy * scale;
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(endX, endY);
      ctx.moveTo(midX, midY - spread);
      ctx.lineTo(endX, endY - spread);
      ctx.moveTo(midX, midY + spread);
      ctx.lineTo(endX, endY + spread);
      ctx.stroke();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(midX, midY - spread);
      ctx.lineTo(midX, midY + spread);
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    // ─── Fib & Gann ────────────────────────────────────────────────────
    if (d.tool === 'fib' || d.tool === 'fib-ext') {
      const rRight = Math.max(left + 56, right);
      const pStart = d.points[0].price;
      const pEnd = d.points[1].price;
      const diff = pEnd - pStart;
      const levels = d.tool === 'fib-ext' ? FIB_EXT_LEVELS : FIB_LEVELS;

      const y50 = priceToY(pEnd - diff * 0.5);
      const y618 = priceToY(pEnd - diff * 0.618);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
      ctx.fillRect(left, Math.min(y50, y618), rRight - left, Math.abs(y618 - y50));

      ctx.font = `500 9.5px ${mono}`;
      ctx.textBaseline = 'middle';
      for (const lvl of levels) {
        const price = d.tool === 'fib-ext' ? pStart + diff * lvl : pEnd - diff * lvl;
        const y = Math.round(priceToY(price)) + 0.5;
        if (y < padTop - 4 || y > padTop + priceH + 4) continue;
        ctx.strokeStyle =
          lvl === 0.618 || lvl === 1.618
            ? 'rgba(245, 158, 11, 0.9)'
            : lvl === 0 || lvl === 1
              ? 'rgba(148, 163, 184, 0.65)'
              : 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = isSelected || lvl === 0.618 ? 1.25 : 0.9;
        ctx.setLineDash(lvl === 0 || lvl === 1 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(rRight, y);
        ctx.stroke();
        ctx.fillStyle = lvl === 0.618 || lvl === 1.618 ? '#FBBF24' : '#94A3B8';
        ctx.textAlign = 'right';
        ctx.fillText(`${(lvl * 100).toFixed(1)}% (${formatPrice(price, priceDecimals)})`, rRight - 4, y - 6);
      }
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (d.tool === 'fib-channel') {
      for (const lvl of [0, 0.382, 0.618, 1, 1.618]) {
        const yOff = lvl * (dy || 40);
        ctx.strokeStyle = lvl === 0.618 ? '#F59E0B' : col;
        ctx.setLineDash(lvl === 0 || lvl === 1 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y + yOff);
        ctx.lineTo(p2.x, p1.y + yOff + (p2.y - p1.y) * 0.2);
        ctx.stroke();
      }
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'fib-timezone') {
      const baseSpan = Math.max(12, Math.abs(dx));
      const fibs = [0, 1, 2, 3, 5, 8, 13, 21];
      ctx.font = `500 9px ${mono}`;
      for (const f of fibs) {
        const x = p1.x + f * baseSpan * (dx >= 0 ? 1 : -1);
        if (x < padLeft || x > padLeft + innerW) continue;
        ctx.strokeStyle = f === 1 || f === 8 ? '#F59E0B' : 'rgba(251, 191, 36, 0.45)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + priceH);
        ctx.stroke();
        ctx.fillStyle = '#FBBF24';
        ctx.fillText(String(f), x + 3, padTop + 12);
      }
      ctx.restore();
      continue;
    }

    if (d.tool === 'fib-fan' || d.tool === 'gann-fan-draw') {
      const ratios = d.tool === 'fib-fan' ? [0.236, 0.382, 0.5, 0.618, 0.786, 1] : GANN_ANGLES;
      ctx.font = `500 9px ${mono}`;
      for (const r of ratios) {
        const ex = p1.x + (p2.x - p1.x) * 2.2;
        const ey = p1.y + (p2.y - p1.y) * r * 2.2;
        ctx.strokeStyle = r === 1 || r === 0.618 ? '#F59E0B' : col;
        ctx.lineWidth = r === 1 ? 1.5 : 1;
        ctx.setLineDash(r === 1 ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = r === 1 ? '#FBBF24' : '#94A3B8';
        ctx.fillText(d.tool === 'fib-fan' ? `${(r * 100).toFixed(0)}%` : `${r}x1`, Math.min(padLeft + innerW - 22, ex - 20), ey);
      }
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'gann-box-draw' || d.tool === 'gann-sq-draw') {
      const boxH = d.tool === 'gann-sq-draw' ? w : h;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.06)';
      ctx.fillRect(left, top, w, boxH);
      ctx.strokeRect(left, top, w, boxH);
      ctx.setLineDash([2, 3]);
      for (const frac of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(left + w * frac, top);
        ctx.lineTo(left + w * frac, top + boxH);
        ctx.moveTo(left, top + boxH * frac);
        ctx.lineTo(left + w, top + boxH * frac);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(left, top);
      ctx.lineTo(left + w, top + boxH);
      ctx.moveTo(left, top + boxH);
      ctx.lineTo(left + w, top);
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    // ─── Elliott & XABCD Multi-Point Templates ─────────────────────────
    if (
      d.tool === 'xabcd' ||
      d.tool === 'cypher-draw' ||
      d.tool === 'hs-draw' ||
      d.tool === 'abcd-draw' ||
      d.tool === 'elliott-impulse' ||
      d.tool === 'elliott-abc'
    ) {
      const templates: Record<string, Array<{ fx: number; fy: number; lbl: string }>> = {
        xabcd: [
          { fx: 0, fy: 1, lbl: 'X' },
          { fx: 0.28, fy: 0.05, lbl: 'A' },
          { fx: 0.52, fy: 0.62, lbl: 'B' },
          { fx: 0.76, fy: 0.2, lbl: 'C' },
          { fx: 1, fy: 0.85, lbl: 'D' },
        ],
        'cypher-draw': [
          { fx: 0, fy: 1, lbl: 'X' },
          { fx: 0.26, fy: 0.25, lbl: 'A' },
          { fx: 0.5, fy: 0.62, lbl: 'B' },
          { fx: 0.78, fy: 0, lbl: 'C' },
          { fx: 1, fy: 0.78, lbl: 'D' },
        ],
        'hs-draw': [
          { fx: 0, fy: 0.85, lbl: '' },
          { fx: 0.2, fy: 0.35, lbl: 'LS' },
          { fx: 0.36, fy: 0.82, lbl: '' },
          { fx: 0.5, fy: 0.02, lbl: 'H' },
          { fx: 0.64, fy: 0.82, lbl: '' },
          { fx: 0.8, fy: 0.36, lbl: 'RS' },
          { fx: 1, fy: 0.85, lbl: '' },
        ],
        'abcd-draw': [
          { fx: 0, fy: 1, lbl: 'A' },
          { fx: 0.35, fy: 0.15, lbl: 'B' },
          { fx: 0.65, fy: 0.65, lbl: 'C' },
          { fx: 1, fy: 0, lbl: 'D' },
        ],
        'elliott-impulse': [
          { fx: 0, fy: 1, lbl: '0' },
          { fx: 0.18, fy: 0.58, lbl: '1' },
          { fx: 0.32, fy: 0.78, lbl: '2' },
          { fx: 0.58, fy: 0.2, lbl: '3' },
          { fx: 0.76, fy: 0.44, lbl: '4' },
          { fx: 1, fy: 0, lbl: '5' },
        ],
        'elliott-abc': [
          { fx: 0, fy: 0, lbl: '0' },
          { fx: 0.35, fy: 0.65, lbl: 'A' },
          { fx: 0.64, fy: 0.35, lbl: 'B' },
          { fx: 1, fy: 1, lbl: 'C' },
        ],
      };
      const tpl = templates[d.tool];
      const up = d.points[1].price >= d.points[0].price;
      const pts = tpl.map((t) => ({
        x: p1.x + t.fx * dx,
        y: up ? bot - (1 - t.fy) * h : top + (1 - t.fy) * h,
        lbl: t.lbl,
      }));
      ctx.beginPath();
      pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
      ctx.fillStyle = `${col}18`;
      if (d.tool === 'xabcd' || d.tool === 'cypher-draw') {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.lineTo(pts[4].x, pts[4].y);
        ctx.closePath();
        ctx.fill();
      }
      pts.forEach((pt) => {
        if (pt.lbl) drawBadge(ctx, pt.x, pt.y - 12, pt.lbl, col, '#F8FAFC');
      });
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    // ─── Measure & R:R ─────────────────────────────────────────────────
    if (d.tool === 'rr-long' || d.tool === 'rr-short') {
      const isLong = d.tool === 'rr-long';
      const entryPrice = d.points[0].price;
      const stopPrice = d.stopPrice ?? d.points[1].price;
      const targetPrice =
        d.targetPrice ??
        (isLong
          ? entryPrice + Math.abs(entryPrice - stopPrice) * 2
          : entryPrice - Math.abs(entryPrice - stopPrice) * 2);

      const rRight = Math.max(left + 72, right);
      const boxW = rRight - left;
      const yEntry = priceToY(entryPrice);
      const yStop = priceToY(stopPrice);
      const yTarget = priceToY(targetPrice);

      ctx.fillStyle = 'rgba(14, 203, 129, 0.14)';
      ctx.strokeStyle = 'rgba(14, 203, 129, 0.65)';
      ctx.lineWidth = isSelected ? 1.5 : 1;
      ctx.fillRect(left, Math.min(yEntry, yTarget), boxW, Math.abs(yTarget - yEntry));
      ctx.strokeRect(left, Math.min(yEntry, yTarget), boxW, Math.abs(yTarget - yEntry));

      ctx.fillStyle = 'rgba(246, 70, 93, 0.14)';
      ctx.strokeStyle = 'rgba(246, 70, 93, 0.65)';
      ctx.fillRect(left, Math.min(yEntry, yStop), boxW, Math.abs(yStop - yEntry));
      ctx.strokeRect(left, Math.min(yEntry, yStop), boxW, Math.abs(yStop - yEntry));

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(left, yEntry);
      ctx.lineTo(rRight, yEntry);
      ctx.stroke();

      const riskDist = Math.abs(entryPrice - stopPrice);
      const rewardDist = Math.abs(targetPrice - entryPrice);
      const rr = riskDist > 0 ? rewardDist / riskDist : 0;
      const riskPct = entryPrice > 0 ? (riskDist / entryPrice) * 100 : 0;
      const rewardPct = entryPrice > 0 ? (rewardDist / entryPrice) * 100 : 0;

      ctx.font = `600 9.5px ${mono}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#34D399';
      ctx.fillText(`TP ${formatPrice(targetPrice, priceDecimals)} (+${rewardPct.toFixed(2)}%)`, left + 5, isLong ? yTarget + 9 : yTarget - 9);
      ctx.fillStyle = '#FB7185';
      ctx.fillText(`SL ${formatPrice(stopPrice, priceDecimals)} (-${riskPct.toFixed(2)}%)`, left + 5, isLong ? yStop - 9 : yStop + 9);
      drawBadge(ctx, left + boxW / 2, yEntry, `${isLong ? 'LONG' : 'SHORT'} · R:R 1:${rr.toFixed(2)}`, isSelected ? '#38BDF8' : 'rgba(148,163,184,0.4)');
      ctx.restore();
      continue;
    }

    if (d.tool === 'price-range' || d.tool === 'date-range' || d.tool === 'date-price-range') {
      const dPrice = d.points[1].price - d.points[0].price;
      const pct = d.points[0].price > 0 ? (dPrice / d.points[0].price) * 100 : 0;
      const bars = Math.max(
        1,
        Math.abs(
          Math.round(
            timeMsToGlobalIndex(d.points[1].timeMs, candles, intervalMs) -
              timeMsToGlobalIndex(d.points[0].timeMs, candles, intervalMs)
          )
        )
      );
      const isUp = dPrice >= 0;
      const boxCol = d.tool === 'date-range' ? '#A78BFA' : isUp ? '#0ECB81' : '#F6465D';
      ctx.fillStyle = `${boxCol}18`;
      ctx.strokeStyle = `${boxCol}AA`;
      ctx.fillRect(left, top, w, h);
      ctx.strokeRect(left, top, w, h);
      const msg =
        d.tool === 'price-range'
          ? `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice, priceDecimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`
          : d.tool === 'date-range'
            ? `${bars} bars`
            : `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice, priceDecimals)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${bars}b`;
      drawBadge(ctx, left + w / 2, top - 11, msg, boxCol);
      ctx.restore();
      continue;
    }

    if (d.tool === 'bars-pattern') {
      ctx.setLineDash([4, 3]);
      ctx.fillStyle = `${col}14`;
      ctx.fillRect(left, top, w, h);
      ctx.strokeRect(left, top, w, h);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p1.x + w * 0.35, p1.y + dy * 0.6);
      ctx.lineTo(p1.x + w * 0.65, p1.y + dy * 0.25);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      drawBadge(ctx, left + w / 2, top - 10, 'Projection', col);
      ctx.restore();
      continue;
    }

    // ─── Shapes, Brushes & Callout ─────────────────────────────────────
    if (d.tool === 'rect') {
      ctx.fillStyle = `${col}1E`;
      ctx.fillRect(left, top, w, h);
      ctx.strokeRect(left, top, w, h);
      if (d.label) drawBadge(ctx, left + 8, top + 10, d.label, col, col, 'left');
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'ellipse') {
      ctx.fillStyle = `${col}1E`;
      ctx.beginPath();
      ctx.ellipse(left + w / 2, top + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'triangle') {
      ctx.fillStyle = `${col}1E`;
      ctx.beginPath();
      ctx.moveTo(left + w / 2, top);
      ctx.lineTo(right, bot);
      ctx.lineTo(left, bot);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'arc') {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo((p1.x + p2.x) / 2, Math.min(p1.y, p2.y) - Math.max(24, h * 0.5), p2.x, p2.y);
      ctx.stroke();
      drawHandles(ctx, [p1, p2], col, isSelected);
      ctx.restore();
      continue;
    }

    if (d.tool === 'brush' || d.tool === 'highlighter') {
      ctx.lineWidth = d.tool === 'highlighter' ? 10 : Math.max(2, lw);
      ctx.globalAlpha = d.tool === 'highlighter' ? 0.28 : 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const canvasPts = d.points.map((pt) => pointToCanvas(pt, candles, intervalMs, globalToX, priceToY));
      canvasPts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (d.tool === 'callout') {
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      drawBadge(ctx, p2.x, p2.y, d.text || d.label || 'Callout', col, '#F8FAFC');
      ctx.restore();
      continue;
    }

    ctx.restore();
  }
}
