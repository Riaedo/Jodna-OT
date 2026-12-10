import assert from 'node:assert/strict';
import { DailyRecord } from '../src/types/overtime';
import {
  calculateAutoOtFromClockTimes,
  formatThaiShortDate,
  parseTimeToMinutes,
  roundToNearestHalfHour,
} from '../src/utils/timeTracking';
import { sanitizeDailyRecord } from '../src/utils/recordSyncHelpers';

const MOCK_SUMMARY = {
  ot1_0_rate: 155.95,
  ot1_5_rate: 233.924,
  ot3_0_rate: 467.85,
};

function testTimeHelpers() {
  assert.equal(parseTimeToMinutes('07:58'), 478);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.equal(parseTimeToMinutes('25:00'), null);
  assert.equal(parseTimeToMinutes('invalid'), null);

  assert.equal(roundToNearestHalfHour(0.03), 0);
  assert.equal(roundToNearestHalfHour(0.3), 0.5);
  assert.equal(roundToNearestHalfHour(2.48), 2.5);
  assert.equal(roundToNearestHalfHour(2.76), 3.0);

  assert.equal(formatThaiShortDate('2026-11-25'), '25 พ.ย. 2026');
}

function testAutoOtDayAndNightShifts() {
  // Day shift 07:58 - 17:02 -> 2 mins past 17:00 -> rounds to 0 hrs
  const dayOnTime = calculateAutoOtFromClockTimes({
    clockInTime: '07:58',
    clockOutTime: '17:02',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    summary: MOCK_SUMMARY,
  });
  assert.equal(dayOnTime.totalHours, 0);
  assert.equal(dayOnTime.ot1_5, 0);
  assert.equal(dayOnTime.estimatedPay, 0);

  // Day shift 07:58 - 19:30 -> 2.5 hrs past 17:00 -> 2.5h @ 1.5x = 584.81
  const dayOt = calculateAutoOtFromClockTimes({
    clockInTime: '07:58',
    clockOutTime: '19:30',
    shiftPeriod: 'DAY',
    shiftType: 'NORMAL',
    summary: MOCK_SUMMARY,
  });
  assert.equal(dayOt.totalHours, 2.5);
  assert.equal(dayOt.ot1_5, 2.5);
  assert.equal(dayOt.primaryMultiplierLabel, '1.5x');
  assert.equal(dayOt.estimatedPay, 584.81);

  // Night shift 20:00 - 07:30 -> 2.5 hrs past 05:00 -> 2.5h @ 1.5x
  const nightOt = calculateAutoOtFromClockTimes({
    clockInTime: '20:00',
    clockOutTime: '07:30',
    shiftPeriod: 'NIGHT',
    shiftType: 'NORMAL',
    summary: MOCK_SUMMARY,
  });
  assert.equal(nightOt.regularEndLabel, '05:00');
  assert.equal(nightOt.totalHours, 2.5);
  assert.equal(nightOt.ot1_5, 2.5);

  // Holiday shift 08:00 - 19:30 -> 8h @ 1.0x + 2.5h @ 3.0x
  const holidayOt = calculateAutoOtFromClockTimes({
    clockInTime: '08:00',
    clockOutTime: '19:30',
    shiftPeriod: 'DAY',
    shiftType: 'H',
    summary: MOCK_SUMMARY,
  });
  assert.equal(holidayOt.ot1_0, 8);
  assert.equal(holidayOt.ot3_0, 2.5);
  assert.equal(holidayOt.totalHours, 10.5);
  assert.equal(holidayOt.primaryMultiplierLabel, '1.0x+3.0x');

  // Leave day -> 0 auto OT
  const leaveDay = calculateAutoOtFromClockTimes({
    clockInTime: '08:00',
    clockOutTime: '19:30',
    shiftPeriod: 'DAY',
    shiftType: 'E',
    summary: MOCK_SUMMARY,
  });
  assert.equal(leaveDay.totalHours, 0);
}

function testDailyRecordSanitization() {
  const base: DailyRecord = {
    id: 'rec-2026-11-25',
    date: '2026-11-25',
    dayOfWeek: 'Wed',
    dayNumber: 25,
    shiftType: 'NORMAL',
    ot1_0: 0,
    ot1_5: 2.5,
    ot2_0: 0,
    ot3_0: 0,
    clockInTime: '07:58',
    clockOutTime: '19:30',
    evidencePhotoUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  };

  const validCleaned = sanitizeDailyRecord(base);
  assert.equal(validCleaned.clockInTime, '07:58');
  assert.equal(validCleaned.clockOutTime, '19:30');
  assert.equal(validCleaned.evidencePhotoUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');

  const invalidCleaned = sanitizeDailyRecord({
    ...base,
    clockInTime: '99:99',
    clockOutTime: '',
    evidencePhotoUrl: 'javascript:alert(1)',
  });
  assert.equal(invalidCleaned.clockInTime, undefined);
  assert.equal(invalidCleaned.clockOutTime, undefined);
  assert.equal(invalidCleaned.evidencePhotoUrl, undefined);
}

function main() {
  testTimeHelpers();
  testAutoOtDayAndNightShifts();
  testDailyRecordSanitization();
  console.log('✅ All Time Tracking, Auto OT & Evidence Photo tests passed!');
}

main();
