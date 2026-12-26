import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AiBrainConfig,
  Candle,
  ConfluenceAiVerdict,
  ConfluenceScorecard,
  DetectedPattern,
  GannAnalysis,
  InstrumentSpec,
  OrderBookDepthSnapshot,
  QuantRegimeMetrics,
  Timeframe,
  TradeRecord,
} from '../types/trading';
import { computeCorrelationMatrix, computePairsAndPortfolioRisk, computeQuantRegime } from '../lib/quantMath';
import { formatCurrency, formatPrice } from '../lib/formatters';

interface QuantLabViewProps {
  spec: InstrumentSpec;
  timeframe: Timeframe;
  candles: Candle[];
  trades: TradeRecord[];
  equity: number;
  maxTrailingDrawdownPct: number;
  orderBook: OrderBookDepthSnapshot | null;
  orderBookLoading: boolean;
  onRefreshOrderBook: () => void;
  candlesBySymbol: Record<string, Candle[]>;
  gann: GannAnalysis | null;
  patterns: DetectedPattern[];
  scorecard: ConfluenceScorecard;
  aiConfig: AiBrainConfig;
  aiVerdict: ConfluenceAiVerdict | null;
  onAiVerdict: (verdict: ConfluenceAiVerdict) => void;
}

export function QuantLabView({
  spec,
  timeframe,
  candles,
  trades,
  equity,
  maxTrailingDrawdownPct,
  orderBook,
  orderBookLoading,
  onRefreshOrderBook,
  candlesBySymbol,
  gann,
  patterns,
  scorecard,
  aiConfig,
  aiVerdict,
  onAiVerdict,
}: QuantLabViewProps) {
  const [benchmarkSym, setBenchmarkSym] = useState<'SPY' | 'BTC-USD'>(
    spec.assetClass === 'crypto' ? 'BTC-USD' : 'SPY'
  );
  const [verdictLoading, setVerdictLoading] = useState(false);
  const [verdictError, setVerdictError] = useState<string | null>(null);

  const quant: QuantRegimeMetrics = useMemo(
    () => computeQuantRegime(candles, trades, timeframe, maxTrailingDrawdownPct),
    [candles, trades, timeframe, maxTrailingDrawdownPct]
  );

  const corr = useMemo(() => {
    const series: Record<string, number[]> = {};
    for (const [sym, bars] of Object.entries(candlesBySymbol)) {
      if (bars.length >= 20) series[sym] = bars.map((b) => b.close);
    }
    if (!series[spec.symbol] && candles.length >= 20) {
      series[spec.symbol] = candles.map((c) => c.close);
    }
    const entries = Object.entries(series).slice(0, 7);
    return computeCorrelationMatrix(Object.fromEntries(entries));
  }, [candlesBySymbol, candles, spec.symbol]);

  const pairsRisk = useMemo(() => {
    const activeCloses = candles.map((c) => c.close);
    const benchBars = candlesBySymbol[benchmarkSym] ?? candles;
    const benchmarkCloses = benchBars.map((c) => c.close);
    return computePairsAndPortfolioRisk({ activeCloses, benchmarkCloses, equity });
  }, [candles, candlesBySymbol, benchmarkSym, equity]);

  const askAiConfluence = async () => {
    setVerdictLoading(true);
    setVerdictError(null);
    try {
      const last = candles[candles.length - 1];
      const line1x1 = gann?.fanLines.find((f) => f.label === '1x1');
      const res = await fetch('/api/ai/confluence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: spec.symbol,
          timeframe,
          price: last?.close ?? spec.basePrice,
          scorecard: {
            totalScore: scorecard.totalScore,
            bias: scorecard.bias,
            pillars: scorecard.pillars,
            traps: scorecard.traps,
          },
          quant: {
            hurst: quant.hurst,
            hurstRegime: quant.hurstRegime,
            zScore: quant.zScore,
            ouHalfLifeBars: quant.ouHalfLifeBars,
            kalmanVelocity: quant.kalmanVelocity,
            shannonEntropy: quant.shannonEntropy,
            efficiencyRatio: quant.efficiencyRatio,
            varianceRatio: quant.varianceRatio,
            fractalDimension: quant.fractalDimension,
            fftDominantPeriod: quant.fftDominantPeriod,
          },
          orderBook: orderBook
            ? {
                source: orderBook.source,
                spreadBps: orderBook.spreadBps,
                imbalanceRatio: orderBook.imbalanceRatio,
                microprice: orderBook.microprice,
              }
            : null,
          gannSummary: gann
            ? {
                anchorKind: gann.anchorKind,
                anchorPrice: gann.anchorPrice,
                fan1x1Price: line1x1?.endPrice ?? null,
                unitSlopePerBar: gann.unitSlopePerBar,
              }
            : null,
          patterns: patterns.slice(0, 6).map((p) => ({
            name: p.name,
            category: p.category,
            bias: p.bias,
            confidence: p.confidence,
            triggerPrice: p.triggerPrice,
          })),
          aiConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVerdictError(data?.error || 'AI confluence panel failed to respond.');
        return;
      }
      onAiVerdict(data as ConfluenceAiVerdict);
    } catch (err) {
      setVerdictError(err instanceof Error ? err.message : 'Network error calling AI panel.');
    } finally {
      setVerdictLoading(false);
    }
  };

  const scoreTone =
    scorecard.totalScore >= 14
      ? 'text-emerald-400'
      : scorecard.totalScore <= -14
      ? 'text-red-400'
      : 'text-slate-300';

  const maxDepth = Math.max(
    1,
    ...(orderBook?.bids.map((b) => b.total) ?? [1]),
    ...(orderBook?.asks.map((a) => a.total) ?? [1])
  );

  const corrColor = (v: number) => {
    if (v >= 0.7) return 'bg-emerald-500/35 text-emerald-200';
    if (v >= 0.3) return 'bg-emerald-500/18 text-emerald-300';
    if (v <= -0.7) return 'bg-red-500/35 text-red-200';
    if (v <= -0.3) return 'bg-red-500/18 text-red-300';
    return 'bg-slate-800/60 text-slate-400';
  };

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-slate-800/80 rounded-xl px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Quant Lab & Orderflow · <span className="font-mono text-sky-300">{spec.symbol}</span> ({timeframe})
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Regime math, Kelly risk sizing, watchlist correlation, L2 order book depth, and multi-AI confluence voting.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right font-mono tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Confluence</div>
            <div className={`text-sm font-semibold ${scoreTone}`}>
              {scorecard.totalScore > 0 ? '+' : ''}
              {scorecard.totalScore} · {scorecard.bias}
            </div>
          </div>
          <button
            type="button"
            onClick={askAiConfluence}
            disabled={verdictLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-medium transition disabled:opacity-50"
          >
            {verdictLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
            Ask AI Panel
          </button>
        </div>
      </div>

      {/* Unified Confluence Scorecard + AI Verdict */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Unified Confluence Pillars
            </h3>
            <span className={`text-xs font-mono tabular-nums font-semibold ${scoreTone}`}>
              Weighted Total {scorecard.totalScore > 0 ? '+' : ''}{scorecard.totalScore}/100
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {scorecard.pillars.map((p) => {
              const barPct = Math.min(100, Math.abs(p.score));
              const bull = p.score >= 0;
              return (
                <div key={p.pillar} className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium">{p.pillar}</span>
                    <span className={`font-mono tabular-nums font-semibold ${bull ? 'text-emerald-400' : 'text-red-400'}`}>
                      {p.score > 0 ? '+' : ''}{p.score} ({Math.round(p.weight * 100)}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${bull ? 'bg-emerald-500' : 'bg-red-500'}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{p.summary}</div>
                </div>
              );
            })}
          </div>

          {scorecard.traps.length > 0 && (
            <div className="bg-amber-500/8 border border-amber-500/25 rounded-lg p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                Conflict & Regime Trap Warnings
              </div>
              {scorecard.traps.map((t, i) => (
                <div key={i} className="text-[11px] text-amber-200/85">• {t}</div>
              ))}
            </div>
          )}
        </div>

        {/* Multi-AI Confluence Verdict Card */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Multi-AI Confluence Verdict
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                {aiConfig.mode === 'consensus' ? 'Consensus' : 'Single'}
              </span>
            </div>

            {verdictError && (
              <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">
                {verdictError}
              </div>
            )}

            {aiVerdict ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                      aiVerdict.stance === 'Execute Long'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : aiVerdict.stance === 'Execute Short'
                        ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                        : 'bg-slate-700/40 text-slate-300 border border-slate-600/40'
                    }`}
                  >
                    {aiVerdict.stance === 'Execute Long' ? (
                      <TrendingUp className="w-3.5 h-3.5" />
                    ) : aiVerdict.stance === 'Execute Short' ? (
                      <TrendingDown className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {aiVerdict.stance}
                  </span>
                  {aiVerdict.providerSummary && (
                    <span className="text-[10px] font-mono text-slate-400">{aiVerdict.providerSummary}</span>
                  )}
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{aiVerdict.summary}</p>
                <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-md px-2.5 py-1.5">
                  Trap: {aiVerdict.trapWarning}
                </div>
                {aiVerdict.dissentSummary && (
                  <div className="text-[11px] text-slate-400">{aiVerdict.dissentSummary}</div>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-500 py-6 text-center">
                Click <span className="text-sky-400">Ask AI Panel</span> to synthesize Indicators, L2 depth, Quant math, Gann geometry, and detected patterns into a consensus verdict.
              </div>
            )}
          </div>
          {aiVerdict?.votes && aiVerdict.votes.length > 0 && (
            <div className="border-t border-slate-800/80 pt-2 flex flex-wrap gap-1.5">
              {aiVerdict.votes.map((v) => (
                <span
                  key={v.providerId}
                  className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                    v.status === 'ok'
                      ? 'border-slate-700 bg-slate-800/60 text-slate-300'
                      : 'border-red-500/25 bg-red-500/10 text-red-300'
                  }`}
                >
                  {v.providerName}: {v.stance || v.status}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quant & Applied Math Regime Grid */}
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Statistical Regime & Spectral Metrics
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono tabular-nums">
          {[
            { label: 'Hurst (R/S)', value: quant.hurst.toFixed(3), sub: quant.hurstRegime, tone: quant.hurst > 0.55 ? 'text-emerald-400' : quant.hurst < 0.45 ? 'text-sky-400' : 'text-amber-300' },
            { label: 'Rolling Z (20)', value: `${quant.zScore >= 0 ? '+' : ''}${quant.zScore.toFixed(2)}σ`, sub: Math.abs(quant.zScore) > 1.8 ? 'Stretched' : 'Normal', tone: Math.abs(quant.zScore) > 1.8 ? 'text-amber-300' : 'text-slate-100' },
            { label: 'OU Half-Life', value: quant.ouHalfLifeBars ? `${quant.ouHalfLifeBars} bars` : 'N/A', sub: quant.ouHalfLifeBars ? 'Mean-rev speed' : 'Non-stationary', tone: 'text-slate-100' },
            { label: 'Kalman Price', value: formatPrice(quant.kalmanPrice, spec.priceDecimals), sub: `Vel ${quant.kalmanVelocity >= 0 ? '+' : ''}${quant.kalmanVelocity.toFixed(spec.priceDecimals >= 4 ? 5 : 2)}`, tone: quant.kalmanVelocity >= 0 ? 'text-emerald-400' : 'text-red-400' },
            { label: 'Shannon Entropy', value: quant.shannonEntropy.toFixed(3), sub: quant.shannonEntropy > 0.85 ? 'Noisy' : 'Structured', tone: quant.shannonEntropy > 0.85 ? 'text-amber-300' : 'text-emerald-400' },
            { label: 'Efficiency Ratio', value: quant.efficiencyRatio.toFixed(3), sub: quant.efficiencyRatio > 0.4 ? 'Clean trend' : 'Choppy', tone: 'text-slate-100' },
            { label: 'Variance Ratio', value: quant.varianceRatio.toFixed(3), sub: quant.varianceRatio > 1.05 ? 'Momentum' : quant.varianceRatio < 0.92 ? 'Mean-rev' : 'Neutral', tone: 'text-slate-100' },
            { label: 'Fractal Dim (FDI)', value: quant.fractalDimension.toFixed(3), sub: quant.fractalDimension < 1.45 ? 'Trending' : quant.fractalDimension > 1.6 ? 'High chop' : 'Mixed', tone: quant.fractalDimension > 1.6 ? 'text-amber-300' : 'text-sky-300' },
            { label: 'FFT Cycle Period', value: `${quant.fftDominantPeriod} bars`, sub: `Conf ${Math.round(quant.fftConfidence * 100)}%`, tone: 'text-violet-300' },
            { label: 'Vol Cone (20/60/120)', value: `${quant.volConePct20}%`, sub: `${quant.volConePct60}% / ${quant.volConePct120}% ann`, tone: 'text-slate-100' },
            { label: 'Realized Vol', value: `${quant.realizedVolAnnualPct}%`, sub: '30-bar annualized', tone: 'text-slate-100' },
            { label: 'Risk of Ruin', value: `${quant.riskOfRuinPct}%`, sub: trades.length >= 4 ? `From ${trades.length} trades` : 'Need 4+ trades', tone: quant.riskOfRuinPct > 25 ? 'text-red-400' : 'text-emerald-400' },
          ].map((m) => (
            <div key={m.label} className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
              <div className="text-[10px] font-sans text-slate-500 uppercase tracking-wider">{m.label}</div>
              <div className={`text-sm font-semibold mt-0.5 ${m.tone}`}>{m.value}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{m.sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom 3-column grid: L2 Order Book | Kelly & Portfolio Risk | Watchlist Correlation Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Live L2 Order Book */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Order Book Depth
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {orderBook && (
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                    orderBook.source === 'live-coinbase-l2'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  {orderBook.depthTier}
                </span>
              )}
              <button
                type="button"
                onClick={onRefreshOrderBook}
                className="p-1 rounded border border-slate-700 hover:border-slate-500 text-slate-400 hover:text-white"
                title="Refresh order book"
              >
                <RefreshCw className={`w-3 h-3 ${orderBookLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {orderBook ? (
            <div className="space-y-2 font-mono tabular-nums text-[11px]">
              <div className="grid grid-cols-3 gap-2 text-[10px] bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2">
                <div>
                  <div className="text-slate-500 font-sans">Microprice</div>
                  <div className="text-sky-300 font-semibold">{formatPrice(orderBook.microprice, spec.priceDecimals)}</div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Imbalance</div>
                  <div className={orderBook.imbalanceRatio >= 1 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                    {orderBook.imbalanceRatio.toFixed(2)}x
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 font-sans">Spread</div>
                  <div className="text-slate-200 font-semibold">{orderBook.spreadBps.toFixed(2)} bps</div>
                </div>
              </div>

              <div className="space-y-0.5">
                {orderBook.asks.slice(-6).map((a, i) => (
                  <div key={`ask-${i}`} className="relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden">
                    <div
                      className="absolute right-0 top-0 bottom-0 bg-red-500/18"
                      style={{ width: `${Math.min(100, (a.total / maxDepth) * 100)}%` }}
                    />
                    <span className="relative text-red-400">
                      {formatPrice(a.price, spec.priceDecimals)}
                      {orderBook.askWallPrice === a.price && ' · WALL'}
                    </span>
                    <span className="relative text-slate-300">{a.size.toFixed(2)}</span>
                    <span className="relative text-slate-500">{a.total.toFixed(1)}</span>
                  </div>
                ))}
                <div className="text-center py-0.5 text-[10px] text-slate-400 border-y border-slate-800/80">
                  Mid {formatPrice(orderBook.midPrice, spec.priceDecimals)}
                </div>
                {orderBook.bids.slice(0, 6).map((b, i) => (
                  <div key={`bid-${i}`} className="relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden">
                    <div
                      className="absolute right-0 top-0 bottom-0 bg-emerald-500/18"
                      style={{ width: `${Math.min(100, (b.total / maxDepth) * 100)}%` }}
                    />
                    <span className="relative text-emerald-400">
                      {formatPrice(b.price, spec.priceDecimals)}
                      {orderBook.bidWallPrice === b.price && ' · WALL'}
                    </span>
                    <span className="relative text-slate-300">{b.size.toFixed(2)}</span>
                    <span className="relative text-slate-500">{b.total.toFixed(1)}</span>
                  </div>
                ))}
              </div>
              <div className="text-[10px] font-sans text-slate-500">{orderBook.note}</div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">Loading L2 depth snapshot…</div>
          )}
        </div>

        {/* Kelly Criterion & Pairs / Portfolio VaR */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Kelly Position Sizing
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Full Kelly</div>
                <div className="text-slate-100 font-semibold mt-0.5">{quant.kellyFullPct.toFixed(2)}%</div>
              </div>
              <div className="bg-[#0B0F17] border border-sky-500/30 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-sky-400">Half Kelly</div>
                <div className="text-sky-300 font-semibold mt-0.5">{quant.kellyHalfPct.toFixed(2)}%</div>
              </div>
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Quarter Kelly</div>
                <div className="text-emerald-400 font-semibold mt-0.5">{quant.kellyQuarterPct.toFixed(2)}%</div>
              </div>
            </div>
            {trades.length < 4 && (
              <div className="text-[11px] text-slate-500">
                Record at least 4 closed trades (live or paper) to compute empirical Kelly & Risk of Ruin.
              </div>
            )}
          </div>

          <div className="border-t border-slate-800/80 pt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Pairs Spread & Tail Risk
              </h3>
              <div className="flex gap-1">
                {(['SPY', 'BTC-USD'] as const).map((bm) => (
                  <button
                    key={bm}
                    type="button"
                    onClick={() => setBenchmarkSym(bm)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      benchmarkSym === bm
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                        : 'border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    vs {bm}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-xs">
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Beta ({benchmarkSym})</div>
                <div className="text-slate-100 font-semibold mt-0.5">{pairsRisk.beta.toFixed(2)}</div>
              </div>
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Spread Z-Score</div>
                <div className="text-slate-100 font-semibold mt-0.5">
                  {pairsRisk.spreadZScore >= 0 ? '+' : ''}{pairsRisk.spreadZScore.toFixed(2)}σ
                </div>
                <div className="text-[10px] font-sans text-slate-500">
                  {pairsRisk.cointegrated ? 'Cointegrated (OU)' : 'Not cointegrated'}
                </div>
              </div>
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Bar VaR (95%)</div>
                <div className="text-amber-300 font-semibold mt-0.5">{formatCurrency(pairsRisk.var95Dollars)}</div>
              </div>
              <div className="bg-[#0B0F17] border border-slate-800/80 rounded-lg p-2.5">
                <div className="text-[10px] font-sans text-slate-500">Bar CVaR (95%)</div>
                <div className="text-red-400 font-semibold mt-0.5">{formatCurrency(pairsRisk.cvar95Dollars)}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Watchlist Correlation Matrix */}
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Watchlist Return Correlation Matrix
          </h3>
          {corr.symbols.length >= 2 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[10px] font-mono tabular-nums border-separate border-spacing-1">
                <thead>
                  <tr>
                    <th className="text-left text-slate-500 font-normal pr-1">Sym</th>
                    {corr.symbols.map((s) => (
                      <th key={s} className="text-slate-400 font-medium px-1">
                        {s.replace('-USD', '')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {corr.symbols.map((rowSym, i) => (
                    <tr key={rowSym}>
                      <td className="text-slate-300 pr-1 whitespace-nowrap">{rowSym.replace('-USD', '')}</td>
                      {corr.matrix[i].map((val, j) => (
                        <td
                          key={`${i}-${j}`}
                          className={`text-center rounded py-1 px-1 ${corrColor(val)}`}
                        >
                          {val.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">
              Load at least 2 symbols on Live Desk / Scanner to populate live return correlations.
            </div>
          )}
          <div className="text-[10px] text-slate-500">
            Pearson correlation across log returns of synced intraday bars (+1.00 moves together, -1.00 inverse).
          </div>
        </div>
      </div>
    </div>
  );
}
