import { DailyRecord, PayrollSummary, ShiftGroup, ShiftPeriod, ShiftType } from '../types/overtime';
import { isSaturdayOffForGroup, round2 } from './calculator';

const THAI_SHORT_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export type WorkWeekType = '6-DAY' | '5-DAY';

/**
 * Format local Date into HH:mm (24-hour clock).
 */
export function formatCurrentTimeHHmm(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Format local Date into YYYY-MM-DD.
 */
export function getLocalTodayDateString(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Format YYYY-MM-DD into concise Thai date string e.g. "25 พ.ย. 2026".
 */
export function formatThaiShortDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const monthLabel = THAI_SHORT_MONTHS[(m || 1) - 1] || '';
  return `${d} ${monthLabel} ${y}`;
}

/**
 * Parse strict HH:mm (00:00-23:59) into minutes since midnight.
 */
export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (typeof hhmm !== 'string') return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Floor non-negative duration in minutes to 0.5-hour increments (e.g., 150m -> 2.5, 170m -> 2.5, 29m -> 0).
 */
export function floorMinutesToHalfHour(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  const halfHours = Math.floor(minutes / 30);
  return Math.max(0, Math.min(24, halfHours * 0.5));
}

/**
 * Return the YYYY-MM-DD of the Saturday in the same calendar week (Sun..Sat) as dateStr.
 */
export function getSaturdayDateOfWorkWeek(dateStr: string): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const localDate = new Date(y, m - 1, d);
  const daysUntilSaturday = 6 - localDate.getDay();
  localDate.setDate(localDate.getDate() + daysUntilSaturday);
  return getLocalTodayDateString(localDate);
}

/**
 * Detect whether a target date falls in a 6-day work week (working Saturday)
 * or a 5-day work week (Saturday off / H) for the user's shift.
 * Checks actual cycle records first (respecting custom H overrides), then falls back
 * to the Shift A/B alternating Saturday rule.
 */
export function detectWorkWeekType(params: {
  date?: string | null;
  shiftGroup?: ShiftGroup;
  records?: DailyRecord[];
}): WorkWeekType {
  const { date, shiftGroup = 'A', records } = params;
  if (shiftGroup === 'NONE') return '5-DAY';
  if (!date) return '6-DAY';

  const saturdayStr = getSaturdayDateOfWorkWeek(date);
  if (!saturdayStr) return '6-DAY';

  if (Array.isArray(records) && records.length > 0) {
    const satRecord = records.find((r) => r.date === saturdayStr);
    if (satRecord) {
      return satRecord.shiftType === 'H' || satRecord.isSaturdayOff ? '5-DAY' : '6-DAY';
    }
  }

  return isSaturdayOffForGroup(saturdayStr, shiftGroup) ? '5-DAY' : '6-DAY';
}

/**
 * Dual evidence photo helpers (with backward compatibility for legacy evidencePhotoUrl).
 */
export function getEffectiveClockInPhoto(record?: DailyRecord | null): string {
  if (!record) return '';
  if (record.clockInPhotoUrl) return record.clockInPhotoUrl;
  if (!record.clockOutPhotoUrl && record.evidencePhotoUrl) return record.evidencePhotoUrl;
  return '';
}

export function getEffectiveClockOutPhoto(record?: DailyRecord | null): string {
  if (!record) return '';
  return record.clockOutPhotoUrl || '';
}

export function hasAnyEvidencePhoto(record?: DailyRecord | null): boolean {
  if (!record) return false;
  return Boolean(record.clockInPhotoUrl || record.clockOutPhotoUrl || record.evidencePhotoUrl);
}

export interface AutoOtCalculationResult {
  hasValidOutTime: boolean;
  workWeekType: WorkWeekType;
  regularEndLabel: string;
  otStartLabel: string;
  breakMinutes: number;
  ot1_0: number;
  ot1_5: number;
  ot3_0: number;
  totalHours: number;
  primaryMultiplierLabel: string;
  estimatedPay: number;
}

/**
 * Calculate automatic OT hours and estimated OT pay from clock-in/clock-out times
 * based on 6-day vs 5-day work week rules:
 *
 * - 6-day week (Working Saturday) — +30 min break:
 *   - DAY shift (08:00 - 17:00) + 30 min break -> OT starts at 17:30
 *   - NIGHT shift (20:00 - 05:00 next day) + 30 min break -> OT starts at 05:30
 *
 * - 5-day week (Saturday Off / H) — +20 min break:
 *   - DAY shift (08:00 - 17:40) + 20 min break -> OT starts at 18:00
 *   - NIGHT shift (20:00 - 05:40 next day) + 20 min break -> OT starts at 06:00
 *
 * OT duration = Math.max(0, clockOutMinutes - otStartMinutes), floored to 0.5-hour increments.
 */
export function calculateAutoOtFromClockTimes(params: {
  date?: string | null;
  clockInTime?: string | null;
  clockOutTime?: string | null;
  shiftPeriod?: ShiftPeriod;
  shiftOverride?: ShiftPeriod;
  shiftType?: ShiftType;
  shiftGroup?: ShiftGroup;
  records?: DailyRecord[];
  workWeekType?: WorkWeekType;
  summary: Pick<PayrollSummary, 'ot1_0_rate' | 'ot1_5_rate' | 'ot3_0_rate'>;
}): AutoOtCalculationResult {
  const {
    date,
    clockInTime,
    clockOutTime,
    shiftPeriod = 'DAY',
    shiftOverride,
    shiftType = 'NORMAL',
    shiftGroup = 'A',
    records,
    workWeekType: explicitWorkWeek,
    summary,
  } = params;

  const effectiveShiftPeriod: ShiftPeriod =
    shiftOverride === 'DAY' || shiftOverride === 'NIGHT'
      ? shiftOverride
      : shiftGroup === 'NONE'
      ? 'DAY'
      : shiftPeriod;
  const isNight = effectiveShiftPeriod === 'NIGHT';
  const workWeekType: WorkWeekType =
    explicitWorkWeek ?? detectWorkWeekType({ date, shiftGroup, records });

  const isSixDay = workWeekType === '6-DAY';
  const breakMinutes = isSixDay ? 30 : 20;

  let regularEndMin: number;
  let regularEndLabel: string;
  let otStartMin: number;
  let otStartLabel: string;

  if (isSixDay) {
    if (isNight) {
      // 20:00 - 05:00 (+30m break -> OT starts 05:30)
      regularEndMin = 5 * 60 + 1440; // 1740
      regularEndLabel = '05:00';
      otStartMin = 5 * 60 + 30 + 1440; // 1770
      otStartLabel = '05:30';
    } else {
      // 08:00 - 17:00 (+30m break -> OT starts 17:30)
      regularEndMin = 17 * 60; // 1020
      regularEndLabel = '17:00';
      otStartMin = 17 * 60 + 30; // 1050
      otStartLabel = '17:30';
    }
  } else {
    if (isNight) {
      // 20:00 - 05:40 (+20m break -> OT starts 06:00)
      regularEndMin = 5 * 60 + 40 + 1440; // 1780
      regularEndLabel = '05:40';
      otStartMin = 6 * 60 + 1440; // 1800
      otStartLabel = '06:00';
    } else {
      // 08:00 - 17:40 (+20m break -> OT starts 18:00)
      regularEndMin = 17 * 60 + 40; // 1060
      regularEndLabel = '17:40';
      otStartMin = 18 * 60; // 1080
      otStartLabel = '18:00';
    }
  }

  const outMinRaw = parseTimeToMinutes(clockOutTime);
  const inMinRaw = parseTimeToMinutes(clockInTime);

  if (outMinRaw === null) {
    return {
      hasValidOutTime: false,
      workWeekType,
      regularEndLabel,
      otStartLabel,
      breakMinutes,
      ot1_0: 0,
      ot1_5: 0,
      ot3_0: 0,
      totalHours: 0,
      primaryMultiplierLabel: shiftType === 'H' ? '1.0x/3.0x' : '1.5x',
      estimatedPay: 0,
    };
  }

  // Leave days do not auto-accrue OT (user can still manually override if needed)
  if (shiftType === 'E' || shiftType === 'D' || shiftType === 'J') {
    return {
      hasValidOutTime: true,
      workWeekType,
      regularEndLabel,
      otStartLabel,
      breakMinutes,
      ot1_0: 0,
      ot1_5: 0,
      ot3_0: 0,
      totalHours: 0,
      primaryMultiplierLabel: '1.5x',
      estimatedPay: 0,
    };
  }

  // Normalize timeline to handle overnight rollover accurately
  let outNorm = outMinRaw;
  let inNorm = inMinRaw;

  if (isNight) {
    // Anchor Night shift at noon (12:00): times before 12:00 belong to the next morning (+1440)
    if (outNorm < 12 * 60) outNorm += 1440;
    if (inNorm !== null && inNorm < 12 * 60) inNorm += 1440;
  } else {
    // Day shift: if clock-out is earlier than clock-in (or before 06:00 without clock-in), rolled past midnight
    if (inNorm !== null && outNorm < inNorm) {
      outNorm += 1440;
    } else if (inNorm === null && outNorm < 6 * 60) {
      outNorm += 1440;
    }
  }

  const otMinutes = Math.max(0, outNorm - otStartMin);
  const pastOtStartHours = floorMinutesToHalfHour(otMinutes);

  if (shiftType === 'H') {
    // Holiday: regular holiday shift hours (if clockInTime given) = 1.0x (up to 8h); past OT start = 3.0x
    let ot1_0 = 0;
    const ot3_0 = pastOtStartHours;

    if (inNorm !== null && outNorm > inNorm) {
      const regularSegmentEnd = Math.min(outNorm, regularEndMin);
      const rawSpanMins = Math.max(0, regularSegmentEnd - inNorm);
      // Deduct standard 60-min lunch break if span >= 5 hours (300 mins)
      const netMins = rawSpanMins >= 300 ? Math.max(0, rawSpanMins - 60) : rawSpanMins;
      ot1_0 = Math.min(8, floorMinutesToHalfHour(netMins));
    }

    const totalHours = round2(ot1_0 + ot3_0);
    const estimatedPay = round2(ot1_0 * summary.ot1_0_rate + ot3_0 * summary.ot3_0_rate);
    const primaryMultiplierLabel =
      ot1_0 > 0 && ot3_0 > 0 ? '1.0x+3.0x' : ot3_0 > 0 ? '3.0x' : '1.0x';

    return {
      hasValidOutTime: true,
      workWeekType,
      regularEndLabel,
      otStartLabel,
      breakMinutes,
      ot1_0,
      ot1_5: 0,
      ot3_0,
      totalHours,
      primaryMultiplierLabel,
      estimatedPay,
    };
  }

  // Normal working day -> OT 1.5x starting at otStartMin
  const ot1_5 = pastOtStartHours;
  const estimatedPay = round2(ot1_5 * summary.ot1_5_rate);

  return {
    hasValidOutTime: true,
    workWeekType,
    regularEndLabel,
    otStartLabel,
    breakMinutes,
    ot1_0: 0,
    ot1_5,
    ot3_0: 0,
    totalHours: ot1_5,
    primaryMultiplierLabel: '1.5x',
    estimatedPay,
  };
}
