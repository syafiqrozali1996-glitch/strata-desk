import type { AssetClass, InstrumentSpec } from '../types/trading';

export type ExchangeCode =
  | 'CRYPTO'
  | 'US_EQUITY'
  | 'CME_FUTURES'
  | 'FX'
  | 'MYX_BMD'
  | 'KRX'
  | 'CN_FUTURES'
  | 'JPX'
  | 'HKEX'
  | 'SGX'
  | 'TWSE'
  | 'NSE'
  | 'IDX'
  | 'ASX';

export interface MarketSessionStatus {
  exchange: ExchangeCode;
  isOpen: boolean;
  isHoliday: boolean;
  isWeekend: boolean;
  isLunchBreak: boolean;
  statusLabel: string;
  reason: string;
  localTimeLabel: string;
  timezoneLabel: string;
}

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  mins: number;
  dateKey: string;
  timeStr: string;
}

function getLocalParts(date: Date, timeZone: string): LocalParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = wdMap[map.weekday] ?? date.getUTCDay();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mi = String(minute).padStart(2, '0');
  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    mins: hour * 60 + minute,
    dateKey: `${mm}-${dd}`,
    timeStr: `${hh}:${mi}`,
  };
}

function getGoodFridayDateKey(year: number): string {
  // Anonymous Gregorian Easter algorithm -> subtract 2 days for Good Friday
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easterMonth = Math.floor((h + l - 7 * m + 114) / 31);
  const easterDay = ((h + l - 7 * m + 114) % 31) + 1;
  const gf = new Date(Date.UTC(year, easterMonth - 1, easterDay - 2));
  const mm = String(gf.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(gf.getUTCDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function nthWeekdayOfMonth(year: number, month: number, targetWeekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const offset = (targetWeekday - first + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}

function lastWeekdayOfMonth(year: number, month: number, targetWeekday: number): number {
  const last = new Date(Date.UTC(year, month, 0));
  const lastDay = last.getUTCDate();
  const lastWd = last.getUTCDay();
  const back = (lastWd - targetWeekday + 7) % 7;
  return lastDay - back;
}

function observedKey(year: number, month: number, day: number): string {
  const wd = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  let obsDay = day;
  if (wd === 6) obsDay = day - 1;
  else if (wd === 0) obsDay = day + 1;
  const d = new Date(Date.UTC(year, month - 1, obsDay));
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function getUsHolidayName(year: number, dateKey: string, isFutures: boolean): string | null {
  const fixed: Array<[number, number, string, boolean]> = [
    [1, 1, "New Year's Day", true],
    [6, 19, 'Juneteenth', false],
    [7, 4, 'Independence Day', false],
    [12, 25, 'Christmas Day', true],
  ];
  for (const [m, d, name, futuresClosed] of fixed) {
    if (isFutures && !futuresClosed) continue;
    const key = observedKey(year, m, d);
    if (dateKey === key || dateKey === `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) {
      return name;
    }
  }
  if (dateKey === getGoodFridayDateKey(year)) return 'Good Friday';
  if (!isFutures) {
    const mlk = `01-${String(nthWeekdayOfMonth(year, 1, 1, 3)).padStart(2, '0')}`;
    if (dateKey === mlk) return 'MLK Jr. Day';
    const pres = `02-${String(nthWeekdayOfMonth(year, 2, 1, 3)).padStart(2, '0')}`;
    if (dateKey === pres) return "Presidents' Day";
    const mem = `05-${String(lastWeekdayOfMonth(year, 5, 1)).padStart(2, '0')}`;
    if (dateKey === mem) return 'Memorial Day';
    const labor = `09-${String(nthWeekdayOfMonth(year, 9, 1, 1)).padStart(2, '0')}`;
    if (dateKey === labor) return 'Labor Day';
    const thx = `11-${String(nthWeekdayOfMonth(year, 11, 4, 4)).padStart(2, '0')}`;
    if (dateKey === thx) return 'Thanksgiving Day';
  } else {
    // CME observes Christmas Eve early close / holiday & Thanksgiving
    const thx = `11-${String(nthWeekdayOfMonth(year, 11, 4, 4)).padStart(2, '0')}`;
    if (dateKey === thx) return 'Thanksgiving (CME Early Halt)';
  }
  return null;
}

function getFixedAsiaHoliday(exchange: ExchangeCode, dateKey: string): string | null {
  if (dateKey === '01-01') return "New Year's Day";
  if (dateKey === '12-25' && ['MYX_BMD', 'HKEX', 'SGX', 'NSE', 'IDX', 'ASX'].includes(exchange)) {
    return 'Christmas Day';
  }
  if (dateKey === '12-26' && exchange === 'ASX') return 'Boxing Day';
  if (dateKey === '05-01' && ['MYX_BMD', 'KRX', 'CN_FUTURES', 'HKEX', 'SGX', 'TWSE', 'IDX'].includes(exchange)) {
    return 'Labour Day';
  }
  if (dateKey === '10-01' && ['CN_FUTURES', 'HKEX'].includes(exchange)) return 'National Day';
  if (dateKey === '08-31' && exchange === 'MYX_BMD') return 'Merdeka Day';
  if (dateKey === '09-16' && exchange === 'MYX_BMD') return 'Malaysia Day';
  if (dateKey === '08-15' && ['KRX', 'NSE'].includes(exchange)) return 'Independence / Liberation Day';
  if (dateKey === '10-03' && exchange === 'KRX') return 'National Foundation Day';
  if (dateKey === '10-09' && exchange === 'KRX') return 'Hangeul Day';
  if (dateKey === '08-09' && exchange === 'SGX') return 'National Day';
  if (dateKey === '01-26' && ['NSE', 'ASX'].includes(exchange)) return exchange === 'NSE' ? 'Republic Day' : 'Australia Day';
  if (dateKey === '10-02' && exchange === 'NSE') return 'Gandhi Jayanti';
  if (dateKey === '08-17' && exchange === 'IDX') return 'Independence Day';
  if (dateKey === '10-10' && exchange === 'TWSE') return 'National Day';
  return null;
}

export function resolveInstrumentExchange(spec: Pick<InstrumentSpec, 'symbol' | 'assetClass' | 'exchange'>): ExchangeCode {
  if (spec.exchange) {
    const ex = spec.exchange.toUpperCase();
    if (ex.includes('CRYPTO') || ex.includes('COINBASE') || ex.includes('BINANCE') || ex.includes('BYBIT')) return 'CRYPTO';
    if (ex.includes('MYX') || ex.includes('BMD') || ex.includes('KLSE') || ex.includes('BURSA')) return 'MYX_BMD';
    if (ex.includes('KRX')) return 'KRX';
    if (ex.includes('DCE') || ex.includes('SHFE') || ex.includes('INE') || ex.includes('CFFEX')) return 'CN_FUTURES';
    if (ex.includes('JPX') || ex.includes('TSE') || ex.includes('OSE')) return 'JPX';
    if (ex.includes('HKEX')) return 'HKEX';
    if (ex.includes('SGX')) return 'SGX';
    if (ex.includes('TWSE')) return 'TWSE';
    if (ex.includes('NSE') || ex.includes('BSE')) return 'NSE';
    if (ex.includes('IDX')) return 'IDX';
    if (ex.includes('ASX')) return 'ASX';
    if (ex.includes('CME') || ex.includes('COMEX') || ex.includes('NYMEX')) return 'CME_FUTURES';
    if (ex.includes('FX')) return 'FX';
  }
  const s = spec.symbol.toUpperCase();
  if (spec.assetClass === 'crypto' || s.endsWith('-USD') || s.endsWith('USDT')) return 'CRYPTO';
  if (s.endsWith('.KL') || s === '^KLSE' || s === 'FCPO' || s === 'FKLI' || s.startsWith('MYX:')) return 'MYX_BMD';
  if (s.endsWith('.KS') || s.endsWith('.KQ') || s === '^KS200' || s === '^KQ11' || s === 'KOSPI200') return 'KRX';
  if (s.startsWith('DCE:') || s.startsWith('SHFE:') || s.startsWith('INE:') || s.startsWith('CFFEX:')) return 'CN_FUTURES';
  if (s.endsWith('.T') || s === '^N225' || s === 'NIY=F') return 'JPX';
  if (s.endsWith('.HK') || s === '^HSI') return 'HKEX';
  if (s.endsWith('.SI') || s === '^STI') return 'SGX';
  if (s.endsWith('.TW') || s === '^TWII') return 'TWSE';
  if (s.endsWith('.NS') || s.endsWith('.BO') || s === '^NSEI') return 'NSE';
  if (s.endsWith('.JK') || s === '^JKSE') return 'IDX';
  if (s.endsWith('.AX') || s === '^AXJO') return 'ASX';
  if (s === 'EURUSD' || s.endsWith('=X')) return 'FX';
  if (s.endsWith('1!') || s.endsWith('=F') || spec.assetClass === 'futures' || spec.assetClass === 'prop') return 'CME_FUTURES';
  return 'US_EQUITY';
}

export function getMarketSessionStatus(
  spec: Pick<InstrumentSpec, 'symbol' | 'assetClass' | 'exchange'>,
  now: Date = new Date()
): MarketSessionStatus {
  const exchange = resolveInstrumentExchange(spec);

  if (exchange === 'CRYPTO') {
    const p = getLocalParts(now, 'UTC');
    return {
      exchange,
      isOpen: true,
      isHoliday: false,
      isWeekend: false,
      isLunchBreak: false,
      statusLabel: '24/7 Live',
      reason: 'Crypto trades continuously 24/7.',
      localTimeLabel: `${p.timeStr} UTC`,
      timezoneLabel: 'UTC',
    };
  }

  if (exchange === 'CME_FUTURES' || exchange === 'FX') {
    const p = getLocalParts(now, 'America/New_York');
    const holiday = getUsHolidayName(p.year, p.dateKey, true);
    if (holiday) {
      return {
        exchange,
        isOpen: false,
        isHoliday: true,
        isWeekend: false,
        isLunchBreak: false,
        statusLabel: 'Closed · Holiday',
        reason: `${holiday} — ${exchange === 'CME_FUTURES' ? 'CME Globex' : 'FX interbank'} halted.`,
        localTimeLabel: `${p.timeStr} ET`,
        timezoneLabel: 'ET',
      };
    }
    const isSat = p.weekday === 6;
    const isSunPreOpen = p.weekday === 0 && p.mins < 18 * 60;
    const isFriClosed = p.weekday === 5 && p.mins >= 17 * 60;
    if (isSat || isSunPreOpen || isFriClosed) {
      return {
        exchange,
        isOpen: false,
        isHoliday: false,
        isWeekend: true,
        isLunchBreak: false,
        statusLabel: 'Closed · Weekend',
        reason: 'Reopens Sunday 18:00 ET.',
        localTimeLabel: `${p.timeStr} ET`,
        timezoneLabel: 'ET',
      };
    }
    // Daily CME maintenance break 17:00-18:00 ET (Mon-Thu)
    if (exchange === 'CME_FUTURES' && p.weekday >= 1 && p.weekday <= 4 && p.mins >= 17 * 60 && p.mins < 18 * 60) {
      return {
        exchange,
        isOpen: false,
        isHoliday: false,
        isWeekend: false,
        isLunchBreak: true,
        statusLabel: 'Paused · Maint.',
        reason: 'CME daily maintenance break (17:00–18:00 ET).',
        localTimeLabel: `${p.timeStr} ET`,
        timezoneLabel: 'ET',
      };
    }
    return {
      exchange,
      isOpen: true,
      isHoliday: false,
      isWeekend: false,
      isLunchBreak: false,
      statusLabel: 'Open',
      reason: exchange === 'CME_FUTURES' ? 'CME Globex session active.' : 'FX session active.',
      localTimeLabel: `${p.timeStr} ET`,
      timezoneLabel: 'ET',
    };
  }

  if (exchange === 'US_EQUITY') {
    const p = getLocalParts(now, 'America/New_York');
    const holiday = getUsHolidayName(p.year, p.dateKey, false);
    if (holiday) {
      return {
        exchange,
        isOpen: false,
        isHoliday: true,
        isWeekend: false,
        isLunchBreak: false,
        statusLabel: 'Closed · Holiday',
        reason: `${holiday} — NYSE/NASDAQ closed.`,
        localTimeLabel: `${p.timeStr} ET`,
        timezoneLabel: 'ET',
      };
    }
    if (p.weekday === 0 || p.weekday === 6) {
      return {
        exchange,
        isOpen: false,
        isHoliday: false,
        isWeekend: true,
        isLunchBreak: false,
        statusLabel: 'Closed · Weekend',
        reason: 'Reopens Monday 09:30 ET.',
        localTimeLabel: `${p.timeStr} ET`,
        timezoneLabel: 'ET',
      };
    }
    const isOpen = p.mins >= 9 * 60 + 30 && p.mins < 16 * 60;
    return {
      exchange,
      isOpen,
      isHoliday: false,
      isWeekend: false,
      isLunchBreak: false,
      statusLabel: isOpen ? 'Open' : 'After Hours',
      reason: isOpen ? 'US regular session (09:30–16:00 ET).' : 'Regular session hours 09:30–16:00 ET.',
      localTimeLabel: `${p.timeStr} ET`,
      timezoneLabel: 'ET',
    };
  }

  const scheduleMap: Record<
    Exclude<ExchangeCode, 'CRYPTO' | 'US_EQUITY' | 'CME_FUTURES' | 'FX'>,
    { tz: string; label: string; sessions: Array<[number, number]>; venue: string }
  > = {
    MYX_BMD: {
      tz: 'Asia/Kuala_Lumpur',
      label: 'MYT',
      sessions: [
        [10 * 60 + 30, 12 * 60 + 30],
        [14 * 60 + 30, 18 * 60],
        [21 * 60, 23 * 60 + 30], // FCPO T+1 evening session
      ],
      venue: 'Bursa Malaysia',
    },
    KRX: {
      tz: 'Asia/Seoul',
      label: 'KST',
      sessions: [[9 * 60, 15 * 60 + 30]],
      venue: 'Korea Exchange',
    },
    CN_FUTURES: {
      tz: 'Asia/Shanghai',
      label: 'CST',
      sessions: [
        [9 * 60, 11 * 60 + 30],
        [13 * 60 + 30, 15 * 60],
        [21 * 60, 23 * 60],
      ],
      venue: 'DCE / SHFE / INE',
    },
    JPX: {
      tz: 'Asia/Tokyo',
      label: 'JST',
      sessions: [
        [9 * 60, 11 * 60 + 30],
        [12 * 60 + 30, 15 * 60 + 30],
      ],
      venue: 'JPX / TSE',
    },
    HKEX: {
      tz: 'Asia/Hong_Kong',
      label: 'HKT',
      sessions: [
        [9 * 60 + 30, 12 * 60],
        [13 * 60, 16 * 60],
      ],
      venue: 'HKEX',
    },
    SGX: {
      tz: 'Asia/Singapore',
      label: 'SGT',
      sessions: [
        [9 * 60, 12 * 60],
        [13 * 60, 17 * 60],
      ],
      venue: 'SGX',
    },
    TWSE: {
      tz: 'Asia/Taipei',
      label: 'CST',
      sessions: [[9 * 60, 13 * 60 + 30]],
      venue: 'TWSE',
    },
    NSE: {
      tz: 'Asia/Kolkata',
      label: 'IST',
      sessions: [[9 * 60 + 15, 15 * 60 + 30]],
      venue: 'NSE India',
    },
    IDX: {
      tz: 'Asia/Jakarta',
      label: 'WIB',
      sessions: [
        [9 * 60, 12 * 60],
        [13 * 60 + 30, 15 * 60 + 50],
      ],
      venue: 'IDX',
    },
    ASX: {
      tz: 'Australia/Sydney',
      label: 'AET',
      sessions: [[10 * 60, 16 * 60]],
      venue: 'ASX',
    },
  };

  const cfg = scheduleMap[exchange];
  const p = getLocalParts(now, cfg.tz);
  const holiday = getFixedAsiaHoliday(exchange, p.dateKey);
  if (holiday) {
    return {
      exchange,
      isOpen: false,
      isHoliday: true,
      isWeekend: false,
      isLunchBreak: false,
      statusLabel: 'Closed · Holiday',
      reason: `${holiday} — ${cfg.venue} closed.`,
      localTimeLabel: `${p.timeStr} ${cfg.label}`,
      timezoneLabel: cfg.label,
    };
  }
  if (p.weekday === 0 || p.weekday === 6) {
    return {
      exchange,
      isOpen: false,
      isHoliday: false,
      isWeekend: true,
      isLunchBreak: false,
      statusLabel: 'Closed · Weekend',
      reason: `${cfg.venue} closed for the weekend.`,
      localTimeLabel: `${p.timeStr} ${cfg.label}`,
      timezoneLabel: cfg.label,
    };
  }

  const inSession = cfg.sessions.some(([start, end]) => p.mins >= start && p.mins < end);
  if (inSession) {
    return {
      exchange,
      isOpen: true,
      isHoliday: false,
      isWeekend: false,
      isLunchBreak: false,
      statusLabel: 'Open',
      reason: `${cfg.venue} session active.`,
      localTimeLabel: `${p.timeStr} ${cfg.label}`,
      timezoneLabel: cfg.label,
    };
  }
  const firstStart = cfg.sessions[0][0];
  const lastEnd = cfg.sessions[cfg.sessions.length - 1][1];
  const isLunchBreak = p.mins >= firstStart && p.mins < lastEnd;
  return {
    exchange,
    isOpen: false,
    isHoliday: false,
    isWeekend: false,
    isLunchBreak,
    statusLabel: isLunchBreak ? 'Paused · Break' : 'Closed',
    reason: isLunchBreak ? `${cfg.venue} inter-session break.` : `${cfg.venue} outside trading hours.`,
    localTimeLabel: `${p.timeStr} ${cfg.label}`,
    timezoneLabel: cfg.label,
  };
}

export function isAssetAlwaysOpen(assetClass: AssetClass): boolean {
  return assetClass === 'crypto';
}
