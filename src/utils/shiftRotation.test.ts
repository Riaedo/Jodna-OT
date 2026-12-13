import assert from 'node:assert/strict';
import test from 'node:test';
import { PayrollSettings } from '../types/overtime';
import {
  calculatePayroll,
  calculateShiftPeriod,
  createCycleRecords,
  getEffectiveShiftPeriod,
  isSaturdayOffForGroup,
} from './calculator';
import { calculateAutoOtFromClockTimes, detectWorkWeekType } from './timeTracking';

function listDatesInclusive(startYmd: string, endYmd: string): string[] {
  const result: string[] = [];
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  let cur = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  while (cur <= end) {
    const d = new Date(cur);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    result.push(`${y}-${m}-${day}`);
    cur += 86400000;
  }
  return result;
}

const BASE_SHIFT_SETTINGS: PayrollSettings = {
  employeeName: 'Shift Tester',
  baseSalary: 25000,
  daysPerMonth: 30,
  hoursPerDay: 8,
  providentFundRate: 0.05,
  socialSecurityCap: 875,
  socialSecurityRate: 0.05,
  housingAllowance: 2000,
  hardshipAllowance: 0,
  diligenceAmount: 1000,
  shiftAmount: 1500,
  otherDeductions: 0,
  taxRateEstimate: 0,
  taxPaid: 0,
  cycleStartDay: 20,
  cycleEndDay: 19,
  workStartDate: '2026-01-01',
  shiftWorkEnabled: true,
  shiftGroup: 'A',
  shiftReferenceDate: '2026-10-01', // Thursday -> must snap strictly to Monday 2026-09-28
  shiftReferencePeriod: 'DAY',
  leaveYearStartMonth: 1,
  leaveYearStartDay: 1,
  leaveSickQuota: 30,
  leavePersonalQuota: 6,
  leaveVacationQuota: 6,
  diligenceRules: [],
  shiftAllowanceRules: [],
};

test('calculateShiftPeriod anchors 14-day Day/Night blocks strictly to Mondays across cycle boundaries', () => {
  // Confirm Mon 23 Nov – Sun 6 Dec 2026 (14 consecutive days) is DAY
  const dayBlock = listDatesInclusive('2026-11-23', '2026-12-06');
  assert.equal(dayBlock.length, 14);
  for (const dateStr of dayBlock) {
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'A'),
      'DAY',
      `Expected ${dateStr} to be DAY`
    );
    // Empty reference date should default to the same Monday anchor
    assert.equal(
      calculateShiftPeriod(dateStr, '', 'DAY', 'A'),
      'DAY',
      `Expected ${dateStr} with empty refDate to be DAY`
    );
    // Group B is always opposite
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'B'),
      'NIGHT',
      `Expected ${dateStr} for Shift B to be NIGHT`
    );
  }

  // Confirm Mon 7 Dec – Sun 20 Dec 2026 (14 consecutive days) is NIGHT without any gaps on 14–19 Dec
  const nightBlock = listDatesInclusive('2026-12-07', '2026-12-20');
  assert.equal(nightBlock.length, 14);
  for (const dateStr of nightBlock) {
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'A'),
      'NIGHT',
      `Expected ${dateStr} to be NIGHT`
    );
    assert.equal(
      calculateShiftPeriod(dateStr, '', 'DAY', 'A'),
      'NIGHT',
      `Expected ${dateStr} with empty refDate to be NIGHT`
    );
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'B'),
      'DAY',
      `Expected ${dateStr} for Shift B to be DAY`
    );
  }

  // Confirm exact Monday transition back to DAY on Mon 21 Dec 2026 – Sun 3 Jan 2027 (crosses year boundary)
  const nextDayBlock = listDatesInclusive('2026-12-21', '2027-01-03');
  assert.equal(nextDayBlock.length, 14);
  for (const dateStr of nextDayBlock) {
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'A'),
      'DAY',
      `Expected ${dateStr} across year boundary to be DAY`
    );
  }

  // Confirm preceding Fri 20 Nov – Sun 22 Nov 2026 belongs to the prior NIGHT block
  for (const dateStr of ['2026-11-20', '2026-11-21', '2026-11-22']) {
    assert.equal(
      calculateShiftPeriod(dateStr, '2026-10-01', 'DAY', 'A'),
      'NIGHT',
      `Expected ${dateStr} before Mon 23 Nov to be NIGHT`
    );
  }
});

test('calculateShiftPeriod snaps any mid-week reference date to its Monday so transitions never occur mid-week', () => {
  // Using Wed 25 Nov 2026 as DAY reference must anchor to Mon 23 Nov 2026
  assert.equal(calculateShiftPeriod('2026-11-22', '2026-11-25', 'DAY', 'A'), 'NIGHT'); // Sun before Mon 23 Nov
  assert.equal(calculateShiftPeriod('2026-11-23', '2026-11-25', 'DAY', 'A'), 'DAY'); // Mon 23 Nov
  assert.equal(calculateShiftPeriod('2026-12-06', '2026-11-25', 'DAY', 'A'), 'DAY'); // Sun 6 Dec
  assert.equal(calculateShiftPeriod('2026-12-07', '2026-11-25', 'DAY', 'A'), 'NIGHT'); // Mon 7 Dec
  assert.equal(calculateShiftPeriod('2026-12-19', '2026-11-25', 'DAY', 'A'), 'NIGHT'); // Sat 19 Dec
  assert.equal(calculateShiftPeriod('2026-12-20', '2026-11-25', 'DAY', 'A'), 'NIGHT'); // Sun 20 Dec
  assert.equal(calculateShiftPeriod('2026-12-21', '2026-11-25', 'DAY', 'A'), 'DAY'); // Mon 21 Dec
});

test('createCycleRecords populates continuous Monday-anchored Day/Night shifts for every date in Dec 2026 cycle (20 Nov - 19 Dec)', () => {
  const records = createCycleRecords(2026, 11, BASE_SHIFT_SETTINGS, []); // month 11 = December
  assert.equal(records.length, 30);
  assert.equal(records[0].date, '2026-11-20');
  assert.equal(records[records.length - 1].date, '2026-12-19');

  for (const r of records) {
    assert.ok(
      r.shiftPeriod === 'DAY' || r.shiftPeriod === 'NIGHT',
      `Date ${r.date} must have a valid shiftPeriod`
    );
    if (r.date >= '2026-11-20' && r.date <= '2026-11-22') {
      assert.equal(r.shiftPeriod, 'NIGHT', `${r.date} should be NIGHT`);
    } else if (r.date >= '2026-11-23' && r.date <= '2026-12-06') {
      assert.equal(r.shiftPeriod, 'DAY', `${r.date} should be DAY`);
    } else if (r.date >= '2026-12-07' && r.date <= '2026-12-19') {
      assert.equal(r.shiftPeriod, 'NIGHT', `${r.date} (including 14-19 Dec) should be NIGHT`);
    }
  }
});

test('shiftGroup NONE marks every Saturday and Sunday as H and keeps all weekdays DAY-only without Night rotation', () => {
  const noShiftSettings: PayrollSettings = {
    ...BASE_SHIFT_SETTINGS,
    shiftWorkEnabled: true, // Even if previously toggled true, NONE suppresses Night rotation
    shiftGroup: 'NONE',
  };

  // Check across 3 consecutive cycles spanning a year boundary
  const cycles: Array<[number, number]> = [
    [2026, 10], // Nov 2026 (20 Oct - 19 Nov)
    [2026, 11], // Dec 2026 (20 Nov - 19 Dec)
    [2027, 0],  // Jan 2027 (20 Dec - 19 Jan)
  ];

  let satCount = 0;
  let sunCount = 0;

  for (const [year, month] of cycles) {
    const records = createCycleRecords(year, month, noShiftSettings, []);
    for (const r of records) {
      const dow = new Date(r.date + 'T00:00:00').getDay();
      assert.equal(
        calculateShiftPeriod(r.date, '2026-10-01', 'DAY', 'NONE'),
        'DAY',
        `shiftGroup NONE should always calculate DAY for ${r.date}`
      );
      assert.equal(r.shiftPeriod, 'DAY', `Record ${r.date} must stay DAY under shiftGroup NONE`);

      if (dow === 6) {
        satCount++;
        assert.equal(isSaturdayOffForGroup(r.date, 'NONE'), true, `Every Saturday (${r.date}) must be off`);
        assert.equal(r.shiftType, 'H', `Saturday ${r.date} must be marked H`);
        assert.equal(r.isSaturdayOff, true, `Saturday ${r.date} must have isSaturdayOff = true`);
      } else if (dow === 0) {
        sunCount++;
        assert.equal(r.shiftType, 'H', `Sunday ${r.date} must be marked H`);
      } else {
        assert.equal(r.shiftType, 'NORMAL', `Weekday ${r.date} must be NORMAL`);
      }
    }
  }

  assert.ok(satCount >= 12, `Expected at least 12 Saturdays verified, got ${satCount}`);
  assert.ok(sunCount >= 12, `Expected at least 12 Sundays verified, got ${sunCount}`);
});

test('shiftGroup NONE always applies 5-day work week Auto OT rule (17:40 end, +20m break, 18:00 OT start)', () => {
  const summaryRates = { ot1_0_rate: 100, ot1_5_rate: 150, ot3_0_rate: 300 };

  // Even if stale cycle records contain a Saturday with shiftType NORMAL, NONE must enforce 5-DAY
  const staleShiftARecords = createCycleRecords(2026, 11, {
    ...BASE_SHIFT_SETTINGS,
    shiftGroup: 'A',
  }, []);

  assert.equal(
    detectWorkWeekType({
      date: '2026-12-01', // Tuesday in a week where Shift A may work Saturday
      shiftGroup: 'NONE',
      records: staleShiftARecords,
    }),
    '5-DAY'
  );

  // Clock-out at 17:55 -> 0 OT hours (OT starts at 18:00 in 5-day week)
  const beforeOt = calculateAutoOtFromClockTimes({
    date: '2026-12-01',
    clockInTime: '08:00',
    clockOutTime: '17:55',
    shiftPeriod: 'NIGHT', // Even if passed NIGHT, NONE forces DAY
    shiftType: 'NORMAL',
    shiftGroup: 'NONE',
    records: staleShiftARecords,
    summary: summaryRates,
  });
  assert.equal(beforeOt.workWeekType, '5-DAY');
  assert.equal(beforeOt.regularEndLabel, '17:40');
  assert.equal(beforeOt.breakMinutes, 20);
  assert.equal(beforeOt.otStartLabel, '18:00');
  assert.equal(beforeOt.ot1_5, 0);
  assert.equal(beforeOt.totalHours, 0);

  // Clock-out at 20:00 -> 2.0h of 1.5x OT (18:00 to 20:00)
  const twoHoursOt = calculateAutoOtFromClockTimes({
    date: '2026-12-01',
    clockInTime: '08:00',
    clockOutTime: '20:00',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    shiftGroup: 'NONE',
    records: staleShiftARecords,
    summary: summaryRates,
  });
  assert.equal(twoHoursOt.workWeekType, '5-DAY');
  assert.equal(twoHoursOt.otStartLabel, '18:00');
  assert.equal(twoHoursOt.ot1_5, 2);
  assert.equal(twoHoursOt.totalHours, 2);
  assert.equal(twoHoursOt.estimatedPay, 300);
});

test('Reference Date 2026-12-07 with shiftReferenceType NIGHT yields DAY for 23 Nov–6 Dec and NIGHT for 7 Dec–20 Dec', () => {
  for (const group of ['A', 'B'] as const) {
    const nightRefSettings: PayrollSettings = {
      ...BASE_SHIFT_SETTINGS,
      shiftWorkEnabled: true,
      shiftGroup: group,
      shiftReferenceDate: '2026-12-07',
      shiftReferencePeriod: 'NIGHT',
      shiftReferenceType: 'NIGHT',
    };

    const priorDayBlock = listDatesInclusive('2026-11-23', '2026-12-06');
    assert.equal(priorDayBlock.length, 14);
    for (const dateStr of priorDayBlock) {
      assert.equal(
        getEffectiveShiftPeriod({ date: dateStr }, nightRefSettings),
        'DAY',
        `Expected ${dateStr} (Shift ${group}) to be DAY before NIGHT ref block`
      );
    }

    const refNightBlock = listDatesInclusive('2026-12-07', '2026-12-20');
    assert.equal(refNightBlock.length, 14);
    for (const dateStr of refNightBlock) {
      assert.equal(
        getEffectiveShiftPeriod({ date: dateStr }, nightRefSettings),
        'NIGHT',
        `Expected ${dateStr} (Shift ${group}) to be NIGHT inside NIGHT ref block`
      );
    }

    // Next 2 weeks after Sun 20 Dec should rotate back to DAY
    assert.equal(
      getEffectiveShiftPeriod({ date: '2026-12-21' }, nightRefSettings),
      'DAY',
      `Expected 2026-12-21 (Shift ${group}) to rotate back to DAY`
    );
  }
});

test('Per-day shiftOverride overrides only the target date without affecting neighboring dates, and applies to payroll & Auto OT', () => {
  const settings: PayrollSettings = {
    ...BASE_SHIFT_SETTINGS,
    shiftWorkEnabled: true,
    shiftGroup: 'A',
    shiftReferenceDate: '2026-12-07',
    shiftReferencePeriod: 'NIGHT',
    shiftReferenceType: 'NIGHT',
  };

  // Dec 2026 cycle (20 Nov - 19 Dec): Mon 7 Dec – Sat 19 Dec auto-schedule is NIGHT
  const baseRecords = createCycleRecords(2026, 11, settings, []);
  const targetDate = '2026-12-10'; // Thursday inside NIGHT block
  const prevDate = '2026-12-09';
  const nextDate = '2026-12-11';

  const baseSummary = calculatePayroll(baseRecords, settings);

  // Override ONLY 2026-12-10 to DAY (e.g. shift swap)
  const overriddenRecords = baseRecords.map((r) =>
    r.date === targetDate ? { ...r, shiftOverride: 'DAY' as const, shiftPeriod: 'DAY' as const } : r
  );

  const prevRec = overriddenRecords.find((r) => r.date === prevDate)!;
  const targetRec = overriddenRecords.find((r) => r.date === targetDate)!;
  const nextRec = overriddenRecords.find((r) => r.date === nextDate)!;

  assert.equal(getEffectiveShiftPeriod(prevRec, settings), 'NIGHT', 'Previous date must remain NIGHT');
  assert.equal(getEffectiveShiftPeriod(targetRec, settings), 'DAY', 'Target date must use DAY override');
  assert.equal(getEffectiveShiftPeriod(nextRec, settings), 'NIGHT', 'Next date must remain NIGHT');

  // Payroll shift counts reflect the single overridden working day
  const overriddenSummary = calculatePayroll(overriddenRecords, settings);
  assert.equal(overriddenSummary.dayShiftCount, baseSummary.dayShiftCount + 1);
  assert.equal(overriddenSummary.nightShiftCount, baseSummary.nightShiftCount - 1);

  // Clearing shiftOverride falls back immediately to auto NIGHT schedule
  assert.equal(
    getEffectiveShiftPeriod({ ...targetRec, shiftOverride: undefined }, settings),
    'NIGHT',
    'Removing shiftOverride must revert to automatic schedule'
  );

  // Auto OT calculation uses the manual DAY override (18:00 start in 5-day week) instead of NIGHT (06:00)
  const otCalc = calculateAutoOtFromClockTimes({
    date: targetDate,
    clockInTime: '08:00',
    clockOutTime: '20:00',
    shiftPeriod: 'NIGHT',
    shiftOverride: 'DAY',
    shiftType: 'NORMAL',
    shiftGroup: 'A',
    workWeekType: '5-DAY',
    summary: { ot1_0_rate: 100, ot1_5_rate: 150, ot3_0_rate: 300 },
  });
  assert.equal(otCalc.otStartLabel, '18:00');
  assert.equal(otCalc.ot1_5, 2);
});


