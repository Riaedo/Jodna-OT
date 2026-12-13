import { DailyRecord, Holiday, PayrollSettings, PayrollSummary, ShiftGroup, ShiftPeriod, ShiftType, SalaryIncrementRecord } from '../types/overtime';

export function round2(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(num: number, decimals = 2): string {
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

const DEFAULT_SHIFT_REFERENCE_DATE = '2026-09-28'; // Monday anchor: Mon 23 Nov - Sun 6 Dec 2026 = DAY, Mon 7 Dec - Sun 20 Dec 2026 = NIGHT
const MS_PER_DAY = 86400000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

function parseYmdToUtcMs(dateStr?: string): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const utc = Date.UTC(y, m, d);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return utc;
}

/**
 * Snaps a UTC midnight timestamp back to the Monday of that ISO week (Mon=0 .. Sun=6).
 */
function getMondayUtcMs(utcMs: number): number {
  const day = new Date(utcMs).getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetFromMonday = (day + 6) % 7;
  return utcMs - offsetFromMonday * MS_PER_DAY;
}

/**
 * Calculate 2-week Day / 2-week Night rotation anchored strictly to Mondays:
 * Monday through Sunday for 2 consecutive weeks (14 days) per shift block,
 * switching cleanly on the following Monday across all cycle and year boundaries.
 */
export function getEffectiveShiftReferenceType(
  settings: Pick<PayrollSettings, 'shiftReferenceType' | 'shiftReferencePeriod'>
): ShiftPeriod {
  if (settings.shiftReferenceType === 'DAY' || settings.shiftReferenceType === 'NIGHT') {
    return settings.shiftReferenceType;
  }
  return settings.shiftReferencePeriod === 'NIGHT' ? 'NIGHT' : 'DAY';
}

export function calculateShiftPeriod(
  dateStr: string,
  refDateStr = DEFAULT_SHIFT_REFERENCE_DATE,
  refPeriod: ShiftPeriod = 'DAY',
  shiftGroup: ShiftGroup = 'A',
  useDirectReferenceType = false
): ShiftPeriod {
  if (shiftGroup === 'NONE') {
    return 'DAY';
  }

  const targetUtc = parseYmdToUtcMs(dateStr);
  const refUtc =
    parseYmdToUtcMs(refDateStr) ?? parseYmdToUtcMs(DEFAULT_SHIFT_REFERENCE_DATE)!;

  if (targetUtc === null) {
    if (!useDirectReferenceType && shiftGroup === 'B') {
      return refPeriod === 'DAY' ? 'NIGHT' : 'DAY';
    }
    return refPeriod;
  }

  const targetMondayUtc = getMondayUtcMs(targetUtc);
  const refMondayUtc = getMondayUtcMs(refUtc);

  const diffWeeks = Math.round((targetMondayUtc - refMondayUtc) / MS_PER_WEEK);
  const cycleWeek = ((diffWeeks % 4) + 4) % 4; // 0, 1 (14 days Mon-Sun) vs 2, 3 (14 days Mon-Sun)

  let period: ShiftPeriod;
  if (refPeriod === 'DAY') {
    period = cycleWeek < 2 ? 'DAY' : 'NIGHT';
  } else {
    period = cycleWeek < 2 ? 'NIGHT' : 'DAY';
  }

  if (!useDirectReferenceType && shiftGroup === 'B') {
    return period === 'DAY' ? 'NIGHT' : 'DAY';
  }
  return period;
}

/**
 * Resolve effective shift period ('DAY' | 'NIGHT') for a specific daily record.
 * Priority:
 * 1. Manual per-day `record.shiftOverride` always wins.
 * 2. When `shiftGroup === 'NONE'`, defaults to 'DAY'.
 * 3. When `shiftWorkEnabled`, derives from the Monday-anchored 14-day rotation
 *    using `shiftReferenceDate` and `shiftReferenceType` (defaulting to 'DAY').
 * 4. Otherwise falls back to `record.shiftPeriod || 'DAY'`.
 */
export function getEffectiveShiftPeriod(
  record: Pick<DailyRecord, 'date' | 'shiftPeriod' | 'shiftOverride'>,
  settings: Pick<
    PayrollSettings,
    | 'shiftWorkEnabled'
    | 'shiftGroup'
    | 'shiftReferenceDate'
    | 'shiftReferencePeriod'
    | 'shiftReferenceType'
  >
): ShiftPeriod {
  if (record.shiftOverride === 'DAY' || record.shiftOverride === 'NIGHT') {
    return record.shiftOverride;
  }
  if (settings.shiftGroup === 'NONE') {
    return 'DAY';
  }
  if (settings.shiftWorkEnabled) {
    return calculateShiftPeriod(
      record.date,
      settings.shiftReferenceDate,
      getEffectiveShiftReferenceType(settings),
      settings.shiftGroup,
      Boolean(settings.shiftReferenceType)
    );
  }
  return record.shiftPeriod || 'DAY';
}

/**
 * Check if a Saturday is an OFF Saturday for Shift A vs Shift B vs No Shift (NONE).
 * - NONE: every Saturday is a scheduled day off
 * - A / B: alternating Saturdays off
 */
export function isSaturdayOffForGroup(dateStr: string, shiftGroup: ShiftGroup = 'A'): boolean {
  const d = new Date(dateStr + 'T00:00:00');
  if (d.getDay() !== 6) return false;

  if (shiftGroup === 'NONE') {
    return true;
  }

  const firstDayOfYear = new Date(d.getFullYear(), 0, 1);
  const pastDaysOfYear = (d.getTime() - firstDayOfYear.getTime()) / 86400000;
  const weekNumber = Math.ceil((pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7);

  // สลับวันเสาร์หยุดระหว่าง Shift A และ Shift B (Shift A ได้ week คี่, Shift B ได้ week คู่)
  if (shiftGroup === 'A') {
    return weekNumber % 2 !== 0;
  } else {
    return weekNumber % 2 === 0;
  }
}

/**
 * Calculate Shift Allowance (ค่ากะ) based on qualifying (non-annual) leave days:
 * - 0 qualifying leave days: 100% payment (0 deduction)
 * - 1 qualifying leave day: deduct 1/3 (pay 2/3)
 * - 2 qualifying leave days: deduct 2/3 (pay 1/3)
 * - 3+ qualifying leave days: 0% payment (deduct 100%)
 */
export function calculateShiftAllowance(
  baseAmount: number,
  qualifyingLeaveDays: number,
  shiftWorkEnabled = true
): { baseAmount: number; deduction: number; adjustedAmount: number } {
  if (!shiftWorkEnabled) {
    return { baseAmount: 0, deduction: 0, adjustedAmount: 0 };
  }
  const safeBase = round2(Math.max(0, Number(baseAmount) || 0));
  if (safeBase === 0) {
    return { baseAmount: 0, deduction: 0, adjustedAmount: 0 };
  }

  const leaveDays = Math.max(0, Math.floor(Number(qualifyingLeaveDays) || 0));
  let adjustedAmount = safeBase;

  if (leaveDays === 1) {
    adjustedAmount = round2((safeBase * 2) / 3);
  } else if (leaveDays === 2) {
    adjustedAmount = round2(safeBase / 3);
  } else if (leaveDays >= 3) {
    adjustedAmount = 0;
  }

  const deduction = round2(safeBase - adjustedAmount);
  return { baseAmount: safeBase, deduction, adjustedAmount };
}

/**
 * Calculate Attendance Allowance (ค่าเบี้ยขยัน) based on qualifying (non-annual) leave days:
 * - 0 qualifying leave days: 100% payment (0 deduction)
 * - 1 qualifying leave day: deduct 1/2 (pay 1/2)
 * - 2+ qualifying leave days: 0% payment (deduct 100%)
 */
export function calculateAttendanceAllowance(
  baseAmount: number,
  qualifyingLeaveDays: number
): { baseAmount: number; deduction: number; adjustedAmount: number } {
  const safeBase = round2(Math.max(0, Number(baseAmount) || 0));
  if (safeBase === 0) {
    return { baseAmount: 0, deduction: 0, adjustedAmount: 0 };
  }

  const leaveDays = Math.max(0, Math.floor(Number(qualifyingLeaveDays) || 0));
  let adjustedAmount = safeBase;

  if (leaveDays === 1) {
    adjustedAmount = round2(safeBase / 2);
  } else if (leaveDays >= 2) {
    adjustedAmount = 0;
  }

  const deduction = round2(safeBase - adjustedAmount);
  return { baseAmount: safeBase, deduction, adjustedAmount };
}

export function calculatePayroll(records: DailyRecord[], settings: PayrollSettings): PayrollSummary {
  const daysPerMonth = settings.daysPerMonth || 30;
  const hoursPerDay = settings.hoursPerDay || 8;

  const dailyRate = round2(settings.baseSalary / daysPerMonth);
  const hourlyRate = round2(dailyRate / hoursPerDay);

  const ot1_0_rate = round2(hourlyRate * 1.0);
  const ot1_5_rate = round2(hourlyRate * 1.5);
  const ot2_0_rate = round2(hourlyRate * 2.0);
  const ot3_0_rate = round2(hourlyRate * 3.0);

  let totalOt1_0_hours = 0;
  let totalOt1_5_hours = 0;
  let totalOt2_0_hours = 0;
  let totalOt3_0_hours = 0;

  let sickLeaveCount = 0;
  let personalLeaveCount = 0;
  let vacationLeaveCount = 0;
  let holidayCount = 0;
  let workDaysCount = 0;
  let dayShiftCount = 0;
  let nightShiftCount = 0;
  let dailyCustomAllowances = 0;
  const seenLeaveDates = new Set<string>();

  records.forEach((r, idx) => {
    // ข้ามวันก่อนเริ่มทำงาน
    if (r.isBeforeWorkStart) return;

    totalOt1_0_hours += Number(r.ot1_0) || 0;
    totalOt1_5_hours += Number(r.ot1_5) || 0;
    totalOt2_0_hours += Number(r.ot2_0) || 0;
    totalOt3_0_hours += Number(r.ot3_0) || 0;

    const leaveKey = r.date ? r.date.trim().slice(0, 10) : (r.id || `idx-${idx}`);

    if (r.shiftType === 'E') {
      if (!seenLeaveDates.has(leaveKey)) {
        seenLeaveDates.add(leaveKey);
        sickLeaveCount += 1;
      }
    } else if (r.shiftType === 'D') {
      if (!seenLeaveDates.has(leaveKey)) {
        seenLeaveDates.add(leaveKey);
        personalLeaveCount += 1;
      }
    } else if (r.shiftType === 'J') {
      // Annual Leave (ลาพักร้อน): tracked separately and excluded from allowance deductions
      if (!seenLeaveDates.has(leaveKey)) {
        seenLeaveDates.add(leaveKey);
        vacationLeaveCount += 1;
      }
    } else if (r.shiftType === 'H') {
      holidayCount += 1;
    } else if (r.shiftType === 'NORMAL') {
      workDaysCount += 1;
      if ((settings.shiftWorkEnabled && settings.shiftGroup !== 'NONE') || r.shiftOverride) {
        if (getEffectiveShiftPeriod(r, settings) === 'NIGHT') {
          nightShiftCount += 1;
        } else {
          dayShiftCount += 1;
        }
      }
    }

    if (r.mealAllowance) dailyCustomAllowances += Number(r.mealAllowance);
    if (r.shiftAllowanceDay) dailyCustomAllowances += Number(r.shiftAllowanceDay);
  });

  // Qualifying leave days exclude Annual Leave ('J' / ลาพักร้อน)
  const qualifyingLeaveDaysCount = sickLeaveCount + personalLeaveCount;
  const leaveDaysCount = sickLeaveCount + personalLeaveCount + vacationLeaveCount;

  totalOt1_0_hours = round2(totalOt1_0_hours);
  totalOt1_5_hours = round2(totalOt1_5_hours);
  totalOt2_0_hours = round2(totalOt2_0_hours);
  totalOt3_0_hours = round2(totalOt3_0_hours);
  const totalOtHours = round2(totalOt1_0_hours + totalOt1_5_hours + totalOt2_0_hours + totalOt3_0_hours);

  // OT Amounts
  const ot1_0_amount = round2(totalOt1_0_hours * ot1_0_rate);
  const ot1_5_amount = round2(totalOt1_5_hours * ot1_5_rate);
  const ot2_0_amount = round2(totalOt2_0_hours * ot2_0_rate);
  const ot3_0_amount = round2(totalOt3_0_hours * ot3_0_rate);
  const totalOtAmount = round2(ot1_0_amount + ot1_5_amount + ot2_0_amount + ot3_0_amount);

  // Attendance Allowance (เบี้ยขยัน) Calculation - independent, excluding Annual Leave
  const diligenceCalc = calculateAttendanceAllowance(
    Number(settings.diligenceAmount) || 0,
    qualifyingLeaveDaysCount
  );
  const baseDiligenceAmount = diligenceCalc.baseAmount;
  const diligenceDeduction = diligenceCalc.deduction;
  const adjustedDiligenceAmount = diligenceCalc.adjustedAmount;
  const diligenceAmount = baseDiligenceAmount;

  // Shift Allowance (ค่ากะ) Calculation - independent, excluding Annual Leave
  const shiftCalc = calculateShiftAllowance(
    Number(settings.shiftAmount) || 0,
    qualifyingLeaveDaysCount,
    settings.shiftWorkEnabled && settings.shiftGroup !== 'NONE'
  );
  const baseShiftAmount = shiftCalc.baseAmount;
  const shiftAllowanceDeduction = shiftCalc.deduction;
  const adjustedShiftAmount = shiftCalc.adjustedAmount;
  const shiftAmount = baseShiftAmount;

  // Fixed allowances (ค่าบ้าน, ค่ากันดาร, เบี้ยพิเศษรายวัน)
  const fixedHousing = Number(settings.housingAllowance) || 0;
  const fixedHardship = Number(settings.hardshipAllowance) || 0;
  const totalFixedAllowances = round2(
    fixedHousing + fixedHardship + dailyCustomAllowances
  );

  // Final Welfare Total including adjusted Shift Allowance and Attendance Allowance
  const totalWelfareAmount = round2(
    totalFixedAllowances + adjustedShiftAmount + adjustedDiligenceAmount
  );

  // Gross Income
  const totalGrossIncome = round2(
    settings.baseSalary +
    totalOtAmount +
    diligenceAmount +
    shiftAmount +
    totalFixedAllowances
  );

  // Deductions: Provident Fund
  const pfRate = settings.providentFundRate !== undefined ? Number(settings.providentFundRate) : 0;
  const providentFundAmount = round2(settings.baseSalary * pfRate);

  // Social Security: capped
  const ssoCalculated = settings.baseSalary * (settings.socialSecurityRate !== undefined ? Number(settings.socialSecurityRate) : 0.05);
  const ssoCap = settings.socialSecurityCap || 875;
  const socialSecurityAmount = round2(Math.min(ssoCalculated, ssoCap));

  // Deductions before tax (includes welfare deductions)
  const otherDeductions = Number(settings.otherDeductions) || 0;
  const deductionsBeforeTax = round2(
    providentFundAmount +
    socialSecurityAmount +
    diligenceDeduction +
    shiftAllowanceDeduction +
    otherDeductions
  );

  // 2. เงินได้ก่อนหักภาษี (Income Before Tax)
  const incomeBeforeTax = round2(totalGrossIncome - deductionsBeforeTax);

  // 3. ภาษีที่จ่ายไป (Tax Paid) - from settings.taxPaid or taxRateEstimate
  let taxPaid = 0;
  if (settings.taxPaid !== undefined && settings.taxPaid !== null) {
    taxPaid = round2(Math.max(0, Number(settings.taxPaid) || 0));
  } else if (settings.taxRateEstimate && settings.taxRateEstimate > 0) {
    const taxableIncome = Math.max(0, totalGrossIncome - 5000);
    taxPaid = round2(taxableIncome * (settings.taxRateEstimate / 100));
  }
  const taxAmount = taxPaid;

  // Total deductions (deductions before tax + tax paid)
  const totalDeductions = round2(deductionsBeforeTax + taxPaid);

  // 3. เงินได้สุทธิ (Net Income) = เงินได้ก่อนหักภาษี - ค่าภาษีที่จ่ายไป
  const netIncome = round2(incomeBeforeTax - taxPaid);

  return {
    dailyRate,
    hourlyRate,
    ot1_0_rate,
    ot1_5_rate,
    ot2_0_rate,
    ot3_0_rate,

    totalOt1_0_hours,
    totalOt1_5_hours,
    totalOt2_0_hours,
    totalOt3_0_hours,
    totalOtHours,

    ot1_0_amount,
    ot1_5_amount,
    ot2_0_amount,
    ot3_0_amount,
    totalOtAmount,

    sickLeaveCount,
    personalLeaveCount,
    vacationLeaveCount,
    qualifyingLeaveDaysCount,
    leaveDaysCount,
    holidayCount,
    workDaysCount,

    dayShiftCount,
    nightShiftCount,

    baseDiligenceAmount,
    diligenceDeduction,
    diligenceAmount,
    adjustedDiligenceAmount,

    baseShiftAmount,
    shiftAllowanceDeduction,
    shiftAmount,
    adjustedShiftAmount,

    totalFixedAllowances,
    totalWelfareAmount,
    totalGrossIncome,

    providentFundAmount,
    socialSecurityAmount,
    taxAmount,
    taxPaid,
    foodDeductionAmount: 0,
    otherDeductionsAmount: otherDeductions,
    deductionsBeforeTax,
    incomeBeforeTax,
    totalDeductions,
    netIncome,
  };
}

export function isValidDateString(dateStr: string): boolean {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return false;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return false;
  const checkDate = new Date(y, m, d);
  return (
    checkDate.getFullYear() === y &&
    checkDate.getMonth() === m &&
    checkDate.getDate() === d
  );
}

/**
 * Returns current date string (YYYY-MM-DD) in Asia/Bangkok timezone.
 */
export function getBangkokDateString(dateInput?: Date | string): string {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  const d = dateInput instanceof Date ? dateInput : new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Calculates OT cycle period (start date, end date, cycle year & month) for a specific date
 * following the cutoff rule (e.g. 20th of prev month to 19th of current month).
 * Full support for leap years, February, and year/month rollover in Asia/Bangkok.
 */
export function getCyclePeriodForDate(
  dateInput?: Date | string,
  startDay = 20,
  endDay = 19
): {
  periodStart: string;
  periodEnd: string;
  cycleYear: number;
  cycleMonth: number; // 0-11
  cycleKey: string;
} {
  const dateStr = getBangkokDateString(dateInput);
  const parts = dateStr.split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1; // 0-11
  const d = parseInt(parts[2], 10);

  if (startDay > endDay) {
    // Two-month spanning cycle (e.g. 20th to 19th)
    if (d >= startDay) {
      // e.g. 20 Nov 2026 -> 20 Nov 2026 to 19 Dec 2026 (cycle: Dec 2026)
      let nextM = m + 1;
      let nextY = y;
      if (nextM > 11) {
        nextM = 0;
        nextY = y + 1;
      }
      const startMonthDays = new Date(y, m + 1, 0).getDate();
      const nextMonthDays = new Date(nextY, nextM + 1, 0).getDate();

      const pStart = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(startDay, startMonthDays)).padStart(2, '0')}`;
      const pEnd = `${nextY}-${String(nextM + 1).padStart(2, '0')}-${String(Math.min(endDay, nextMonthDays)).padStart(2, '0')}`;

      return {
        periodStart: pStart,
        periodEnd: pEnd,
        cycleYear: nextY,
        cycleMonth: nextM,
        cycleKey: `${nextY}-${String(nextM + 1).padStart(2, '0')}`,
      };
    } else {
      // e.g. 4 Nov 2026 -> 20 Oct 2026 to 19 Nov 2026 (cycle: Nov 2026)
      let prevM = m - 1;
      let prevY = y;
      if (prevM < 0) {
        prevM = 11;
        prevY = y - 1;
      }
      const prevMonthDays = new Date(prevY, prevM + 1, 0).getDate();
      const currentMonthDays = new Date(y, m + 1, 0).getDate();

      const pStart = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(Math.min(startDay, prevMonthDays)).padStart(2, '0')}`;
      const pEnd = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(endDay, currentMonthDays)).padStart(2, '0')}`;

      return {
        periodStart: pStart,
        periodEnd: pEnd,
        cycleYear: y,
        cycleMonth: m,
        cycleKey: `${y}-${String(m + 1).padStart(2, '0')}`,
      };
    }
  } else {
    // Single month cycle (e.g. 1st to 30th/31st)
    const totalDays = new Date(y, m + 1, 0).getDate();
    const pStart = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(startDay, totalDays)).padStart(2, '0')}`;
    const pEnd = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(endDay, totalDays)).padStart(2, '0')}`;
    return {
      periodStart: pStart,
      periodEnd: pEnd,
      cycleYear: y,
      cycleMonth: m,
      cycleKey: `${y}-${String(m + 1).padStart(2, '0')}`,
    };
  }
}

/**
 * Calculates start and end dates for a cycle specified by year and monthIndex (0-11).
 * In this application, monthIndex corresponds to the month of the cycle's ending date.
 */
export function getCyclePeriodForYearMonth(
  cycleYear: number,
  cycleMonthIndex: number, // 0-11
  startDay = 20,
  endDay = 19
): {
  periodStart: string;
  periodEnd: string;
  cycleYear: number;
  cycleMonth: number;
  cycleKey: string;
} {
  if (startDay > endDay) {
    let prevM = cycleMonthIndex - 1;
    let prevY = cycleYear;
    if (prevM < 0) {
      prevM = 11;
      prevY = cycleYear - 1;
    }
    const prevMonthDays = new Date(prevY, prevM + 1, 0).getDate();
    const currMonthDays = new Date(cycleYear, cycleMonthIndex + 1, 0).getDate();

    const pStart = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(Math.min(startDay, prevMonthDays)).padStart(2, '0')}`;
    const pEnd = `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}-${String(Math.min(endDay, currMonthDays)).padStart(2, '0')}`;

    return {
      periodStart: pStart,
      periodEnd: pEnd,
      cycleYear,
      cycleMonth: cycleMonthIndex,
      cycleKey: `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}`,
    };
  } else {
    const totalDays = new Date(cycleYear, cycleMonthIndex + 1, 0).getDate();
    const pStart = `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}-${String(Math.min(startDay, totalDays)).padStart(2, '0')}`;
    const pEnd = `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}-${String(Math.min(endDay, totalDays)).padStart(2, '0')}`;
    return {
      periodStart: pStart,
      periodEnd: pEnd,
      cycleYear,
      cycleMonth: cycleMonthIndex,
      cycleKey: `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}`,
    };
  }
}

/**
 * Normalized comparison between two periods by exact timestamps.
 */
export function isSamePeriod(
  p1?: { periodStart?: string; periodEnd?: string } | null,
  p2?: { periodStart?: string; periodEnd?: string } | null
): boolean {
  if (!p1 || !p2 || !p1.periodStart || !p1.periodEnd || !p2.periodStart || !p2.periodEnd) {
    return false;
  }
  const t1Start = new Date(p1.periodStart + 'T00:00:00+07:00').getTime();
  const t1End = new Date(p1.periodEnd + 'T00:00:00+07:00').getTime();
  const t2Start = new Date(p2.periodStart + 'T00:00:00+07:00').getTime();
  const t2End = new Date(p2.periodEnd + 'T00:00:00+07:00').getTime();

  return t1Start === t2Start && t1End === t2End;
}

/**
 * Returns the cycle { year, month (0-11), cycleKey } for a specific date.
 */
export function getCycleForDate(
  dateStr: string,
  startDay = 20,
  endDay = 19
): { year: number; month: number; cycleKey: string } {
  if (!isValidDateString(dateStr)) {
    return { year: 2026, month: 9, cycleKey: '2026-10' };
  }
  const period = getCyclePeriodForDate(dateStr, startDay, endDay);
  return { year: period.cycleYear, month: period.cycleMonth, cycleKey: period.cycleKey };
}

/**
 * Returns the difference in months between two cycles (y2, m2) - (y1, m1).
 */
export function getMonthDiff(y1: number, m1: number, y2: number, m2: number): number {
  return (y2 - y1) * 12 + (m2 - m1);
}

/**
 * Returns the latest cycle and date according to today and existing recorded keys.
 */
export function getLatestCycleAndDate(
  startDay = 20,
  endDay = 19,
  recordedCycleKeys: string[] = []
): { year: number; month: number; cycleKey: string; latestDate: string } {
  const todayStr = getBangkokDateString();
  const currentPeriod = getCyclePeriodForDate(todayStr, startDay, endDay);
  
  let latest = { year: currentPeriod.cycleYear, month: currentPeriod.cycleMonth, cycleKey: currentPeriod.cycleKey };
  let latestDate = todayStr;

  recordedCycleKeys.forEach((key) => {
    const parts = key.split('-');
    if (parts.length === 2) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      if (!isNaN(y) && !isNaN(m)) {
        if (y > latest.year || (y === latest.year && m > latest.month)) {
          latest = { year: y, month: m, cycleKey: key };
        }
      }
    }
  });

  return { ...latest, latestDate };
}


export function generateCycleDates(year: number, month: number, startDay = 20, endDay = 19): string[] {
  const dates: string[] = [];
  
  const currentMonthTotalDays = new Date(year, month + 1, 0).getDate();

  // If cutoff spans across two months (e.g. 20th of prev month to 19th of current month)
  if (startDay > endDay) {
    let prevYear = year;
    let prevMonth = month - 1;
    if (prevMonth < 0) {
      prevMonth = 11;
      prevYear -= 1;
    }
    const prevMonthTotalDays = new Date(prevYear, prevMonth + 1, 0).getDate();
    const effectiveStartDay = Math.min(startDay, prevMonthTotalDays);
    
    for (let d = effectiveStartDay; d <= prevMonthTotalDays; d++) {
      const padM = String(prevMonth + 1).padStart(2, '0');
      const padD = String(d).padStart(2, '0');
      dates.push(`${prevYear}-${padM}-${padD}`);
    }

    const effectiveEndDay = Math.min(endDay, currentMonthTotalDays);
    for (let d = 1; d <= effectiveEndDay; d++) {
      const padM = String(month + 1).padStart(2, '0');
      const padD = String(d).padStart(2, '0');
      dates.push(`${year}-${padM}-${padD}`);
    }
  } else {
    // Single month cycle (e.g. 1st to 30th/31st of the same month)
    const effectiveStartDay = Math.min(startDay, currentMonthTotalDays);
    const effectiveEndDay = Math.min(endDay, currentMonthTotalDays);
    for (let d = effectiveStartDay; d <= effectiveEndDay; d++) {
      const padM = String(month + 1).padStart(2, '0');
      const padD = String(d).padStart(2, '0');
      dates.push(`${year}-${padM}-${padD}`);
    }
  }

  return dates;
}

export function getDayOfWeekThai(dateStr: string): { en: string; th: string; isWeekend: boolean } {
  const d = new Date(dateStr + 'T00:00:00');
  const dayIndex = d.getDay();
  const enDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const thDays = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  return {
    en: enDays[dayIndex],
    th: thDays[dayIndex],
    isWeekend: dayIndex === 0 || dayIndex === 6,
  };
}

export function createCycleRecords(
  year: number,
  month: number,
  settings: PayrollSettings,
  holidays: Holiday[] = []
): DailyRecord[] {
  const dateStrings = generateCycleDates(year, month, settings.cycleStartDay, settings.cycleEndDay);
  const holidayMap = new Map<string, Holiday>();
  holidays.forEach((h) => holidayMap.set(h.date, h));

  return dateStrings.map((dateStr) => {
    const d = new Date(dateStr + 'T00:00:00');
    const dayNumber = d.getDate();
    const dow = getDayOfWeekThai(dateStr);
    const isSunday = d.getDay() === 0;
    const isSaturday = d.getDay() === 6;

    const holiday = holidayMap.get(dateStr);

    let shiftPeriod: ShiftPeriod = 'DAY';
    let isSatOff = false;

    if (settings.shiftWorkEnabled && settings.shiftGroup !== 'NONE') {
      shiftPeriod = calculateShiftPeriod(
        dateStr,
        settings.shiftReferenceDate,
        getEffectiveShiftReferenceType(settings),
        settings.shiftGroup,
        Boolean(settings.shiftReferenceType)
      );
    }

    if (isSaturday) {
      isSatOff = isSaturdayOffForGroup(dateStr, settings.shiftGroup);
    }

    const isBeforeStart = Boolean(settings.workStartDate && dateStr < settings.workStartDate);
    let shiftType: ShiftType = 'NORMAL';
    let note = '';

    if (isBeforeStart) {
      note = 'ก่อนวันเริ่มทำงาน';
    } else if (holiday) {
      shiftType = 'H';
      note = holiday.name;
    } else if (isSunday) {
      shiftType = 'H';
      note = 'วันหยุดประจำสัปดาห์';
    } else if (isSaturday && isSatOff) {
      shiftType = 'H';
      note =
        settings.shiftGroup === 'NONE'
          ? 'วันหยุดประจำสัปดาห์'
          : `หยุดวันเสาร์ (กะ ${settings.shiftGroup})`;
    }

    return {
      id: `rec-${dateStr}-${settings.shiftGroup}`,
      date: dateStr,
      dayOfWeek: dow.en,
      dayNumber,
      shiftType,
      shiftPeriod,
      isSaturdayOff: isSatOff,
      isBeforeWorkStart: isBeforeStart,
      holidayName: holiday ? holiday.name : undefined,
      ot1_0: 0,
      ot1_5: 0,
      ot2_0: 0,
      ot3_0: 0,
      note,
      startTime: '',
      endTime: '',
    };
  });
}

/**
 * Format a YYYY-MM string to Thai display: e.g. "2026-10" -> "ต.ค. 2026 (2569)"
 */
export function formatYearMonthThai(ymStr: string): string {
  if (!ymStr) return '-';
  const parts = ymStr.split('-');
  if (parts.length < 2) return ymStr;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const thaiMonths = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  const mName = thaiMonths[month - 1] || `${month}`;
  const thaiYear = year + 543;
  return `${mName} ${year} (${thaiYear})`;
}

/**
 * Determine the effective base salary for a specific cycle year and month
 * based on user's salary increments history.
 */
export function getEffectiveSalaryForCycle(
  cycleYear: number,
  cycleMonthIndex: number, // 0-11
  increments: SalaryIncrementRecord[],
  defaultSalary: number
): number {
  if (!increments || increments.length === 0) return defaultSalary;

  const cycleMonthStr = `${cycleYear}-${String(cycleMonthIndex + 1).padStart(2, '0')}`;

  // Sort ascending by effectiveMonth
  const sorted = [...increments].sort((a, b) => {
    const aM = a.effectiveMonth || `${a.effectiveYear || (2022 + a.tenureYear)}-10`;
    const bM = b.effectiveMonth || `${b.effectiveYear || (2022 + b.tenureYear)}-10`;
    return aM.localeCompare(bM);
  });

  // Find the latest increment record whose effectiveMonth <= cycleMonthStr
  let matched = defaultSalary;
  let found = false;

  for (const inc of sorted) {
    const incMonth = inc.effectiveMonth || `${inc.effectiveYear || (2022 + inc.tenureYear)}-10`;
    if (incMonth <= cycleMonthStr) {
      matched = inc.salaryAfter;
      found = true;
    } else {
      break;
    }
  }

  // If cycle is earlier than even the first record, use the earliest record's salaryBefore
  if (!found && sorted.length > 0) {
    matched = sorted[0].salaryBefore;
  }

  return matched;
}

/**
 * Retrieve vacation quota configuration for a given calendar year
 */
export function getVacationQuotaForYear(
  year: number,
  yearlyQuotas?: Record<number, { baseQuota: number; carriedOver?: number; note?: string }>,
  fallbackQuota = 8
): { baseQuota: number; carriedOver: number; totalQuota: number; note?: string } {
  if (yearlyQuotas && yearlyQuotas[year]) {
    const item = yearlyQuotas[year];
    const base = Number(item.baseQuota) || 0;
    const carry = Number(item.carriedOver) || 0;
    return {
      baseQuota: base,
      carriedOver: carry,
      totalQuota: base + carry,
      note: item.note,
    };
  }
  return {
    baseQuota: fallbackQuota,
    carriedOver: 0,
    totalQuota: fallbackQuota,
    note: 'ค่าเริ่มต้นระบบ',
  };
}

export interface AnnualLeavePeriod {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  startYear: number;
  endYear: number;
  startMonth: number;
  endMonth: number;
  startDay: number;
  endDay: number;
  label: string;      // e.g. "20 ธันวาคม 2025 ถึง 19 ธันวาคม 2026"
  shortLabel: string; // e.g. "20 ธ.ค. 2025 - 19 ธ.ค. 2026"
}

/**
 * Calculates the exact inclusive start and end dates for an annual leave year.
 * For Leave Year 2026 with default cutoff (20th - 19th):
 * Start Date: 2025-12-20 (inclusive)
 * End Date:   2026-12-19 (inclusive)
 */
export function getAnnualLeavePeriod(
  leaveYear: number,
  leaveYearStartMonth?: number,
  cycleStartDay = 20,
  cycleEndDay = 19
): AnnualLeavePeriod {
  // If not configured or set to 1 or 12, default to December 20 (leaveYear - 1) to December 19 (leaveYear)
  const effectiveMonth = (!leaveYearStartMonth || leaveYearStartMonth === 1 || leaveYearStartMonth === 12)
    ? 12
    : leaveYearStartMonth;

  const startYear = leaveYear - 1;
  const endYear = leaveYear;

  const startDay = cycleStartDay || 20;
  const endDay = cycleEndDay || (startDay === 1 ? 31 : startDay - 1);

  const prevMonthTotalDays = new Date(startYear, effectiveMonth, 0).getDate();
  const currMonthTotalDays = new Date(endYear, effectiveMonth, 0).getDate();

  const effectiveStartDay = Math.min(startDay, prevMonthTotalDays);
  const effectiveEndDay = Math.min(endDay, currMonthTotalDays);

  const startMStr = String(effectiveMonth).padStart(2, '0');
  const startDStr = String(effectiveStartDay).padStart(2, '0');
  const endMStr = String(effectiveMonth).padStart(2, '0');
  const endDStr = String(effectiveEndDay).padStart(2, '0');

  const startDate = `${startYear}-${startMStr}-${startDStr}`;
  const endDate = `${endYear}-${endMStr}-${endDStr}`;

  const thaiMonthsShort = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
  ];
  const thaiMonthsFull = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  const mIdx = effectiveMonth - 1;
  const shortLabel = `${effectiveStartDay} ${thaiMonthsShort[mIdx]} ${startYear} - ${effectiveEndDay} ${thaiMonthsShort[mIdx]} ${endYear}`;
  const label = `${effectiveStartDay} ${thaiMonthsFull[mIdx]} ${startYear} ถึง ${effectiveEndDay} ${thaiMonthsFull[mIdx]} ${endYear}`;

  return {
    startDate,
    endDate,
    startYear,
    endYear,
    startMonth: effectiveMonth,
    endMonth: effectiveMonth,
    startDay: effectiveStartDay,
    endDay: effectiveEndDay,
    label,
    shortLabel,
  };
}

/**
 * Inclusive boundary check for a leave record date in the annual leave year.
 * Criteria: leaveDate >= periodStartDate && leaveDate <= periodEndDate
 */
export function isDateInAnnualLeavePeriod(
  dateInput: string,
  leaveYear: number,
  leaveYearStartMonth?: number,
  cycleStartDay = 20,
  cycleEndDay = 19
): boolean {
  if (!dateInput) return false;
  const cleanDate = dateInput.trim().slice(0, 10);
  if (cleanDate.length !== 10) return false;

  const period = getAnnualLeavePeriod(leaveYear, leaveYearStartMonth, cycleStartDay, cycleEndDay);
  return cleanDate >= period.startDate && cleanDate <= period.endDate;
}

