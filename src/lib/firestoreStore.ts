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
  BacktestResult,
  BrokerProfile,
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
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${basePath}/riskConfig/current`);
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
