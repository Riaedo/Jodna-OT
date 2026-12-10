import assert from 'node:assert/strict';
import { DailyRecord } from '../src/types/overtime';
import {
  calculateAutoOtFromClockTimes,
  detectWorkWeekType,
  floorMinutesToHalfHour,
  formatThaiShortDate,
  getEffectiveClockInPhoto,
  getEffectiveClockOutPhoto,
  getSaturdayDateOfWorkWeek,
  hasAnyEvidencePhoto,
  parseTimeToMinutes,
} from '../src/utils/timeTracking';
import { sanitizeDailyRecord } from '../src/utils/recordSyncHelpers';

const MOCK_SUMMARY = {
  ot1_0_rate: 155.95,
  ot1_5_rate: 233.924,
  ot3_0_rate: 467.85,
};

function makeDayRecord(date: string, overrides: Partial<DailyRecord> = {}): DailyRecord {
  const d = new Date(date + 'T00:00:00');
  return {
    id: `rec-${date}`,
    date,
    dayOfWeek: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
    dayNumber: d.getDate(),
    shiftType: 'NORMAL',
    shiftPeriod: 'DAY',
    ot1_0: 0,
    ot1_5: 0,
    ot2_0: 0,
    ot3_0: 0,
    ...overrides,
  };
}

function testTimeAndFloorHelpers() {
  assert.equal(parseTimeToMinutes('07:58'), 478);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.equal(parseTimeToMinutes('25:00'), null);
  assert.equal(parseTimeToMinutes('invalid'), null);

  // Floored to 0.5-hour increments
  assert.equal(floorMinutesToHalfHour(0), 0);
  assert.equal(floorMinutesToHalfHour(29), 0);
  assert.equal(floorMinutesToHalfHour(30), 0.5);
  assert.equal(floorMinutesToHalfHour(150), 2.5);
  assert.equal(floorMinutesToHalfHour(179), 2.5);
  assert.equal(floorMinutesToHalfHour(180), 3.0);

  assert.equal(formatThaiShortDate('2026-11-25'), '25 พ.ย. 2026');
  assert.equal(getSaturdayDateOfWorkWeek('2026-11-25'), '2026-11-28');
  assert.equal(getSaturdayDateOfWorkWeek('2026-11-28'), '2026-11-28');
}

function testWorkWeekDetection() {
  // Week of 2026-11-25 (Wed) -> Saturday is 2026-11-28
  const sixDayRecords = [makeDayRecord('2026-11-28', { shiftType: 'NORMAL', isSaturdayOff: false })];
  const fiveDayRecords = [makeDayRecord('2026-11-28', { shiftType: 'H', isSaturdayOff: true })];

  assert.equal(
    detectWorkWeekType({ date: '2026-11-25', shiftGroup: 'A', records: sixDayRecords }),
    '6-DAY'
  );
  assert.equal(
    detectWorkWeekType({ date: '2026-11-25', shiftGroup: 'A', records: fiveDayRecords }),
    '5-DAY'
  );
}

function testSixDayWeekDayShift() {
  // 6-day week (Working Saturday): Day 08:00-17:00 + 30m break -> OT starts 17:30
  const records = [makeDayRecord('2026-11-28', { shiftType: 'NORMAL', isSaturdayOff: false })];

  // Clock-out during the 30-min break (17:25) -> 0 OT
  const duringBreak = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '08:00',
    clockOutTime: '17:25',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(duringBreak.workWeekType, '6-DAY');
  assert.equal(duringBreak.otStartLabel, '17:30');
  assert.equal(duringBreak.breakMinutes, 30);
  assert.equal(duringBreak.totalHours, 0);
  assert.equal(duringBreak.estimatedPay, 0);

  // Clock-out at 20:15 -> 165 mins past 17:30 -> floored to 2.5 hrs @ 1.5x
  const withOt = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '08:00',
    clockOutTime: '20:15',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(withOt.totalHours, 2.5);
  assert.equal(withOt.ot1_5, 2.5);
  assert.equal(withOt.estimatedPay, 584.81);
}

function testSixDayWeekNightShift() {
  // 6-day week (Working Saturday): Night 20:00-05:00 + 30m break -> OT starts 05:30
  const records = [makeDayRecord('2026-11-28', { shiftType: 'NORMAL', isSaturdayOff: false })];

  // Clock-out during 30-min break (05:29) -> 0 OT
  const duringBreak = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '20:00',
    clockOutTime: '05:29',
    shiftPeriod: 'NIGHT',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(duringBreak.workWeekType, '6-DAY');
  assert.equal(duringBreak.otStartLabel, '05:30');
  assert.equal(duringBreak.totalHours, 0);

  // Midnight rollover: clock-in 20:00, clock-out 08:00 next morning -> 150 mins past 05:30 -> 2.5 hrs
  const withOt = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '20:00',
    clockOutTime: '08:00',
    shiftPeriod: 'NIGHT',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(withOt.totalHours, 2.5);
  assert.equal(withOt.ot1_5, 2.5);
}

function testFiveDayWeekDayShift() {
  // 5-day week (Saturday Off / H): Day 08:00-17:40 + 20m break -> OT starts 18:00
  const records = [makeDayRecord('2026-11-28', { shiftType: 'H', isSaturdayOff: true })];

  // Clock-out during 20-min break (17:55) -> 0 OT
  const duringBreak = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '08:00',
    clockOutTime: '17:55',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(duringBreak.workWeekType, '5-DAY');
  assert.equal(duringBreak.otStartLabel, '18:00');
  assert.equal(duringBreak.breakMinutes, 20);
  assert.equal(duringBreak.totalHours, 0);

  // Clock-out at 20:45 -> 165 mins past 18:00 -> floored to 2.5 hrs
  const withOt = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '08:00',
    clockOutTime: '20:45',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(withOt.totalHours, 2.5);
  assert.equal(withOt.ot1_5, 2.5);
}

function testFiveDayWeekNightShift() {
  // 5-day week (Saturday Off / H): Night 20:00-05:40 + 20m break -> OT starts 06:00
  const records = [makeDayRecord('2026-11-28', { shiftType: 'H', isSaturdayOff: true })];

  // Clock-out during 20-min break (05:59) -> 0 OT
  const duringBreak = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '20:00',
    clockOutTime: '05:59',
    shiftPeriod: 'NIGHT',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(duringBreak.workWeekType, '5-DAY');
  assert.equal(duringBreak.otStartLabel, '06:00');
  assert.equal(duringBreak.totalHours, 0);

  // Midnight rollover: clock-in 20:00, clock-out 08:00 next morning -> 120 mins past 06:00 -> 2.0 hrs
  const withOt = calculateAutoOtFromClockTimes({
    date: '2026-11-25',
    clockInTime: '20:00',
    clockOutTime: '08:00',
    shiftPeriod: 'NIGHT',
    shiftType: 'NORMAL',
    records,
    summary: MOCK_SUMMARY,
  });
  assert.equal(withOt.totalHours, 2.0);
  assert.equal(withOt.ot1_5, 2.0);
}

function testDualEvidencePhotosAndSanitization() {
  const sampleIn = 'data:image/jpeg;base64,/9j/INPHOTO==';
  const sampleOut = 'data:image/jpeg;base64,/9j/OUTPHOTO==';
  const sampleLegacy = 'data:image/jpeg;base64,/9j/LEGACY==';

  const dualRec = sanitizeDailyRecord(
    makeDayRecord('2026-11-25', {
      clockInTime: '07:58',
      clockOutTime: '20:15',
      clockInPhotoUrl: sampleIn,
      clockOutPhotoUrl: sampleOut,
    })
  );
  assert.equal(dualRec.clockInPhotoUrl, sampleIn);
  assert.equal(dualRec.clockOutPhotoUrl, sampleOut);
  assert.equal(hasAnyEvidencePhoto(dualRec), true);
  assert.equal(getEffectiveClockInPhoto(dualRec), sampleIn);
  assert.equal(getEffectiveClockOutPhoto(dualRec), sampleOut);

  // Legacy fallback compatibility
  const legacyRec = makeDayRecord('2026-11-24', { evidencePhotoUrl: sampleLegacy });
  assert.equal(hasAnyEvidencePhoto(legacyRec), true);
  assert.equal(getEffectiveClockInPhoto(legacyRec), sampleLegacy);
  assert.equal(getEffectiveClockOutPhoto(legacyRec), '');

  // Reject unsafe/invalid values
  const invalidRec = sanitizeDailyRecord(
    makeDayRecord('2026-11-25', {
      clockInTime: '99:00',
      clockInPhotoUrl: 'javascript:alert(1)',
      clockOutPhotoUrl: 'data:image/jpeg;base64,' + 'A'.repeat(20000),
    })
  );
  assert.equal(invalidRec.clockInTime, undefined);
  assert.equal(invalidRec.clockInPhotoUrl, undefined);
  assert.equal(invalidRec.clockOutPhotoUrl, undefined);
  assert.equal(hasAnyEvidencePhoto(invalidRec), false);
}

function main() {
  testTimeAndFloorHelpers();
  testWorkWeekDetection();
  testSixDayWeekDayShift();
  testSixDayWeekNightShift();
  testFiveDayWeekDayShift();
  testFiveDayWeekNightShift();
  testDualEvidencePhotosAndSanitization();
  console.log('✅ All 6-Day/5-Day Auto OT & Dual Evidence Photo tests passed!');
}

main();
