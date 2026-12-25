import type { TradeRecord } from '../types/trading';

export function formatCurrency(value: number, signed = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (signed) {
    if (value > 0) return `+$${formatted}`;
    if (value < 0) return `-$${formatted}`;
  }
  return value < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function formatCompactCurrency(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatPrice(price: number, decimals = 2): string {
  return price.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPct(value: number, signed = false, digits = 2): string {
  const prefix = signed && value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(digits)}%`;
}

export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function exportTradesCsv(trades: TradeRecord[], filename = 'strata-desk-trades.csv'): void {
  const headers = [
    'Closed At',
    'Symbol',
    'Asset Class',
    'Broker',
    'Side',
    'Qty',
    'Entry',
    'Exit',
    'Net PnL',
    'R Multiple',
    'Fees',
    'Slippage (bps)',
    'Hold (s)',
    'Exit Reason',
    'Strategy Ver',
  ];
  const rows = trades.map((t) => [
    t.closedAtIso,
    t.symbol,
    t.assetClass,
    t.brokerId,
    t.side,
    t.qty,
    t.entryPrice,
    t.exitPrice,
    t.pnl,
    t.rMultiple,
    t.fees,
    t.slippageBps,
    t.holdSeconds,
    `"${t.exitReason}"`,
    `v${t.strategyVersion}`,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
