import { PayrollSummary, ShiftPeriod, ShiftType } from '../types/overtime';
import { round2 } from './calculator';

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
 * Round non-negative hours to the nearest 0.5 hour increment.
 * Example: 0.03h -> 0, 0.3h -> 0.5, 2.48h -> 2.5, 2.76h -> 3.0.
 */
export function roundToNearestHalfHour(hours: number): number {
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  const rounded = Math.round(hours * 2) / 2;
  return Math.max(0, Math.min(24, rounded));
}

export interface AutoOtCalculationResult {
  hasValidOutTime: boolean;
  regularEndLabel: string;
  ot1_0: number;
  ot1_5: number;
  ot3_0: number;
  totalHours: number;
  primaryMultiplierLabel: string;
  estimatedPay: number;
}

/**
 * Calculate automatic OT hours and estimated OT pay from clock-in/clock-out times
 * relative to the shift's regular end time:
 * - DAY shift regular schedule:   08:00 - 17:00 (regular end 17:00)
 * - NIGHT shift regular schedule: 20:00 - 05:00 next day (regular end 05:00)
 *
 * Hours past regular end are rounded to the nearest 0.5 hr.
 * On NORMAL days -> 1.5x OT.
 * On Holiday (H) -> regular holiday hours worked (up to 8h, excluding 1h break if >=5h span) = 1.0x,
 *                   and hours past regular shift end = 3.0x.
 * On Leave days (E/D/J) -> 0 OT automatically.
 */
export function calculateAutoOtFromClockTimes(params: {
  clockInTime?: string | null;
  clockOutTime?: string | null;
  shiftPeriod?: ShiftPeriod;
  shiftType?: ShiftType;
  summary: Pick<PayrollSummary, 'ot1_0_rate' | 'ot1_5_rate' | 'ot3_0_rate'>;
}): AutoOtCalculationResult {
  const {
    clockInTime,
    clockOutTime,
    shiftPeriod = 'DAY',
    shiftType = 'NORMAL',
    summary,
  } = params;

  const isNight = shiftPeriod === 'NIGHT';
  const regularEndLabel = isNight ? '05:00' : '17:00';
  const outMinRaw = parseTimeToMinutes(clockOutTime);
  const inMinRaw = parseTimeToMinutes(clockInTime);

  if (outMinRaw === null) {
    return {
      hasValidOutTime: false,
      regularEndLabel,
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
      regularEndLabel,
      ot1_0: 0,
      ot1_5: 0,
      ot3_0: 0,
      totalHours: 0,
      primaryMultiplierLabel: '1.5x',
      estimatedPay: 0,
    };
  }

  // Normalize timeline to handle overnight shifts seamlessly
  // DAY shift: 08:00 (480) -> 17:00 (1020). If out < in (or out < 06:00 while in >= 06:00), treat out as past midnight (+1440).
  // NIGHT shift: 20:00 (1200) -> 05:00 next day (1740). Times < 12:00 (720) belong to the next morning (+1440).
  const regularEndMin = isNight ? 5 * 60 + 1440 : 17 * 60; // 1740 or 1020
  let outNorm = outMinRaw;
  let inNorm = inMinRaw;

  if (isNight) {
    if (outNorm < 12 * 60) outNorm += 1440;
    if (inNorm !== null && inNorm < 12 * 60) inNorm += 1440;
  } else {
    if (inNorm !== null && outNorm < inNorm) {
      outNorm += 1440;
    } else if (inNorm === null && outNorm < 5 * 60) {
      // Clocked out after midnight on a Day shift without clockInTime
      outNorm += 1440;
    }
  }

  const pastEndMins = Math.max(0, outNorm - regularEndMin);
  const pastEndHours = roundToNearestHalfHour(pastEndMins / 60);

  if (shiftType === 'H') {
    // Holiday: hours past regular end are 3.0x; regular hours within shift (if clockInTime given) are 1.0x
    let ot1_0 = 0;
    const ot3_0 = pastEndHours;

    if (inNorm !== null && outNorm > inNorm) {
      const regularSegmentEnd = Math.min(outNorm, regularEndMin);
      const rawSpanMins = Math.max(0, regularSegmentEnd - inNorm);
      // Deduct standard 60-min break if span >= 5 hours (300 mins)
      const netMins = rawSpanMins >= 300 ? Math.max(0, rawSpanMins - 60) : rawSpanMins;
      ot1_0 = Math.min(8, roundToNearestHalfHour(netMins / 60));
    }

    const totalHours = round2(ot1_0 + ot3_0);
    const estimatedPay = round2(ot1_0 * summary.ot1_0_rate + ot3_0 * summary.ot3_0_rate);
    const primaryMultiplierLabel =
      ot1_0 > 0 && ot3_0 > 0 ? '1.0x+3.0x' : ot3_0 > 0 ? '3.0x' : '1.0x';

    return {
      hasValidOutTime: true,
      regularEndLabel,
      ot1_0,
      ot1_5: 0,
      ot3_0,
      totalHours,
      primaryMultiplierLabel,
      estimatedPay,
    };
  }

  // Normal working day -> OT 1.5x past regular shift end
  const ot1_5 = pastEndHours;
  const estimatedPay = round2(ot1_5 * summary.ot1_5_rate);

  return {
    hasValidOutTime: true,
    regularEndLabel,
    ot1_0: 0,
    ot1_5,
    ot3_0: 0,
    totalHours: ot1_5,
    primaryMultiplierLabel: '1.5x',
    estimatedPay,
  };
}
