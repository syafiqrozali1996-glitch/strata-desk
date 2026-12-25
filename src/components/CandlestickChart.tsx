import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, InstrumentSpec, OpenPosition, StrategyParams, TradeRecord } from '../types/trading';
import { formatCurrency, formatPrice } from '../lib/formatters';

interface CandlestickChartProps {
  candles: Candle[];
  spec: InstrumentSpec;
  params: StrategyParams;
  trades: TradeRecord[];
  openPositions: OpenPosition[];
  height?: number;
}

interface BarFillMarker {
  id: string;
  side: 'long' | 'short';
  kind: 'entry' | 'exit';
  price: number;
  pnl?: number;
  reason?: string;
}

export function CandlestickChart({
  candles,
  spec,
  params,
  trades,
  openPositions,
  height = 350,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(760);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const nextWidth = Math.round(entries[0]?.contentRect?.width ?? 760);
      if (nextWidth > 200) setWidth(nextWidth);
    });
    ro.observe(el);
    setWidth(Math.round(el.getBoundingClientRect().width || 760));
    return () => ro.disconnect();
  }, []);

  const visible = useMemo(() => candles.slice(-68), [candles]);
  const symbolOpenPositions = useMemo(
    () => openPositions.filter((p) => p.symbol === spec.symbol),
    [openPositions, spec.symbol]
  );

  // Map closed trades onto the nearest visible bar by timestamp
  const fillsByBar = useMemo(() => {
    const map = new Map<number, BarFillMarker[]>();
    if (visible.length === 0) return map;
    const firstTs = visible[0].time;
    const lastTs = visible[visible.length - 1].time;
    const barGap = visible.length > 1 ? Math.max(60_000, visible[1].time - visible[0].time) : 60_000;

    const findNearestIdx = (ts: number): number | null => {
      if (ts < firstTs - barGap || ts > lastTs + barGap * 2) return null;
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < visible.length; i++) {
        const diff = Math.abs(visible[i].time - ts);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const symTrades = trades.filter((t) => t.symbol === spec.symbol).slice(0, 40);
    for (const t of symTrades) {
      const exitTs = Date.parse(t.closedAtIso);
      if (!Number.isFinite(exitTs)) continue;
      const entryTs = exitTs - t.holdSeconds * 1000;

      const entryIdx = findNearestIdx(entryTs);
      if (entryIdx !== null) {
        const arr = map.get(entryIdx) ?? [];
        arr.push({
          id: `${t.id}-in`,
          side: t.side,
          kind: 'entry',
          price: t.entryPrice,
        });
        map.set(entryIdx, arr);
      }

      const exitIdx = findNearestIdx(exitTs);
      if (exitIdx !== null) {
        const arr = map.get(exitIdx) ?? [];
        arr.push({
          id: `${t.id}-out`,
          side: t.side,
          kind: 'exit',
          price: t.exitPrice,
          pnl: t.pnl,
          reason: t.exitReason,
        });
        map.set(exitIdx, arr);
      }
    }

    for (const p of symbolOpenPositions) {
      const idx = findNearestIdx(p.openedAt);
      if (idx !== null) {
        const arr = map.get(idx) ?? [];
        arr.push({
          id: `${p.id}-open`,
          side: p.side,
          kind: 'entry',
          price: p.entryPrice,
          reason: 'Open position',
        });
        map.set(idx, arr);
      }
    }
    return map;
  }, [visible, trades, symbolOpenPositions, spec.symbol]);

  const padLeft = 10;
  const padRight = spec.priceDecimals >= 4 ? 78 : 70;
  const padTop = 14;
  const padBottom = 26;
  const innerW = Math.max(120, width - padLeft - padRight);
  const innerH = Math.max(140, height - padTop - padBottom);
  const priceH = innerH * 0.79;
  const volTop = padTop + priceH + 10;
  const volH = innerH - priceH - 10;

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    let mv = 1;
    for (const c of visible) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
      if (c.emaFast < min) min = c.emaFast;
      if (c.emaFast > max) max = c.emaFast;
      if (c.emaSlow < min) min = c.emaSlow;
      if (c.emaSlow > max) max = c.emaSlow;
      if (c.volume > mv) mv = c.volume;
    }
    for (const p of symbolOpenPositions) {
      if (p.stopPrice < min && p.stopPrice > min * 0.94) min = Math.min(min, p.stopPrice);
      if (p.targetPrice > max && p.targetPrice < max * 1.06) max = Math.max(max, p.targetPrice);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { minPrice: 0, maxPrice: 100, maxVol: 1 };
    }
    const pad = (max - min) * 0.1 || spec.basePrice * 0.002;
    return { minPrice: min - pad, maxPrice: max + pad, maxVol: mv };
  }, [visible, symbolOpenPositions, spec.basePrice]);

  const yPrice = (val: number) => {
    const ratio = (val - minPrice) / Math.max(1e-9, maxPrice - minPrice);
    return padTop + priceH - ratio * priceH;
  };

  const slotW = innerW / Math.max(1, visible.length);
  const candleW = Math.max(2.5, Math.min(11, slotW * 0.66));
  const xCenter = (idx: number) => padLeft + idx * slotW + slotW / 2;

  const emaFastPoints = useMemo(
    () => visible.map((c, i) => `${xCenter(i).toFixed(1)},${yPrice(c.emaFast).toFixed(1)}`).join(' '),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, minPrice, maxPrice, width, height]
  );

  const emaSlowPoints = useMemo(
    () => visible.map((c, i) => `${xCenter(i).toFixed(1)},${yPrice(c.emaSlow).toFixed(1)}`).join(' '),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, minPrice, maxPrice, width, height]
  );

  const gridTicks = useMemo(() => {
    const steps = 4;
    const arr: number[] = [];
    for (let i = 0; i <= steps; i++) {
      arr.push(minPrice + ((maxPrice - minPrice) * i) / steps);
    }
    return arr;
  }, [minPrice, maxPrice]);

  const activeBar = hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : visible[visible.length - 1];
  const activeFills = hoverIdx !== null ? fillsByBar.get(hoverIdx) ?? [] : [];
  const lastBar = visible[visible.length - 1];

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < padLeft || x > padLeft + innerW) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.floor((x - padLeft) / slotW);
    if (idx >= 0 && idx < visible.length) {
      setHoverIdx(idx);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full select-none">
      {/* Compact OHLC readout strip */}
      {activeBar && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400 px-1 mb-1.5">
          <span className="text-slate-300">{activeBar.label}</span>
          <span>
            O <span className="text-slate-200">{formatPrice(activeBar.open, spec.priceDecimals)}</span>
          </span>
          <span>
            H <span className="text-slate-200">{formatPrice(activeBar.high, spec.priceDecimals)}</span>
          </span>
          <span>
            L <span className="text-slate-200">{formatPrice(activeBar.low, spec.priceDecimals)}</span>
          </span>
          <span>
            C{' '}
            <span className={activeBar.close >= activeBar.open ? 'text-emerald-400' : 'text-red-400'}>
              {formatPrice(activeBar.close, spec.priceDecimals)}
            </span>
          </span>
          <span>
            V <span className="text-slate-300">{Math.round(activeBar.volume).toLocaleString()}</span>
          </span>
          <span className="text-emerald-400/90">
            EMA{params.emaFast} {formatPrice(activeBar.emaFast, spec.priceDecimals)}
          </span>
          <span className="text-amber-400/90">
            EMA{params.emaSlow} {formatPrice(activeBar.emaSlow, spec.priceDecimals)}
          </span>
        </div>
      )}

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        className="block w-full overflow-visible cursor-crosshair"
        role="img"
        aria-label={`${spec.symbol} OHLC candlestick chart with trade fill markers`}
      >
        {/* Horizontal price grid */}
        {gridTicks.map((tick, idx) => {
          const y = yPrice(tick);
          return (
            <g key={`grid-${idx}`}>
              <line
                x1={padLeft}
                x2={padLeft + innerW}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.09)"
                strokeWidth={1}
              />
              <text
                x={padLeft + innerW + 8}
                y={y + 3.5}
                fill="#64748B"
                fontSize={10.5}
                fontFamily="JetBrains Mono, monospace"
              >
                {formatPrice(tick, spec.priceDecimals)}
              </text>
            </g>
          );
        })}

        {/* Open position Entry / Stop / Target guide lines */}
        {symbolOpenPositions.map((pos) => {
          const lines = [
            { val: pos.entryPrice, color: '#38BDF8', label: `Entry` },
            { val: pos.stopPrice, color: '#EF4444', label: `SL` },
            { val: pos.targetPrice, color: '#22C55E', label: `TP` },
          ];
          return (
            <g key={`poslines-${pos.id}`}>
              {lines.map((ln) => {
                const y = yPrice(ln.val);
                if (y < padTop || y > padTop + priceH) return null;
                return (
                  <g key={ln.label}>
                    <line
                      x1={padLeft}
                      x2={padLeft + innerW}
                      y1={y}
                      y2={y}
                      stroke={ln.color}
                      strokeWidth={1}
                      strokeDasharray={ln.label === 'Entry' ? '5 3' : '3 3'}
                      opacity={0.78}
                    />
                    <rect
                      x={padLeft + innerW + 2}
                      y={y - 8}
                      width={padRight - 4}
                      height={16}
                      rx={3}
                      fill={ln.color}
                      opacity={0.2}
                    />
                    <text
                      x={padLeft + innerW + 6}
                      y={y + 3.5}
                      fill={ln.color}
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {ln.label} {formatPrice(ln.val, spec.priceDecimals)}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Volume sub-pane bars */}
        {visible.map((c, i) => {
          const bull = c.close >= c.open;
          const x = xCenter(i) - candleW / 2;
          const vh = Math.max(1.5, (c.volume / maxVol) * volH);
          return (
            <rect
              key={`v-${c.time}-${i}`}
              x={x}
              y={volTop + volH - vh}
              width={candleW}
              height={vh}
              fill={bull ? '#22C55E' : '#EF4444'}
              opacity={0.24}
              rx={1}
            />
          );
        })}

        {/* EMA overlays */}
        <polyline
          fill="none"
          stroke="#22C55E"
          strokeWidth={1.35}
          opacity={0.85}
          points={emaFastPoints}
        />
        <polyline
          fill="none"
          stroke="#F59E0B"
          strokeWidth={1.3}
          strokeDasharray="4 3"
          opacity={0.85}
          points={emaSlowPoints}
        />

        {/* OHLC candlesticks */}
        {visible.map((c, i) => {
          const bull = c.close >= c.open;
          const color = bull ? '#22C55E' : '#EF4444';
          const cx = xCenter(i);
          const yHigh = yPrice(c.high);
          const yLow = yPrice(c.low);
          const yOpen = yPrice(c.open);
          const yClose = yPrice(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
          return (
            <g key={`c-${c.time}-${i}`}>
              <line x1={cx} x2={cx} y1={yHigh} y2={yLow} stroke={color} strokeWidth={1.1} />
              <rect
                x={cx - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
                rx={0.6}
                opacity={hoverIdx === i ? 1 : 0.92}
              />
            </g>
          );
        })}

        {/* Trade entry & exit fill markers */}
        {visible.map((c, i) => {
          const markers = fillsByBar.get(i);
          if (!markers || markers.length === 0) return null;
          const cx = xCenter(i);
          return (
            <g key={`fills-${i}`}>
              {markers.slice(0, 3).map((m, mi) => {
                if (m.kind === 'entry') {
                  const isLong = m.side === 'long';
                  const y = isLong ? yPrice(c.low) + 10 + mi * 8 : yPrice(c.high) - 10 - mi * 8;
                  const pts = isLong
                    ? `${cx},${y - 5} ${cx - 4.5},${y + 3} ${cx + 4.5},${y + 3}`
                    : `${cx},${y + 5} ${cx - 4.5},${y - 3} ${cx + 4.5},${y - 3}`;
                  return (
                    <polygon
                      key={m.id}
                      points={pts}
                      fill={isLong ? '#38BDF8' : '#F97316'}
                      stroke="#0B0F17"
                      strokeWidth={0.8}
                    />
                  );
                }
                const win = (m.pnl ?? 0) >= 0;
                const y = Math.max(padTop + 6, Math.min(padTop + priceH - 6, yPrice(m.price)));
                return (
                  <rect
                    key={m.id}
                    x={cx - 3.5}
                    y={y - 3.5}
                    width={7}
                    height={7}
                    transform={`rotate(45 ${cx} ${y})`}
                    fill={win ? '#22C55E' : '#EF4444'}
                    stroke="#0B0F17"
                    strokeWidth={0.9}
                  />
                );
              })}
            </g>
          );
        })}

        {/* Last price horizontal marker */}
        {lastBar && (
          <g>
            <line
              x1={padLeft}
              x2={padLeft + innerW}
              y1={yPrice(lastBar.close)}
              y2={yPrice(lastBar.close)}
              stroke="#38BDF8"
              strokeWidth={1}
              strokeDasharray="2 3"
              opacity={0.55}
            />
            <rect
              x={padLeft + innerW + 2}
              y={yPrice(lastBar.close) - 9}
              width={padRight - 4}
              height={18}
              rx={3}
              fill="#0EA5E9"
            />
            <text
              x={padLeft + innerW + 7}
              y={yPrice(lastBar.close) + 3.5}
              fill="#0B0F17"
              fontSize={10.5}
              fontWeight={700}
              fontFamily="JetBrains Mono, monospace"
            >
              {formatPrice(lastBar.close, spec.priceDecimals)}
            </text>
          </g>
        )}

        {/* Time X-axis labels */}
        {visible.map((c, i) => {
          const step = Math.max(6, Math.floor(visible.length / 7));
          if (i % step !== 0 && i !== visible.length - 1) return null;
          return (
            <text
              key={`x-${i}`}
              x={xCenter(i)}
              y={height - 7}
              fill="#64748B"
              fontSize={10}
              textAnchor="middle"
              fontFamily="JetBrains Mono, monospace"
            >
              {c.label}
            </text>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && visible[hoverIdx] && (
          <line
            x1={xCenter(hoverIdx)}
            x2={xCenter(hoverIdx)}
            y1={padTop}
            y2={volTop + volH}
            stroke="rgba(226,232,240,0.28)"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}
      </svg>

      {/* Fill marker tooltip badge on hover */}
      {hoverIdx !== null && activeFills.length > 0 && (
        <div className="absolute top-8 left-3 bg-[#0F172A]/95 border border-slate-700 rounded-lg px-3 py-2 text-[11px] font-mono tabular-nums space-y-1 pointer-events-none">
          {activeFills.slice(0, 3).map((m) => (
            <div key={m.id} className="flex items-center gap-2">
              <span className={m.kind === 'entry' ? (m.side === 'long' ? 'text-sky-400' : 'text-orange-400') : (m.pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {m.kind === 'entry' ? `${m.side === 'long' ? 'Long' : 'Short'} Entry` : m.reason || 'Exit'}
              </span>
              <span className="text-slate-300">@ {formatPrice(m.price, spec.priceDecimals)}</span>
              {m.pnl !== undefined && (
                <span className={m.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {formatCurrency(m.pnl, true)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Quiet Legend */}
      <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 px-1">
        <span>▲ Long entry</span>
        <span>▼ Short entry</span>
        <span>◆ Exit fill (green win / red loss)</span>
      </div>
    </div>
  );
}
