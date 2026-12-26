import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { requireDb, handleFirestoreError, OperationType } from '../firebase';
import { BLUEPRINT_LIMITS } from './constants';
import type {
  AiBrainConfig,
  AiProviderId,
  BacktestResult,
  BrokerProfile,
  ChartDrawing,
  ChartOverlays,
  CustomIndicatorDef,
  DeskAlertRule,
  DeskPrefs,
  InstrumentSpec,
  ReflectionReport,
  RiskConfig,
  StrategyVersion,
  TradeRecord,
} from '../types/trading';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100);
  return cleaned.length > 0 ? cleaned : `id-${Date.now()}`;
}

function clampStr(value: string, maxLen: number, fallback = '—'): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return fallback.slice(0, maxLen);
  return trimmed.slice(0, maxLen);
}

export interface LoadedWorkspace {
  riskConfig: RiskConfig | null;
  aiConfig: AiBrainConfig | null;
  deskPrefs: DeskPrefs | null;
  brokerOverrides: Record<string, Partial<BrokerProfile>>;
  strategyVersions: StrategyVersion[];
  trades: TradeRecord[];
  reflections: ReflectionReport[];
  savedBacktests: Array<Omit<BacktestResult, 'equityCurve' | 'trades' | 'avgWin' | 'avgLoss' | 'expectancy' | 'losses' | 'wins' | 'sortinoRatio' | 'maxConsecutiveLosses' | 'totalFees' | 'propViolationReason'>>;
}

export async function loadUserWorkspace(uid: string): Promise<LoadedWorkspace> {
  const basePath = `users/${uid}`;
  const result: LoadedWorkspace = {
    riskConfig: null,
    aiConfig: null,
    deskPrefs: null,
    brokerOverrides: {},
    strategyVersions: [],
    trades: [],
    reflections: [],
    savedBacktests: [],
  };

  try {
    const riskSnap = await getDoc(doc(requireDb(), basePath, 'riskConfig', 'current'));
    if (riskSnap.exists()) {
      const d = riskSnap.data();
      result.riskConfig = {
        maxDailyLossPct: Number(d.maxDailyLossPct),
        maxTrailingDrawdownPct: Number(d.maxTrailingDrawdownPct),
        riskPerTradePct: Number(d.riskPerTradePct),
        maxOpenPositions: Number(d.maxOpenPositions),
        maxSpreadBps: Number(d.maxSpreadBps),
        maxConsecutiveLosses: Number(d.maxConsecutiveLosses),
        newsBlackoutGuard: Boolean(d.newsBlackoutGuard),
        propConsistencyGuard: Boolean(d.propConsistencyGuard),
        autoImproveEnabled: Boolean(d.autoImproveEnabled),
        autoImproveIntervalTrades: Number(d.autoImproveIntervalTrades),
        killSwitchActive: Boolean(d.killSwitchActive),
        autoBreakevenAt1R: typeof d.autoBreakevenAt1R === 'boolean' ? d.autoBreakevenAt1R : true,
        atrTrailingEnabled: typeof d.atrTrailingEnabled === 'boolean' ? d.atrTrailingEnabled : true,
        partialTakeProfitAt15R: typeof d.partialTakeProfitAt15R === 'boolean' ? d.partialTakeProfitAt15R : true,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${basePath}/riskConfig/current`);
  }

  try {
    const aiSnap = await getDoc(doc(db, basePath, 'aiConfig', 'current'));
    if (aiSnap.exists()) {
      const d = aiSnap.data();
      result.aiConfig = {
        mode: d.mode === 'consensus' ? 'consensus' : 'single',
        primaryProviderId: (d.primaryProviderId || 'gemini') as AiProviderId,
        enabledPanelIds: Array.isArray(d.enabledPanelIds) && d.enabledPanelIds.length > 0
          ? (d.enabledPanelIds as AiProviderId[])
          : ['gemini'],
        modelOverrides:
          d.modelOverrides && typeof d.modelOverrides === 'object'
            ? (d.modelOverrides as Partial<Record<AiProviderId, string>>)
            : {},
        quorumRule:
          d.quorumRule === 'unanimous' || d.quorumRule === 'min_two'
            ? d.quorumRule
            : 'majority',
        timeoutMs: Math.min(45000, Math.max(5000, Number(d.timeoutMs || 18000))),
        tieBreaker: d.tieBreaker === 'primary' ? 'primary' : 'stand_aside',
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${basePath}/aiConfig/current`);
  }

  try {
    const prefSnap = await getDoc(doc(db, basePath, 'deskPrefs', 'current'));
    if (prefSnap.exists()) {
      const d = prefSnap.data();
      const rawOverlays = (d.chartOverlays && typeof d.chartOverlays === 'object') ? d.chartOverlays : {};
      const chartOverlays: ChartOverlays = {
        vwap: typeof rawOverlays.vwap === 'boolean' ? rawOverlays.vwap : true,
        volume: typeof rawOverlays.volume === 'boolean' ? rawOverlays.volume : true,
        sessionHL: typeof rawOverlays.sessionHL === 'boolean' ? rawOverlays.sessionHL : true,
        bollinger: typeof rawOverlays.bollinger === 'boolean' ? rawOverlays.bollinger : false,
        supportResistance: typeof rawOverlays.supportResistance === 'boolean' ? rawOverlays.supportResistance : true,
        ...(typeof rawOverlays.anchoredVwap === 'boolean' ? { anchoredVwap: rawOverlays.anchoredVwap } : {}),
        ...(typeof rawOverlays.keltner === 'boolean' ? { keltner: rawOverlays.keltner } : {}),
        ...(typeof rawOverlays.linReg === 'boolean' ? { linReg: rawOverlays.linReg } : {}),
        ...(typeof rawOverlays.hma === 'boolean' ? { hma: rawOverlays.hma } : {}),
        ...(typeof rawOverlays.donchian === 'boolean' ? { donchian: rawOverlays.donchian } : {}),
        ...(typeof rawOverlays.pivots === 'boolean' ? { pivots: rawOverlays.pivots } : {}),
        ...(typeof rawOverlays.supertrend === 'boolean' ? { supertrend: rawOverlays.supertrend } : {}),
        ...(typeof rawOverlays.ichimoku === 'boolean' ? { ichimoku: rawOverlays.ichimoku } : {}),
        ...(typeof rawOverlays.macd === 'boolean' ? { macd: rawOverlays.macd } : {}),
        ...(typeof rawOverlays.cvd === 'boolean' ? { cvd: rawOverlays.cvd } : {}),
        ...(typeof rawOverlays.adx === 'boolean' ? { adx: rawOverlays.adx } : {}),
        ...(typeof rawOverlays.gannFan === 'boolean' ? { gannFan: rawOverlays.gannFan } : {}),
        ...(typeof rawOverlays.gannSq9 === 'boolean' ? { gannSq9: rawOverlays.gannSq9 } : {}),
        ...(typeof rawOverlays.gannBox === 'boolean' ? { gannBox: rawOverlays.gannBox } : {}),
        ...(typeof rawOverlays.gannSwing === 'boolean' ? { gannSwing: rawOverlays.gannSwing } : {}),
        ...(typeof rawOverlays.patterns === 'boolean' ? { patterns: rawOverlays.patterns } : {}),
        ...(typeof rawOverlays.smc === 'boolean' ? { smc: rawOverlays.smc } : {}),
      };
      result.deskPrefs = {
        customSymbols: Array.isArray(d.customSymbols) ? (d.customSymbols as InstrumentSpec[]).slice(0, 25) : [],
        chartOverlays,
        alerts: Array.isArray(d.alerts) ? (d.alerts as DeskAlertRule[]).slice(0, 40) : [],
        customIndicators: Array.isArray(d.customIndicators)
          ? (d.customIndicators as CustomIndicatorDef[]).slice(0, 25)
          : [],
        drawingsBySymbol:
          d.drawingsBySymbol && typeof d.drawingsBySymbol === 'object' && !Array.isArray(d.drawingsBySymbol)
            ? (d.drawingsBySymbol as Record<string, ChartDrawing[]>)
            : {},
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${basePath}/deskPrefs/current`);
  }

  try {
    const q = query(
      collection(requireDb(), basePath, 'brokers'),
      where('ownerId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.brokerOverrides[docSnap.id] = {
        mode: d.mode,
        connected: d.connected,
        routingEnabled: d.routingEnabled,
        equity: d.equity,
        accountLabel: d.accountLabel,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${basePath}/brokers`);
  }

  try {
    const q = query(
      collection(requireDb(), basePath, 'strategyVersions'),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.strategyVersions.push({
        id: docSnap.id,
        version: d.version,
        label: d.label,
        source: d.source,
        regime: d.regime,
        rationale: d.rationale,
        expectedImpact: d.expectedImpact,
        params: d.params,
        winRateAtCreation: d.winRateAtCreation,
        profitFactorAtCreation: d.profitFactorAtCreation,
        isActive: d.isActive,
        createdAtIso: d.createdAtIso,
      });
    });
    result.strategyVersions.sort((a, b) => a.version - b.version);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${basePath}/strategyVersions`);
  }

  try {
    const q = query(
      collection(requireDb(), basePath, 'trades'),
      where('ownerId', '==', uid),
      limit(80)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.trades.push({
        id: docSnap.id,
        symbol: d.symbol,
        assetClass: d.assetClass,
        brokerId: d.brokerId,
        side: d.side,
        qty: d.qty,
        entryPrice: d.entryPrice,
        exitPrice: d.exitPrice,
        pnl: d.pnl,
        rMultiple: d.rMultiple,
        fees: d.fees,
        slippageBps: d.slippageBps,
        holdSeconds: d.holdSeconds,
        exitReason: d.exitReason,
        strategyVersion: d.strategyVersion,
        closedAtIso: d.closedAtIso,
      });
    });
    result.trades.sort((a, b) => b.closedAtIso.localeCompare(a.closedAtIso));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${basePath}/trades`);
  }

  try {
    const q = query(
      collection(requireDb(), basePath, 'reflections'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.reflections.push({
        id: docSnap.id,
        symbol: d.symbol,
        assetClass: d.assetClass,
        regime: d.regime,
        diagnosis: d.diagnosis,
        keyFindings: d.keyFindings,
        riskAdjustment: d.riskAdjustment,
        proposedParams: d.proposedParams,
        baseParams: d.baseParams,
        expectedImpact: d.expectedImpact,
        confidence: d.confidence,
        applied: d.applied,
        gatePassed: typeof d.gatePassed === 'boolean' ? d.gatePassed : undefined,
        gateSummary: typeof d.gateSummary === 'string' ? d.gateSummary : undefined,
        providerSummary: typeof d.providerSummary === 'string' ? d.providerSummary : undefined,
        createdAtIso: d.createdAtIso,
      });
    });
    result.reflections.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${basePath}/reflections`);
  }

  try {
    const q = query(
      collection(requireDb(), basePath, 'backtests'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      result.savedBacktests.push({
        id: docSnap.id,
        symbol: d.symbol,
        assetClass: d.assetClass,
        timeframe: d.timeframe,
        barsTested: d.barsTested,
        startingCapital: d.startingCapital,
        endingCapital: d.endingCapital,
        netPnl: d.netPnl,
        returnPct: d.returnPct,
        totalTrades: d.totalTrades,
        winRate: d.winRate,
        profitFactor: d.profitFactor,
        sharpeRatio: d.sharpeRatio,
        maxDrawdownPct: d.maxDrawdownPct,
        propRulePassed: d.propRulePassed,
        params: d.params,
        createdAtIso: d.createdAtIso,
      });
    });
    result.savedBacktests.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `${basePath}/backtests`);
  }

  return result;
}

export async function saveRiskConfigDoc(uid: string, config: RiskConfig): Promise<void> {
  const path = `users/${uid}/riskConfig/current`;
  try {
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      maxDailyLossPct: Number(config.maxDailyLossPct),
      maxTrailingDrawdownPct: Number(config.maxTrailingDrawdownPct),
      riskPerTradePct: Number(config.riskPerTradePct),
      maxOpenPositions: Math.round(config.maxOpenPositions),
      maxSpreadBps: Number(config.maxSpreadBps),
      maxConsecutiveLosses: Math.round(config.maxConsecutiveLosses),
      newsBlackoutGuard: Boolean(config.newsBlackoutGuard),
      propConsistencyGuard: Boolean(config.propConsistencyGuard),
      autoImproveEnabled: Boolean(config.autoImproveEnabled),
      autoImproveIntervalTrades: Math.round(config.autoImproveIntervalTrades),
      killSwitchActive: Boolean(config.killSwitchActive),
      autoBreakevenAt1R: Boolean(config.autoBreakevenAt1R ?? true),
      atrTrailingEnabled: Boolean(config.atrTrailingEnabled ?? true),
      partialTakeProfitAt15R: Boolean(config.partialTakeProfitAt15R ?? true),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveBrokerStateDoc(uid: string, broker: BrokerProfile): Promise<void> {
  const brokerId = sanitizeId(broker.id);
  const path = `users/${uid}/brokers/${brokerId}`;
  try {
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      brokerId,
      mode: broker.mode,
      connected: Boolean(broker.connected),
      routingEnabled: Boolean(broker.routingEnabled),
      equity: Math.max(0, Number(broker.equity)),
      accountLabel: clampStr(broker.accountLabel, BLUEPRINT_LIMITS.accountLabelMaxLength, broker.name),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveStrategyVersionDoc(uid: string, ver: StrategyVersion): Promise<void> {
  const id = sanitizeId(ver.id);
  const path = `users/${uid}/strategyVersions/${id}`;
  try {
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      version: Math.round(ver.version),
      label: clampStr(ver.label, BLUEPRINT_LIMITS.labelMaxLength, `Strategy v${ver.version}`),
      source: ver.source,
      regime: clampStr(ver.regime, 80, 'Balanced'),
      rationale: clampStr(ver.rationale, BLUEPRINT_LIMITS.rationaleMaxLength, 'Strategy update'),
      expectedImpact: clampStr(ver.expectedImpact, 600, 'Pending live validation'),
      params: ver.params,
      winRateAtCreation: Math.min(100, Math.max(0, Number(ver.winRateAtCreation))),
      profitFactorAtCreation: Math.min(100, Math.max(0, Number(ver.profitFactorAtCreation))),
      isActive: Boolean(ver.isActive),
      createdAtIso: clampStr(ver.createdAtIso, 64, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function setActiveStrategyVersionBatch(
  uid: string,
  versions: StrategyVersion[],
  activeId: string
): Promise<void> {
  const basePath = `users/${uid}/strategyVersions`;
  try {
    const batch = writeBatch(requireDb());
    for (const v of versions) {
      const id = sanitizeId(v.id);
      const shouldBeActive = id === sanitizeId(activeId);
      if (v.isActive !== shouldBeActive) {
        batch.update(doc(requireDb(), basePath, id), { isActive: shouldBeActive });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, basePath);
  }
}

export async function saveTradeDoc(uid: string, trade: TradeRecord): Promise<void> {
  const id = sanitizeId(trade.id);
  const path = `users/${uid}/trades/${id}`;
  try {
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      symbol: clampStr(trade.symbol, BLUEPRINT_LIMITS.symbolMaxLength, 'UNKNOWN'),
      assetClass: trade.assetClass,
      brokerId: sanitizeId(trade.brokerId),
      side: trade.side,
      qty: Math.max(0.0001, Number(trade.qty)),
      entryPrice: Math.max(0.00001, Number(trade.entryPrice)),
      exitPrice: Math.max(0.00001, Number(trade.exitPrice)),
      pnl: Number(trade.pnl),
      rMultiple: Number(Math.max(-100, Math.min(100, trade.rMultiple))),
      fees: Math.max(0, Number(trade.fees)),
      slippageBps: Math.max(0, Number(Math.min(500, trade.slippageBps))),
      holdSeconds: Math.max(0, Math.round(trade.holdSeconds)),
      exitReason: clampStr(trade.exitReason, 64, 'Manual Flatten'),
      strategyVersion: Math.max(1, Math.round(trade.strategyVersion)),
      closedAtIso: clampStr(trade.closedAtIso, 64, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteTradeDoc(uid: string, tradeId: string): Promise<void> {
  const id = sanitizeId(tradeId);
  const path = `users/${uid}/trades/${id}`;
  try {
    await deleteDoc(doc(requireDb(), path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveReflectionDoc(uid: string, report: ReflectionReport): Promise<void> {
  const id = sanitizeId(report.id);
  const path = `users/${uid}/reflections/${id}`;
  try {
    const safeFindings = (report.keyFindings || ['No additional findings reported'])
      .slice(0, 8)
      .map((f) => clampStr(f, 400, 'Observation recorded'));
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      symbol: clampStr(report.symbol, BLUEPRINT_LIMITS.symbolMaxLength, 'MULTI'),
      assetClass: report.assetClass,
      regime: clampStr(report.regime, 80, 'Mixed'),
      diagnosis: clampStr(report.diagnosis, BLUEPRINT_LIMITS.diagnosisMaxLength, 'Audit complete.'),
      keyFindings: safeFindings,
      riskAdjustment: clampStr(report.riskAdjustment, 600, 'Maintain configured risk limits.'),
      proposedParams: report.proposedParams,
      baseParams: report.baseParams,
      expectedImpact: clampStr(report.expectedImpact, 600, 'Monitor next trade batch.'),
      confidence: Math.min(1, Math.max(0, Number(report.confidence))),
      applied: Boolean(report.applied),
      ...(typeof report.gatePassed === 'boolean' ? { gatePassed: report.gatePassed } : {}),
      ...(report.gateSummary ? { gateSummary: clampStr(report.gateSummary, 400, 'Gate evaluated') } : {}),
      ...(report.providerSummary ? { providerSummary: clampStr(report.providerSummary, 200, 'Single AI') } : {}),
      createdAtIso: clampStr(report.createdAtIso, 64, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markReflectionApplied(uid: string, reflectionId: string): Promise<void> {
  const id = sanitizeId(reflectionId);
  const path = `users/${uid}/reflections/${id}`;
  try {
    await updateDoc(doc(requireDb(), path), { applied: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveBacktestDoc(uid: string, run: BacktestResult): Promise<void> {
  const id = sanitizeId(run.id);
  const path = `users/${uid}/backtests/${id}`;
  try {
    await setDoc(doc(requireDb(), path), {
      ownerId: uid,
      symbol: clampStr(run.symbol, BLUEPRINT_LIMITS.symbolMaxLength, 'UNKNOWN'),
      assetClass: run.assetClass,
      timeframe: run.timeframe,
      barsTested: Math.max(50, Math.min(5000, Math.round(run.barsTested))),
      startingCapital: Math.max(1000, Number(run.startingCapital)),
      endingCapital: Math.max(0, Number(run.endingCapital)),
      netPnl: Number(run.netPnl),
      returnPct: Math.max(-100, Math.min(10000, Number(run.returnPct))),
      totalTrades: Math.max(0, Math.round(run.totalTrades)),
      winRate: Math.max(0, Math.min(100, Number(run.winRate))),
      profitFactor: Math.max(0, Math.min(100, Number(run.profitFactor))),
      sharpeRatio: Math.max(-50, Math.min(50, Number(run.sharpeRatio))),
      maxDrawdownPct: Math.max(0, Math.min(100, Number(run.maxDrawdownPct))),
      propRulePassed: Boolean(run.propRulePassed),
      params: run.params,
      createdAtIso: clampStr(run.createdAtIso, 64, new Date().toISOString()),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveAiConfigDoc(uid: string, config: AiBrainConfig): Promise<void> {
  const path = `users/${uid}/aiConfig/current`;
  try {
    const cleanOverrides: Record<string, string> = {};
    Object.entries(config.modelOverrides || {}).forEach(([k, v]) => {
      const trimmed = typeof v === 'string' ? v.trim().slice(0, 120) : '';
      if (trimmed) cleanOverrides[k] = trimmed;
    });
    const uniquePanel = Array.from(new Set(config.enabledPanelIds)).slice(0, 11);
    await setDoc(doc(db, path), {
      ownerId: uid,
      mode: config.mode === 'consensus' ? 'consensus' : 'single',
      primaryProviderId: config.primaryProviderId,
      enabledPanelIds: uniquePanel.length > 0 ? uniquePanel : [config.primaryProviderId],
      modelOverrides: cleanOverrides,
      quorumRule: config.quorumRule,
      timeoutMs: Math.round(Math.min(45000, Math.max(5000, config.timeoutMs))),
      tieBreaker: config.tieBreaker,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveDeskPrefsDoc(uid: string, prefs: DeskPrefs): Promise<void> {
  const path = `users/${uid}/deskPrefs/current`;
  try {
    const cleanSymbols = prefs.customSymbols.slice(0, 25).map((s) => ({
      symbol: clampStr(s.symbol, BLUEPRINT_LIMITS.symbolMaxLength, 'TICKER').toUpperCase(),
      name: clampStr(s.name, 80, s.symbol),
      assetClass: s.assetClass,
      brokerId: sanitizeId(s.brokerId),
      basePrice: Math.max(0.00001, Number(s.basePrice) || 1),
      tickSize: Math.max(0.000001, Number(s.tickSize) || 0.01),
      multiplier: Math.max(1, Number(s.multiplier) || 1),
      commissionPerUnit: Math.max(0, Number(s.commissionPerUnit) || 0),
      typicalSpreadBps: Math.max(0.1, Number(s.typicalSpreadBps) || 2),
      volatility: Math.max(0.0001, Number(s.volatility) || 0.002),
      priceDecimals: Math.max(0, Math.min(8, Math.round(Number(s.priceDecimals) || 2))),
      unitLabel: clampStr(s.unitLabel, 12, 'sh'),
      isCustom: true,
    }));
    const cleanAlerts = prefs.alerts.slice(0, 40).map((a) => ({
      id: sanitizeId(a.id),
      symbol: clampStr(a.symbol, BLUEPRINT_LIMITS.symbolMaxLength, 'ALL'),
      kind: a.kind,
      ...(typeof a.targetPrice === 'number' && Number.isFinite(a.targetPrice) && a.targetPrice > 0
        ? { targetPrice: a.targetPrice }
        : {}),
      enabled: Boolean(a.enabled),
      soundEnabled: Boolean(a.soundEnabled),
      ...(a.triggeredAtIso ? { triggeredAtIso: clampStr(a.triggeredAtIso, 64, new Date().toISOString()) } : {}),
      createdAtIso: clampStr(a.createdAtIso, 64, new Date().toISOString()),
    }));
    const cleanCustomIndicators = (prefs.customIndicators ?? []).slice(0, 25).map((ci) => ({
      id: sanitizeId(ci.id),
      name: clampStr(ci.name, 60, 'Custom Indicator'),
      shortCode: clampStr(ci.shortCode, 12, 'IND').toUpperCase(),
      expression: clampStr(ci.expression, 320, 'close'),
      placement: ci.placement === 'overlay' ? 'overlay' : 'subpane',
      color: /^#[0-9a-fA-F]{6}$/.test(ci.color) ? ci.color : '#38BDF8',
      enabled: Boolean(ci.enabled),
      showInScanner: Boolean(ci.showInScanner),
      ...(ci.entryRule ? { entryRule: clampStr(ci.entryRule, 200, '') } : {}),
      ...(ci.exitRule ? { exitRule: clampStr(ci.exitRule, 200, '') } : {}),
      ...(ci.description ? { description: clampStr(ci.description, 240, '') } : {}),
      createdAtIso: clampStr(ci.createdAtIso, 64, new Date().toISOString()),
    }));
    const overlayPayload: Record<string, boolean> = {
      vwap: Boolean(prefs.chartOverlays.vwap),
      volume: Boolean(prefs.chartOverlays.volume),
      sessionHL: Boolean(prefs.chartOverlays.sessionHL),
      bollinger: Boolean(prefs.chartOverlays.bollinger),
      supportResistance: Boolean(prefs.chartOverlays.supportResistance),
    };
    const optionalKeys: Array<keyof ChartOverlays> = [
      'anchoredVwap', 'keltner', 'linReg', 'hma', 'donchian', 'pivots',
      'supertrend', 'ichimoku', 'macd', 'cvd', 'adx',
      'gannFan', 'gannSq9', 'gannBox', 'gannSwing', 'patterns', 'smc',
    ];
    for (const key of optionalKeys) {
      if (typeof prefs.chartOverlays[key] === 'boolean') {
        overlayPayload[key] = Boolean(prefs.chartOverlays[key]);
      }
    }
    const cleanDrawings: Record<string, ChartDrawing[]> = {};
    if (prefs.drawingsBySymbol && typeof prefs.drawingsBySymbol === 'object') {
      const symEntries = Object.entries(prefs.drawingsBySymbol).slice(0, 30);
      for (const [sym, arr] of symEntries) {
        if (!Array.isArray(arr) || arr.length === 0) continue;
        cleanDrawings[sym.slice(0, 24)] = arr.slice(-25).map((drw) => ({
          id: String(drw.id).slice(0, 64),
          symbol: String(drw.symbol || sym).slice(0, 24),
          tool: drw.tool,
          points: Array.isArray(drw.points)
            ? drw.points.slice(0, 2).map((p) => ({ timeMs: Number(p.timeMs), price: Number(p.price) }))
            : [],
          ...(typeof drw.stopPrice === 'number' ? { stopPrice: drw.stopPrice } : {}),
          ...(typeof drw.targetPrice === 'number' ? { targetPrice: drw.targetPrice } : {}),
          ...(typeof drw.color === 'string' ? { color: drw.color.slice(0, 24) } : {}),
          ...(typeof drw.label === 'string' ? { label: drw.label.slice(0, 48) } : {}),
          createdAtIso: String(drw.createdAtIso || new Date().toISOString()).slice(0, 64),
        }));
      }
    }
    await setDoc(doc(db, path), {
      ownerId: uid,
      customSymbols: cleanSymbols,
      chartOverlays: overlayPayload,
      alerts: cleanAlerts,
      customIndicators: cleanCustomIndicators,
      drawingsBySymbol: cleanDrawings,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
