import type {
  Candle,
  ConfluencePillarScore,
  ConfluenceScorecard,
  CustomIndicatorDef,
  DetectedPattern,
  GannAnalysis,
  OrderBookDepthSnapshot,
  QuantRegimeMetrics,
} from '../types/trading';
import { computeAdxDmi, computeCvdAndDelta, computeMacd, computeSupertrend } from './advancedIndicators';
import { evaluateFormulaSeries } from './formulaEngine';

function clampScore(v: number): number {
  return Math.max(-100, Math.min(100, Math.round(v)));
}

export function computeConfluenceScorecard(opts: {
  symbol: string;
  candles: Candle[];
  orderBook?: OrderBookDepthSnapshot | null;
  quant: QuantRegimeMetrics;
  gann: GannAnalysis | null;
  patterns: DetectedPattern[];
  customIndicators?: CustomIndicatorDef[];
}): ConfluenceScorecard {
  const { symbol, candles, orderBook, quant, gann, patterns, customIndicators = [] } = opts;
  const last = candles[candles.length - 1];
  const traps: string[] = [];

  // 1) Indicators & Orderflow Pillar (30% weight)
  let indScore = 0;
  const indNotes: string[] = [];
  if (last) {
    const emaBull = last.emaFast >= last.emaSlow;
    indScore += emaBull ? 22 : -22;
    indNotes.push(emaBull ? 'EMA aligned bull' : 'EMA aligned bear');

    const st = computeSupertrend(candles);
    const stDir = st.direction[st.direction.length - 1] ?? 1;
    indScore += stDir * 20;
    indNotes.push(stDir === 1 ? 'Supertrend up' : 'Supertrend down');

    const macd = computeMacd(candles);
    const hist = macd.hist[macd.hist.length - 1] ?? 0;
    indScore += hist >= 0 ? 14 : -14;

    const adx = computeAdxDmi(candles);
    const adxVal = adx.adx[adx.adx.length - 1] ?? 15;
    if (adxVal < 18) {
      traps.push(`Weak trend strength (ADX ${adxVal.toFixed(0)}) — breakout whipsaw risk.`);
    }

    const cvd = computeCvdAndDelta(candles);
    const recentDelta = cvd.delta.slice(-5).reduce((s, v) => s + v, 0);
    indScore += recentDelta >= 0 ? 12 : -12;

    if (last.rsi > 74) {
      indScore -= 10;
      traps.push(`RSI overbought (${last.rsi.toFixed(0)}) — chasing upside risks pullback.`);
    } else if (last.rsi < 26) {
      indScore += 10;
      traps.push(`RSI oversold (${last.rsi.toFixed(0)}) — chasing shorts risks bounce.`);
    }
  }
  if (orderBook) {
    if (orderBook.imbalanceRatio > 1.25) {
      indScore += 18;
      indNotes.push(`Bid skew ${orderBook.imbalanceRatio.toFixed(2)}x`);
    } else if (orderBook.imbalanceRatio < 0.8) {
      indScore -= 18;
      indNotes.push(`Ask skew ${orderBook.imbalanceRatio.toFixed(2)}x`);
    }
    if (orderBook.spreadBps > 12) {
      traps.push(`Wide spread (${orderBook.spreadBps.toFixed(1)} bps) may erode scalp expectancy.`);
    }
  }
  // Light nudge from enabled custom indicators that have an entryRule
  const activeCustom = customIndicators.filter((ci) => ci.enabled && ci.entryRule);
  for (const ci of activeCustom.slice(0, 3)) {
    const valRes = evaluateFormulaSeries(ci.expression, candles);
    if (valRes.ok && ci.entryRule) {
      const ruleRes = evaluateFormulaSeries(ci.entryRule, candles, valRes.values);
      if (ruleRes.ok && ruleRes.values[ruleRes.values.length - 1] > 0) {
        indScore += 8;
        indNotes.push(`${ci.shortCode} triggered`);
      }
    }
  }
  const indPillarScore = clampScore(indScore);

  // 2) Quant & Math Pillar (25% weight)
  let qScore = 0;
  const qNotes: string[] = [];
  if (quant.kalmanVelocity > 0) {
    qScore += 24;
    qNotes.push('Kalman slope +');
  } else if (quant.kalmanVelocity < 0) {
    qScore -= 24;
    qNotes.push('Kalman slope -');
  }
  if (quant.hurst > 0.55) {
    qScore += quant.kalmanVelocity >= 0 ? 22 : -22;
    qNotes.push(`Hurst ${quant.hurst.toFixed(2)} trending`);
  } else if (quant.hurst < 0.45) {
    // Mean-reverting regime fades stretched z-scores
    if (quant.zScore > 1.5) qScore -= 26;
    else if (quant.zScore < -1.5) qScore += 26;
    qNotes.push(`Hurst ${quant.hurst.toFixed(2)} MR`);
  } else {
    traps.push(`Hurst ${quant.hurst.toFixed(2)} near random walk — reduce size.`);
  }
  if (quant.shannonEntropy > 0.88) {
    qScore *= 0.65;
    traps.push(`High Shannon entropy (${quant.shannonEntropy.toFixed(2)}) — noisy distribution.`);
  }
  if (quant.varianceRatio > 1.08) {
    qScore += quant.kalmanVelocity >= 0 ? 12 : -12;
  } else if (quant.varianceRatio < 0.9) {
    qNotes.push('Mean-rev VR');
  }
  if (quant.fractalDimension > 1.62) {
    traps.push(`High fractal chop (FDI ${quant.fractalDimension.toFixed(2)}) — favor patience.`);
  }
  const quantPillarScore = clampScore(qScore);

  // 3) Gann Geometry Pillar (20% weight)
  let gScore = 0;
  let gSummary = 'No anchor';
  if (gann && last) {
    const line1x1 = gann.fanLines.find((f) => f.label === '1x1');
    if (line1x1) {
      const above1x1 = last.close >= line1x1.endPrice;
      gScore += above1x1 ? 34 : -34;
      gSummary = above1x1 ? 'Price above 1x1 angle' : 'Price below 1x1 angle';
    }
    const nearestSupport = [...gann.sq9Levels]
      .filter((l) => l.price <= last.close)
      .sort((a, b) => b.price - a.price)[0];
    const nearestRes = [...gann.sq9Levels]
      .filter((l) => l.price >= last.close)
      .sort((a, b) => a.price - b.price)[0];
    if (nearestSupport && nearestRes) {
      const posInBand = (last.close - nearestSupport.price) / Math.max(1e-9, nearestRes.price - nearestSupport.price);
      if (posInBand < 0.25) {
        gScore += 20;
        gSummary += ' · Near Sq9 support';
      } else if (posInBand > 0.75) {
        gScore -= 20;
        gSummary += ' · Near Sq9 resistance';
      }
    }
    if (gann.swingPoints.length >= 2) {
      const lastSwing = gann.swingPoints[gann.swingPoints.length - 1];
      gScore += lastSwing.kind === 'low' ? 12 : -12;
    }
  }
  const gannPillarScore = clampScore(gScore);

  // 4) Patterns & SMC Pillar (25% weight)
  let pScore = 0;
  let bullPatterns = 0;
  let bearPatterns = 0;
  for (const p of patterns) {
    const w = (p.confidence / 100) * (p.category === 'chart' || p.category === 'harmonic' ? 24 : p.category === 'smc' ? 16 : 12);
    if (p.bias === 'bullish') {
      pScore += w;
      bullPatterns++;
    } else if (p.bias === 'bearish') {
      pScore -= w;
      bearPatterns++;
    }
  }
  const patPillarScore = clampScore(pScore);
  const patSummary =
    patterns.length === 0
      ? 'No active patterns'
      : `${bullPatterns} bull / ${bearPatterns} bear signals`;

  // Cross-pillar conflict trap detection
  if (indPillarScore > 25 && patPillarScore < -25) {
    traps.push('Conflict trap: Indicators bullish while Patterns/SMC lean bearish.');
  } else if (indPillarScore < -25 && patPillarScore > 25) {
    traps.push('Conflict trap: Indicators bearish while Patterns/SMC lean bullish.');
  }
  if (quantPillarScore > 25 && gannPillarScore < -25) {
    traps.push('Conflict trap: Quant trend disagrees with Gann 1x1 geometry.');
  }

  const pillars: ConfluencePillarScore[] = [
    {
      pillar: 'Indicators & Orderflow',
      score: indPillarScore,
      weight: 0.3,
      summary: indNotes.slice(0, 3).join(' · ') || 'Neutral readings',
    },
    {
      pillar: 'Quant & Math',
      score: quantPillarScore,
      weight: 0.25,
      summary: qNotes.slice(0, 2).join(' · ') || `Hurst ${quant.hurst.toFixed(2)}`,
    },
    {
      pillar: 'Gann Geometry',
      score: gannPillarScore,
      weight: 0.2,
      summary: gSummary,
    },
    {
      pillar: 'Patterns & SMC',
      score: patPillarScore,
      weight: 0.25,
      summary: patSummary,
    },
  ];

  const totalScore = clampScore(pillars.reduce((sum, p) => sum + p.score * p.weight, 0));
  const bias: ConfluenceScorecard['bias'] =
    totalScore >= 40
      ? 'Strong Bull'
      : totalScore >= 14
      ? 'Bull Lean'
      : totalScore <= -40
      ? 'Strong Bear'
      : totalScore <= -14
      ? 'Bear Lean'
      : 'Neutral';

  return {
    symbol,
    totalScore,
    bias,
    pillars,
    traps: traps.slice(0, 4),
    updatedAtIso: new Date().toISOString(),
  };
}
